const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  canonicalizeUrl,
  safeExternalUrl,
  toIsoOrNull,
  hashExternalId,
  readIntEnv,
  formatMarketauxDate,
  escapeLike,
  dedupeArticles,
  isUniqueViolation,
  uniqueViolationConstraint,
  safeNumber,
} = require('../dist/modules/news/news.utils.js');
const { NewsClassifier } = require('../dist/modules/news/news.classifier.js');
const { NewsService } = require('../dist/modules/news/news.service.js');
const { MarketauxNewsProvider } = require('../dist/modules/news/providers/marketaux.provider.js');
const { FinnhubNewsProvider } = require('../dist/modules/news/providers/finnhub.provider.js');

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof data === 'string' ? data : JSON.stringify(data)),
    headers: { get: () => null },
  };
}

function providerArticle(overrides = {}) {
  return {
    provider: 'marketaux',
    externalId: 'article-1',
    title: 'Gold price rises',
    description: 'Gold moves higher.',
    summary: null,
    sourceName: 'Example',
    sourceUrl: 'https://www.example.com/gold?utm_source=test',
    canonicalUrl: 'https://example.com/gold',
    imageUrl: null,
    language: 'en',
    publishedAt: '2026-12-05T10:00:00.000Z',
    goldRelevance: null,
    rawMetadata: {},
    ...overrides,
  };
}

test('canonicalizeUrl normalise, supprime le suivi et refuse les protocoles dangereux', () => {
  assert.equal(
    canonicalizeUrl('HTTPS://WWW.Example.com:443/Path/?utm_source=x&b=2#fragment'),
    'https://example.com/Path/?b=2',
  );
  assert.equal(canonicalizeUrl('http://example.com/'), 'https://example.com');
  assert.equal(canonicalizeUrl('javascript:alert(1)'), null);
  assert.equal(canonicalizeUrl('pas une url'), null);
  assert.equal(canonicalizeUrl(null), null);
});

test('safeExternalUrl ne conserve que http et https', () => {
  assert.equal(safeExternalUrl('https://example.com/a?x=1'), 'https://example.com/a?x=1');
  assert.equal(safeExternalUrl('http://example.com/a'), 'http://example.com/a');
  assert.equal(safeExternalUrl('javascript:alert(1)'), null);
  assert.equal(safeExternalUrl(''), null);
});

test('toIsoOrNull convertit les dates valides et rejette les valeurs invalides', () => {
  assert.equal(toIsoOrNull('2026-12-05T10:00:00Z'), '2026-12-05T10:00:00.000Z');
  assert.equal(toIsoOrNull(1765000000000), new Date(1765000000000).toISOString());
  assert.equal(toIsoOrNull('nope'), null);
  assert.equal(toIsoOrNull(null), null);
  assert.equal(toIsoOrNull({}), null);
});

test('hashExternalId est stable et préfixé', () => {
  const first = hashExternalId('url', 'https://example.com/a');
  const second = hashExternalId('url', 'https://example.com/a');
  assert.equal(first, second);
  assert.match(first, /^url:[a-f0-9]{32}$/);
  assert.notEqual(first, hashExternalId('url', 'https://example.com/b'));
});

test('readIntEnv applique la valeur par défaut et les bornes', () => {
  const name = 'MARKETSENSE_TEST_INT';
  const previous = process.env[name];
  try {
    delete process.env[name];
    assert.equal(readIntEnv(name, 5, 1, 10), 5);
    process.env[name] = 'abc';
    assert.equal(readIntEnv(name, 5, 1, 10), 5);
    process.env[name] = '0';
    assert.equal(readIntEnv(name, 5, 1, 10), 1);
    process.env[name] = '99';
    assert.equal(readIntEnv(name, 5, 1, 10), 10);
    process.env[name] = '7';
    assert.equal(readIntEnv(name, 5, 1, 10), 7);
  } finally {
    if (previous === undefined) delete process.env[name];
    else process.env[name] = previous;
  }
});

test('formatMarketauxDate produit le format attendu par Marketaux', () => {
  assert.equal(formatMarketauxDate(new Date('2026-12-05T10:11:12.999Z')), '2026-12-05T10:11:12');
});

test('escapeLike échappe les jokers SQL', () => {
  assert.equal(escapeLike('100%_\\'), '100\\%\\_\\\\');
});

test('dedupeArticles déduplique par identifiant et par URL canonique', () => {
  const a = providerArticle({ externalId: 'a', canonicalUrl: 'https://example.com/a' });
  const duplicateId = providerArticle({ externalId: 'a', canonicalUrl: 'https://example.com/other' });
  const duplicateUrl = providerArticle({ externalId: 'b', canonicalUrl: 'https://example.com/a' });
  const c = providerArticle({ externalId: 'c', canonicalUrl: 'https://example.com/c' });

  const result = dedupeArticles([a, duplicateId, duplicateUrl, c]);
  assert.equal(result.duplicates, 2);
  assert.deepEqual(result.unique.map((article) => article.externalId), ['a', 'c']);
});

test('isUniqueViolation et safeNumber traitent les valeurs attendues', () => {
  assert.equal(isUniqueViolation({ code: '23505' }), true);
  assert.equal(isUniqueViolation({ code: '23503' }), false);
  assert.equal(isUniqueViolation(null), false);
  assert.equal(uniqueViolationConstraint({ code: '23505', constraint: 'uq_test' }), 'uq_test');
  assert.equal(uniqueViolationConstraint({ code: '23503' }), null);
  assert.equal(safeNumber(1.5), 1.5);
  assert.equal(safeNumber('2.5'), 2.5);
  assert.equal(safeNumber(''), null);
  assert.equal(safeNumber('abc'), null);
  assert.equal(safeNumber(null), null);
});

test('NewsClassifier classe par mots-clés et laisse les impacts inconnus', () => {
  const classifier = new NewsClassifier();
  const cases = [
    ['Fed signals a rate cut', 'FED'],
    ['CPI inflation cools sharply', 'INFLATION'],
    ['Nonfarm payrolls beat expectations', 'EMPLOYMENT'],
    ['Dollar index rises as yields climb', 'USD'],
    ['Middle East conflict escalates', 'GEOPOLITICS'],
    ['Gold price hits a record', 'GOLD'],
    ['GDP growth slows in the economy', 'ECONOMY'],
    ['Tech earnings beat estimates', 'OTHER'],
  ];

  for (const [title, category] of cases) {
    const result = classifier.classify(providerArticle({ title, description: null, summary: null }));
    assert.equal(result.category, category, title);
    assert.equal(result.sentiment, 'UNKNOWN');
    assert.equal(result.goldImpact, 'UNKNOWN');
    assert.equal(result.impactLevel, 'UNKNOWN');
  }
});

test('Marketaux ne fait aucun appel sans clé API', async () => {
  let called = false;
  const provider = new MarketauxNewsProvider({
    apiKey: '',
    timeoutMs: 1000,
    fetchImpl: async () => {
      called = true;
      return jsonResponse({});
    },
  });

  const result = await provider.fetchNews();
  assert.equal(called, false);
  assert.equal(result.status, 'SKIPPED');
  assert.equal(result.configured, false);
  assert.equal(result.articles.length, 0);
});

test('Marketaux normalise une réponse valide et construit la requête', async () => {
  let requestedUrl = '';
  const provider = new MarketauxNewsProvider({
    apiKey: 'test-key',
    timeoutMs: 1000,
    now: () => Date.parse('2026-12-05T10:00:00Z'),
    fetchImpl: async (url) => {
      requestedUrl = url;
      return jsonResponse({
        data: [
          {
            uuid: 'm-1',
            title: 'Gold climbs as the Fed signals a rate cut',
            description: 'Gold rose after the Fed meeting.',
            snippet: 'Gold advanced.',
            url: 'https://www.example.com/gold-news/?utm_source=test&utm_medium=email#top',
            image_url: 'https://img.example.com/gold.jpg',
            language: 'en',
            published_at: '2026-12-05T09:30:00Z',
            source: 'Example News',
            relevance_score: 0.87,
            entities: [{ symbol: 'XAUUSD', sentiment_score: 0.4 }],
          },
        ],
      });
    },
  });

  const result = await provider.fetchNews();
  assert.equal(result.status, 'SUCCESS');
  assert.equal(result.articles.length, 1);
  const article = result.articles[0];
  assert.equal(article.provider, 'marketaux');
  assert.equal(article.externalId, 'm-1');
  assert.equal(article.title, 'Gold climbs as the Fed signals a rate cut');
  assert.equal(article.canonicalUrl, 'https://example.com/gold-news');
  assert.equal(article.sourceUrl, 'https://www.example.com/gold-news/?utm_source=test&utm_medium=email#top');
  assert.equal(article.goldRelevance, 0.87);
  assert.equal(article.publishedAt, '2026-12-05T09:30:00.000Z');
  assert.equal(article.rawMetadata.uuid, 'm-1');

  const url = new URL(requestedUrl);
  assert.equal(url.searchParams.get('api_token'), 'test-key');
  assert.equal(url.searchParams.get('language'), 'en');
  assert.equal(url.searchParams.get('limit'), '50');
  assert.equal(url.searchParams.get('group_similar'), 'true');
  assert.equal(url.searchParams.get('published_after'), '2026-12-02T10:00:00');
  assert.match(url.searchParams.get('search'), /gold\|XAUUSD/);
});

test('Marketaux signale les réponses invalides, les limites et les erreurs', async () => {
  const key = { apiKey: 'test-key', timeoutMs: 1000 };

  const invalid = new MarketauxNewsProvider({
    ...key,
    fetchImpl: async () => jsonResponse({ data: 'nope' }),
  });
  assert.equal((await invalid.fetchNews()).status, 'INVALID_RESPONSE');

  const emptyInvalid = new MarketauxNewsProvider({
    ...key,
    fetchImpl: async () => jsonResponse({ data: [{ title: 'Sans identifiant ni URL' }] }),
  });
  assert.equal((await emptyInvalid.fetchNews()).status, 'INVALID_RESPONSE');

  const limited = new MarketauxNewsProvider({
    ...key,
    fetchImpl: async () => jsonResponse({}, 429),
  });
  assert.equal((await limited.fetchNews()).status, 'RATE_LIMITED');

  const refused = new MarketauxNewsProvider({
    ...key,
    fetchImpl: async () => jsonResponse({}, 401),
  });
  const refusedResult = await refused.fetchNews();
  assert.equal(refusedResult.status, 'ERROR');
  assert.match(refusedResult.message, /Clé API refusée/);

  const timeout = new MarketauxNewsProvider({
    ...key,
    fetchImpl: async () => {
      const error = new Error('aborted');
      error.name = 'AbortError';
      throw error;
    },
  });
  assert.equal((await timeout.fetchNews()).status, 'TIMEOUT');

  const network = new MarketauxNewsProvider({
    ...key,
    fetchImpl: async () => {
      throw new Error('network down');
    },
  });
  assert.equal((await network.fetchNews()).status, 'ERROR');

  const invalidJson = new MarketauxNewsProvider({
    ...key,
    fetchImpl: async () => jsonResponse('{', 200),
  });
  assert.equal((await invalidJson.fetchNews()).status, 'INVALID_RESPONSE');
});

test('Marketaux compte les articles ignorés', async () => {
  const provider = new MarketauxNewsProvider({
    apiKey: 'test-key',
    timeoutMs: 1000,
    fetchImpl: async () =>
      jsonResponse({
        data: [
          {
            uuid: 'valid',
            title: 'Gold rises',
            url: 'https://example.com/valid',
            published_at: '2026-12-05T10:00:00Z',
          },
          { uuid: 'invalid', title: 'Sans date', url: 'https://example.com/invalid' },
        ],
      }),
  });

  const result = await provider.fetchNews();
  assert.equal(result.status, 'SUCCESS');
  assert.equal(result.articles.length, 1);
  assert.match(result.message, /1 article\(s\) ignoré/);
});

test('Finnhub ne fait aucun appel sans clé API', async () => {
  let called = false;
  const provider = new FinnhubNewsProvider({
    apiKey: '',
    timeoutMs: 1000,
    fetchImpl: async () => {
      called = true;
      return jsonResponse([]);
    },
  });

  const result = await provider.fetchNews();
  assert.equal(called, false);
  assert.equal(result.status, 'SKIPPED');
  assert.equal(result.configured, false);
});

test('Finnhub normalise une réponse valide et construit la requête', async () => {
  let requestedUrl = '';
  const provider = new FinnhubNewsProvider({
    apiKey: 'fh-key',
    timeoutMs: 1000,
    fetchImpl: async (url) => {
      requestedUrl = url;
      return jsonResponse([
        {
          category: 'forex',
          datetime: 1765000000,
          headline: 'Dollar slips as Fed cuts rates',
          id: 42,
          image: 'https://img.example.com/fh.jpg',
          related: 'USD',
          source: 'Finance Example',
          summary: 'The dollar weakened.',
          url: 'https://www.finance.example.com/story/1?utm_campaign=x',
        },
      ]);
    },
  });

  const result = await provider.fetchNews();
  assert.equal(result.status, 'SUCCESS');
  const article = result.articles[0];
  assert.equal(article.provider, 'finnhub');
  assert.equal(article.externalId, '42');
  assert.equal(article.title, 'Dollar slips as Fed cuts rates');
  assert.equal(article.description, 'The dollar weakened.');
  assert.equal(article.summary, null);
  assert.equal(article.canonicalUrl, 'https://finance.example.com/story/1');
  assert.equal(article.language, null);
  assert.equal(article.goldRelevance, null);
  assert.equal(article.publishedAt, new Date(1765000000 * 1000).toISOString());

  const url = new URL(requestedUrl);
  assert.equal(url.searchParams.get('category'), 'forex');
  assert.equal(url.searchParams.get('token'), 'fh-key');
});

test('Finnhub signale les réponses invalides et les limites', async () => {
  const key = { apiKey: 'fh-key', timeoutMs: 1000 };

  const invalid = new FinnhubNewsProvider({
    ...key,
    fetchImpl: async () => jsonResponse({}),
  });
  assert.equal((await invalid.fetchNews()).status, 'INVALID_RESPONSE');

  const noUsable = new FinnhubNewsProvider({
    ...key,
    fetchImpl: async () => jsonResponse([{ headline: 'Sans date', id: 1, datetime: 0 }]),
  });
  assert.equal((await noUsable.fetchNews()).status, 'INVALID_RESPONSE');

  const limited = new FinnhubNewsProvider({
    ...key,
    fetchImpl: async () => jsonResponse({}, 429),
  });
  assert.equal((await limited.fetchNews()).status, 'RATE_LIMITED');
});

test('NewsService construit la pagination et masque les champs internes', async () => {
  let receivedFilters = null;
  const row = {
    ...providerArticle(),
    category: 'GOLD',
    sentiment: 'UNKNOWN',
    goldImpact: 'UNKNOWN',
    impactLevel: 'UNKNOWN',
    id: '00000000-0000-4000-8000-000000000001',
    firstSeenAt: '2026-12-05T10:00:00.000Z',
    lastSeenAt: '2026-12-05T10:00:00.000Z',
    createdAt: '2026-12-05T10:00:00.000Z',
    updatedAt: '2026-12-05T10:00:00.000Z',
  };
  const repository = {
    list: async (filters) => {
      receivedFilters = filters;
      return { rows: [row], total: 25 };
    },
    findById: async () => null,
    stats: async () => ({ total: 0 }),
  };
  const service = new NewsService(repository);

  const result = await service.list({ page: 2, pageSize: 10, sort: 'published_desc' });
  assert.equal(result.pagination.page, 2);
  assert.equal(result.pagination.total, 25);
  assert.equal(result.pagination.totalPages, 3);
  assert.equal(result.pagination.hasNext, true);
  assert.equal(result.pagination.hasPrev, true);
  assert.equal(result.data[0].canonicalUrl, undefined);
  assert.equal(result.data[0].rawMetadata, undefined);
  assert.equal(receivedFilters.page, 2);
  assert.equal(receivedFilters.pageSize, 10);

  await assert.rejects(
    () => service.list({ page: 1, pageSize: 12, from: '2026-12-06', to: '2026-12-05', sort: 'published_desc' }),
    /date de début/i,
  );
  await assert.rejects(() => service.findById('missing'), /introuvable/i);
});
