const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

const { MigrationService } = require('../dist/database/migration.service.js');
const { NewsClassifier } = require('../dist/modules/news/news.classifier.js');
const { NewsRepository } = require('../dist/modules/news/news.repository.js');
const { NewsService } = require('../dist/modules/news/news.service.js');
const { NewsSyncService } = require('../dist/modules/news/news-sync.service.js');
const { isUniqueViolation } = require('../dist/modules/news/news.utils.js');

const DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://marketsense:marketsense_dev@localhost:5433/marketsense';
const pool = new Pool({ connectionString: DATABASE_URL });

before(async () => {
  await new MigrationService(pool).run();
});

after(async () => {
  await pool.end();
});

function makeArticle(tag, overrides = {}) {
  const id = overrides.externalId ?? `${tag}-${Math.random().toString(16).slice(2)}`;
  return {
    provider: 'marketaux',
    externalId: id,
    title: 'Gold news',
    description: 'Description',
    summary: null,
    sourceName: 'Test Source',
    sourceUrl: `https://news.example.com/${id}?utm_source=test`,
    canonicalUrl: `https://news.example.com/${id}`,
    imageUrl: null,
    language: 'en',
    publishedAt: '2026-12-05T10:00:00.000Z',
    goldRelevance: null,
    rawMetadata: { id },
    category: 'GOLD',
    sentiment: 'UNKNOWN',
    goldImpact: 'UNKNOWN',
    impactLevel: 'UNKNOWN',
    ...overrides,
  };
}

async function withTransaction(fn) {
  const client = await pool.connect();
  const repository = new NewsRepository({
    query: (text, params) => client.query(text, params),
  });
  try {
    await client.query('BEGIN');
    await fn({ repo: repository, client });
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    client.release();
  }
}

test('repository : listes, filtres, pagination et statistiques', async () => {
  await withTransaction(async ({ repo }) => {
    const tag = randomUUID();
    const a = makeArticle(tag, {
      externalId: `${tag}-a`,
      title: 'Fed holds rates steady',
      category: 'FED',
      publishedAt: '2026-12-05T10:00:00.000Z',
    });
    const b = makeArticle(tag, {
      externalId: `${tag}-b`,
      title: 'Gold rises on weaker dollar',
      category: 'GOLD',
      publishedAt: '2026-12-06T10:00:00.000Z',
    });
    const c = makeArticle(tag, {
      provider: 'finnhub',
      externalId: `${tag}-c`,
      title: 'CPI inflation cools',
      category: 'INFLATION',
      publishedAt: '2026-12-04T10:00:00.000Z',
    });

    for (const article of [a, b, c]) await repo.upsertArticle(article);

    const all = await repo.list({ page: 1, pageSize: 10, sort: 'published_desc' });
    assert.equal(all.total, 3);
    assert.deepEqual(all.rows.map((row) => row.title), [b.title, a.title, c.title]);

    const search = await repo.list({ page: 1, pageSize: 10, sort: 'published_desc', search: 'gold' });
    assert.equal(search.total, 1);
    assert.equal(search.rows[0].title, b.title);

    const category = await repo.list({ page: 1, pageSize: 10, sort: 'published_desc', category: 'FED' });
    assert.equal(category.total, 1);
    assert.equal(category.rows[0].title, a.title);

    const from = await repo.list({
      page: 1,
      pageSize: 10,
      sort: 'published_desc',
      from: new Date('2026-12-05T00:00:00Z'),
    });
    assert.equal(from.total, 2);
    assert.deepEqual(from.rows.map((row) => row.title), [b.title, a.title]);

    const to = await repo.list({
      page: 1,
      pageSize: 10,
      sort: 'published_desc',
      to: new Date('2026-12-05T23:59:59Z'),
    });
    assert.equal(to.total, 2);
    assert.deepEqual(to.rows.map((row) => row.title), [a.title, c.title]);

    const asc = await repo.list({ page: 1, pageSize: 10, sort: 'published_asc' });
    assert.deepEqual(asc.rows.map((row) => row.title), [c.title, a.title, b.title]);

    const service = new NewsService(repo);
    const page = await service.list({ page: 2, pageSize: 2, sort: 'published_desc' });
    assert.equal(page.pagination.total, 3);
    assert.equal(page.pagination.totalPages, 2);
    assert.equal(page.pagination.hasPrev, true);
    assert.equal(page.pagination.hasNext, false);
    assert.deepEqual(page.data.map((row) => row.title), [c.title]);
    assert.equal(page.data[0].canonicalUrl, undefined);

    const stats = await repo.stats();
    assert.equal(stats.total, 3);
    assert.equal(stats.byCategory.FED, 1);
    assert.equal(stats.byCategory.GOLD, 1);
    assert.equal(stats.byCategory.INFLATION, 1);
    assert.equal(stats.byProvider.marketaux, 2);
    assert.equal(stats.byProvider.finnhub, 1);
    assert.equal(stats.latestPublishedAt, b.publishedAt);

    const counts = await repo.getProviderCounts();
    assert.equal(counts.marketaux, 2);
    assert.equal(counts.finnhub, 1);
  });
});

test('repository : upsert, mise à jour et contrainte canonique', async () => {
  await withTransaction(async ({ repo, client }) => {
    const tag = randomUUID();
    const article = makeArticle(tag, { externalId: `${tag}-a` });

    const first = await repo.upsertArticle(article);
    assert.equal(first.inserted, true);

    const second = await repo.upsertArticle({ ...article, title: 'Titre mis à jour' });
    assert.equal(second.inserted, false);

    const row = await client.query(
      'SELECT id FROM news_articles WHERE provider = $1 AND external_id = $2',
      [article.provider, article.externalId],
    );
    const found = await repo.findById(row.rows[0].id);
    assert.equal(found.title, 'Titre mis à jour');

    const existing = await repo.findExistingCanonical([article.canonicalUrl]);
    assert.equal(existing.length, 1);
    assert.equal(existing[0].externalId, article.externalId);

    const touched = await repo.touchCanonical([article.canonicalUrl]);
    assert.equal(touched, 1);

    await client.query('SAVEPOINT canonical_dup');
    await assert.rejects(
      () =>
        repo.upsertArticle(
          makeArticle(tag, {
            provider: 'finnhub',
            externalId: `${tag}-b`,
            sourceUrl: article.sourceUrl,
            canonicalUrl: article.canonicalUrl,
          }),
        ),
      (error) => isUniqueViolation(error),
    );
    await client.query('ROLLBACK TO SAVEPOINT canonical_dup');
  });
});

test('repository : journalise les synchronisations', async () => {
  await withTransaction(async ({ repo, client }) => {
    const runId = await repo.startSyncRun('MANUAL', ['marketaux', 'finnhub'], null);
    const running = await repo.getLatestRun();
    assert.equal(running.id, runId);
    assert.equal(running.status, 'RUNNING');
    assert.deepEqual(running.providers, [
      { provider: 'marketaux', status: 'RUNNING' },
      { provider: 'finnhub', status: 'RUNNING' },
    ]);

    const result = {
      ok: true,
      status: 'SUCCESS',
      trigger: 'MANUAL',
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      durationMs: 10,
      providers: [
        {
          provider: 'marketaux',
          configured: true,
          status: 'SUCCESS',
          fetched: 2,
          inserted: 2,
          updated: 0,
          duplicates: 0,
          errors: 0,
        },
        {
          provider: 'finnhub',
          configured: true,
          status: 'SUCCESS',
          fetched: 1,
          inserted: 1,
          updated: 0,
          duplicates: 0,
          errors: 0,
        },
      ],
      totals: { fetched: 3, inserted: 3, updated: 0, duplicates: 0 },
      message: 'Synchronisation réussie.',
    };
    await repo.finishSyncRun(runId, result);

    const latest = await repo.getLatestRun();
    assert.equal(latest.status, 'SUCCESS');
    assert.equal(latest.errorMessage, null);
    assert.equal(latest.articlesFetched, 3);
    assert.equal(latest.providers.length, 2);

    const success = await repo.getLatestSuccessRun();
    assert.equal(success.id, runId);

    const times = await repo.getProviderSuccessTimes();
    assert.ok(times.marketaux);
    assert.ok(times.finnhub);

    const direct = await client.query('SELECT triggered_by FROM news_sync_runs WHERE id = $1', [runId]);
    assert.equal(direct.rows[0].triggered_by, null);
  });
});

function syncProviders(tag) {
  const a = makeArticle(tag, {
    externalId: `${tag}-a`,
    canonicalUrl: `https://news.example.com/${tag}/a`,
    sourceUrl: `https://news.example.com/${tag}/a?utm_source=test`,
    title: 'Fed holds rates',
  });
  const b = makeArticle(tag, {
    externalId: `${tag}-b`,
    canonicalUrl: `https://news.example.com/${tag}/b`,
    sourceUrl: `https://news.example.com/${tag}/b?utm_source=test`,
    title: 'Gold climbs',
  });
  const c = makeArticle(tag, {
    provider: 'finnhub',
    externalId: `${tag}-c`,
    canonicalUrl: `https://news.example.com/${tag}/c`,
    sourceUrl: `https://news.example.com/${tag}/c?utm_source=test`,
    title: 'Dollar slips',
  });
  const duplicate = makeArticle(tag, {
    provider: 'finnhub',
    externalId: `${tag}-a-fh`,
    canonicalUrl: a.canonicalUrl,
    sourceUrl: a.sourceUrl,
    title: 'Même article',
  });

  const marketaux = {
    name: 'marketaux',
    configured: true,
    fetchNews: async () => ({
      provider: 'marketaux',
      configured: true,
      status: 'SUCCESS',
      articles: [a, b],
    }),
  };
  const finnhub = {
    name: 'finnhub',
    configured: true,
    fetchNews: async () => ({
      provider: 'finnhub',
      configured: true,
      status: 'SUCCESS',
      articles: [duplicate, c],
    }),
  };

  return { a, b, c, marketaux, finnhub };
}

test('NewsSyncService : déduplique, persiste et expose le statut', async () => {
  await withTransaction(async ({ repo, client }) => {
    const tag = randomUUID();
    const { marketaux, finnhub } = syncProviders(tag);
    const sync = new NewsSyncService([marketaux, finnhub], repo, new NewsClassifier(), {
      run: async () => undefined,
    });

    const userId = randomUUID();
    const result = await sync.runSync('MANUAL', userId);
    assert.equal(result.ok, true);
    assert.equal(result.status, 'SUCCESS');
    assert.equal(result.totals.fetched, 4);
    assert.equal(result.totals.inserted, 3);
    assert.equal(result.totals.duplicates, 1);
    assert.equal(result.providers[0].inserted, 2);
    assert.equal(result.providers[1].inserted, 1);
    assert.equal(result.providers[1].duplicates, 1);

    const list = await repo.list({ page: 1, pageSize: 10, sort: 'published_desc' });
    assert.equal(list.total, 3);

    const latest = await repo.getLatestRun();
    assert.equal(latest.status, 'SUCCESS');
    const direct = await client.query('SELECT triggered_by FROM news_sync_runs WHERE id = $1', [latest.id]);
    assert.equal(direct.rows[0].triggered_by, userId);

    const status = await sync.getStatus();
    assert.equal(status.isRunning, false);
    assert.equal(status.lastStatus, 'SUCCESS');
    assert.equal(status.totals.fetched, 4);
    assert.equal(status.providers.find((item) => item.provider === 'marketaux').articlesStored, 2);
    assert.equal(status.providers.find((item) => item.provider === 'finnhub').articlesStored, 1);
    assert.equal(status.providers.every((item) => item.configured), true);
  });
});

test('NewsSyncService : une seconde synchronisation met à jour sans doublon', async () => {
  await withTransaction(async ({ repo }) => {
    const tag = randomUUID();
    const { marketaux, finnhub } = syncProviders(tag);
    const sync = new NewsSyncService([marketaux, finnhub], repo, new NewsClassifier(), {
      run: async () => undefined,
    });

    await sync.runSync('MANUAL');
    const second = await sync.runSync('MANUAL');
    assert.equal(second.status, 'SUCCESS');
    assert.equal(second.totals.fetched, 4);
    assert.equal(second.totals.inserted, 0);
    assert.equal(second.totals.updated, 3);
    assert.equal(second.totals.duplicates, 1);

    const list = await repo.list({ page: 1, pageSize: 10, sort: 'published_desc' });
    assert.equal(list.total, 3);
  });
});

test('NewsSyncService : signale PARTIAL et SKIPPED sans faux succès', async () => {
  await withTransaction(async ({ repo }) => {
    const tag = randomUUID();
    const article = makeArticle(tag);
    const ok = {
      name: 'marketaux',
      configured: true,
      fetchNews: async () => ({
        provider: 'marketaux',
        configured: true,
        status: 'SUCCESS',
        articles: [article],
      }),
    };
    const failed = {
      name: 'finnhub',
      configured: true,
      fetchNews: async () => ({
        provider: 'finnhub',
        configured: true,
        status: 'ERROR',
        articles: [],
        message: 'Panne fournisseur',
      }),
    };

    const sync = new NewsSyncService([ok, failed], repo, new NewsClassifier(), {
      run: async () => undefined,
    });
    const partial = await sync.runSync('SCHEDULED');
    assert.equal(partial.ok, false);
    assert.equal(partial.status, 'PARTIAL');
    assert.match(partial.message, /partielle/i);
    assert.equal(partial.totals.fetched, 1);
    assert.equal(partial.totals.inserted, 1);

    const latest = await repo.getLatestRun();
    assert.equal(latest.status, 'PARTIAL');
    assert.match(latest.errorMessage, /partielle/i);

    const skippedSync = new NewsSyncService(
      [
        {
          name: 'marketaux',
          configured: false,
          fetchNews: async () => ({
            provider: 'marketaux',
            configured: false,
            status: 'SKIPPED',
            articles: [],
            message: 'Clé absente',
          }),
        },
        {
          name: 'finnhub',
          configured: false,
          fetchNews: async () => ({
            provider: 'finnhub',
            configured: false,
            status: 'SKIPPED',
            articles: [],
            message: 'Clé absente',
          }),
        },
      ],
      repo,
      new NewsClassifier(),
      { run: async () => undefined },
    );

    const skipped = await skippedSync.runSync('MANUAL');
    assert.equal(skipped.ok, false);
    assert.equal(skipped.status, 'SKIPPED');
    assert.equal(skipped.totals.fetched, 0);

    const skippedLatest = await repo.getLatestRun();
    assert.equal(skippedLatest.status, 'SKIPPED');
    assert.match(skippedLatest.errorMessage, /Aucun fournisseur/i);
  });
});

test('NewsSyncService : refuse une synchronisation manuelle concurrente', async () => {
  await withTransaction(async ({ repo }) => {
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const provider = {
      name: 'marketaux',
      configured: true,
      fetchNews: async () => {
        await gate;
        return { provider: 'marketaux', configured: true, status: 'SUCCESS', articles: [] };
      },
    };
    const sync = new NewsSyncService([provider], repo, new NewsClassifier(), {
      run: async () => undefined,
    });

    const first = sync.runSync('MANUAL');
    assert.throws(() => sync.runSync('MANUAL'), /déjà en cours/i);
    release();
    const result = await first;
    assert.equal(result.status, 'SUCCESS');

    const status = await sync.getStatus();
    assert.equal(status.isRunning, false);
  });
});
