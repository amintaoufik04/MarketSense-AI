const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { ForbiddenException, HttpException, UnauthorizedException } = require('@nestjs/common');
const { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } = require('@nestjs/common/constants');

const {
  AiAnalysisClient,
  AiAnalysisError,
  analysisErrorHttpStatus,
  resolveAiTimeoutMs,
  safeMessageForCode,
  validateAiAnalysisResponse,
} = require('../dist/modules/fundamental-analysis/ai-analysis.client.js');
const {
  FundamentalAnalysisController,
} = require('../dist/modules/fundamental-analysis/fundamental-analysis.controller.js');
const {
  FundamentalAnalysisService,
  FUNDAMENTAL_PROMPT_VERSION,
} = require('../dist/modules/fundamental-analysis/fundamental-analysis.service.js');
const {
  computeRetryAt,
  isRetryableAnalysisError,
} = require('../dist/modules/fundamental-analysis/analysis-retry.policy.js');
const { AdminGuard } = require('../dist/modules/news/guards/admin.guard.js');
const { JwtAuthGuard } = require('../dist/modules/auth/jwt-auth.guard.js');

const MODEL = 'gemini-3.5-flash-lite';
const TOKEN = 'super-secret-internal-token';
const ARTICLE_ID = randomUUID();

function aiResponse(overrides = {}) {
  return {
    article_id: ARTICLE_ID,
    provider: 'gemini',
    model: MODEL,
    prompt_version: FUNDAMENTAL_PROMPT_VERSION,
    latency_ms: 1234,
    usage: { input_tokens: 100, output_tokens: 50 },
    analysis: {
      sentiment: 'POSITIVE',
      gold_impact: 'BULLISH',
      impact_level: 'MEDIUM',
      confidence: 72,
      confidence_explanation: 'La Fed signale une pause.',
      economic_explanation: 'La baisse des taux soutient le prix de l’or.',
      uncertainty: 'Le calendrier dépend des prochaines statistiques.',
      key_factors: [
        { name: 'Fed dovish', direction: 'BULLISH', explanation: 'Baisse des taux attendue.' },
      ],
    },
    ...overrides,
  };
}

function fakeFetch(handler) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    return handler(url, init);
  };
  impl.calls = calls;
  return impl;
}

function jsonFetch(data, status = 200) {
  return fakeFetch(async () => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof data === 'string' ? data : JSON.stringify(data)),
  }));
}

function createClient(fetchImpl, overrides = {}) {
  return new AiAnalysisClient({
    serviceUrl: 'http://ai:8000',
    token: TOKEN,
    timeoutMs: 100,
    fetchImpl,
    ...overrides,
  });
}

function articleInput(overrides = {}) {
  return {
    article_id: ARTICLE_ID,
    title: 'Gold rises after Fed comments',
    description: null,
    summary: 'Gold gains.',
    source_name: 'Example',
    published_at: '2026-12-08T10:00:00.000Z',
    category: 'MONETARY_POLICY',
    ...overrides,
  };
}

function articleRecord(overrides = {}) {
  return {
    id: ARTICLE_ID,
    provider: 'marketaux',
    externalId: 'article-1',
    title: 'Gold rises after Fed comments',
    description: null,
    summary: 'Gold gains.',
    sourceName: 'Example',
    sourceUrl: 'https://example.com/gold',
    canonicalUrl: null,
    imageUrl: null,
    language: 'en',
    publishedAt: '2026-12-08T10:00:00.000Z',
    category: 'MONETARY_POLICY',
    sentiment: 'NEUTRAL',
    goldRelevance: null,
    goldImpact: 'NEUTRAL',
    impactLevel: 'LOW',
    rawMetadata: {},
    firstSeenAt: '2026-12-08T10:00:00.000Z',
    lastSeenAt: '2026-12-08T10:00:00.000Z',
    createdAt: '2026-12-08T10:00:00.000Z',
    updatedAt: '2026-12-08T10:00:00.000Z',
    ...overrides,
  };
}

function analysisRecord(overrides = {}) {
  return {
    id: randomUUID(),
    newsArticleId: ARTICLE_ID,
    status: 'PENDING',
    sentiment: null,
    goldImpact: null,
    impactLevel: null,
    confidence: null,
    confidenceExplanation: null,
    economicExplanation: null,
    uncertainty: null,
    keyFactors: [],
    model: MODEL,
    provider: 'gemini',
    promptVersion: FUNDAMENTAL_PROMPT_VERSION,
    latencyMs: null,
    usage: {},
    attemptCount: 0,
    errorCode: null,
    errorMessage: null,
    analyzedAt: null,
    nextAttemptAt: null,
    leaseToken: randomUUID(),
    createdAt: '2026-12-08T10:00:00.000Z',
    updatedAt: '2026-12-08T10:00:00.000Z',
    ...overrides,
  };
}

function createService(overrides = {}) {
  const calls = {
    ai: [],
    create: [],
    updateStatus: [],
    reserveArticleForAnalysis: [],
    markSuccess: [],
    markFailed: [],
  };
  const news = {
    findById: async () => articleRecord(),
    ...overrides.news,
  };
  const analyses = {
    findSuccessByArticleModelPrompt: async () => null,
    findByArticleModelPrompt: async () => null,
    create: async (input) => {
      calls.create.push(input);
      return analysisRecord({ status: input.status ?? 'PENDING' });
    },
    updateStatus: async (id, input) => {
      calls.updateStatus.push({ id, input });
      return analysisRecord({ id, status: input.status });
    },
    reserveArticleForAnalysis: async (input) => {
      calls.reserveArticleForAnalysis.push(input);
      return {
        kind: 'RESERVED',
        analysis: analysisRecord({ status: 'RUNNING' }),
        article: articleRecord(),
      };
    },
    renewLease: async () => analysisRecord({ status: 'RUNNING' }),
    markSuccess: async (id, leaseToken, input) => {
      calls.markSuccess.push({ id, leaseToken, input });
      return analysisRecord({ id, status: 'SUCCESS', ...input });
    },
    markFailed: async (id, leaseToken, input) => {
      calls.markFailed.push({ id, leaseToken, input });
      return analysisRecord({ id, status: 'FAILED', ...input });
    },
    findLatestByArticleId: async () => null,
    listByArticleId: async () => [],
    ...overrides.analyses,
  };
  const ai = {
    configured: true,
    analyze: async (input, expectations) => {
      calls.ai.push({ input, expectations });
      return aiResponse();
    },
    ...overrides.ai,
  };
  const service = new FundamentalAnalysisService(news, analyses, ai, {
    model: MODEL,
    promptVersion: FUNDAMENTAL_PROMPT_VERSION,
    retryBaseDelayMs: 60_000,
    ...overrides.options,
  });
  return { service, calls, news, analyses, ai };
}

test('AiAnalysisClient appelle le contrat AI avec les 7 champs et le token interne', async () => {
  const fetchImpl = jsonFetch(aiResponse());
  const client = createClient(fetchImpl);

  const result = await client.analyze(articleInput(), {
    articleId: ARTICLE_ID,
    model: MODEL,
    promptVersion: FUNDAMENTAL_PROMPT_VERSION,
  });

  assert.equal(result.analysis.sentiment, 'POSITIVE');
  assert.equal(fetchImpl.calls.length, 1);
  const { url, init } = fetchImpl.calls[0];
  assert.equal(url, 'http://ai:8000/api/v1/analyses/fundamental');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['X-Internal-Token'], TOKEN);
  assert.equal(init.headers['Content-Type'], 'application/json');
  assert.equal(init.redirect, 'error');
  assert.ok(init.signal);
  const body = JSON.parse(init.body);
  assert.deepEqual(Object.keys(body).sort(), [
    'article_id',
    'category',
    'description',
    'published_at',
    'source_name',
    'summary',
    'title',
  ]);
  assert.equal(body.article_id, ARTICLE_ID);
  assert.equal(body.description, null);
});

test('AiAnalysisClient échoue explicitement sans URL ou sans token', async () => {
  const fetchImpl = jsonFetch(aiResponse());

  await assert.rejects(
    () =>
      createClient(fetchImpl, { serviceUrl: '' }).analyze(articleInput(), {
        articleId: ARTICLE_ID,
        model: MODEL,
        promptVersion: FUNDAMENTAL_PROMPT_VERSION,
      }),
    (error) => error instanceof AiAnalysisError && error.code === 'AI_NOT_CONFIGURED',
  );
  await assert.rejects(
    () =>
      createClient(fetchImpl, { token: '' }).analyze(articleInput(), {
        articleId: ARTICLE_ID,
        model: MODEL,
        promptVersion: FUNDAMENTAL_PROMPT_VERSION,
      }),
    (error) => error instanceof AiAnalysisError && error.code === 'AI_NOT_CONFIGURED',
  );
  assert.equal(fetchImpl.calls.length, 0);

  await assert.rejects(
    () =>
      createClient(fetchImpl, { serviceUrl: 'ftp://ai' }).analyze(articleInput(), {
        articleId: ARTICLE_ID,
        model: MODEL,
        promptVersion: FUNDAMENTAL_PROMPT_VERSION,
      }),
    (error) => error instanceof AiAnalysisError && error.code === 'AI_NOT_CONFIGURED',
  );
});

test('AiAnalysisClient mappe timeout, réseau et indisponibilité sans fuite de token', async () => {
  const timeoutClient = createClient(
    (url, init) =>
      new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('aborted')));
      }),
    { timeoutMs: 10 },
  );
  await assert.rejects(
    () =>
      timeoutClient.analyze(articleInput(), {
        articleId: ARTICLE_ID,
        model: MODEL,
        promptVersion: FUNDAMENTAL_PROMPT_VERSION,
      }),
    (error) =>
      error instanceof AiAnalysisError &&
      error.code === 'TIMEOUT' &&
      !error.message.includes(TOKEN),
  );

  await assert.rejects(
    () =>
      createClient(async () => {
        throw new Error('socket closed');
      }).analyze(articleInput(), {
        articleId: ARTICLE_ID,
        model: MODEL,
        promptVersion: FUNDAMENTAL_PROMPT_VERSION,
      }),
    (error) =>
      error instanceof AiAnalysisError &&
      error.code === 'AI_UNAVAILABLE' &&
      !error.message.includes(TOKEN),
  );
});

test('AiAnalysisClient conserve les codes HTTP utiles du service AI', async () => {
  const cases = [
    [401, 'AUTH_ERROR', { error_code: 'AUTH_ERROR' }],
    [403, 'AUTH_ERROR', { error_code: 'AUTH_ERROR' }],
    [404, 'MODEL_NOT_FOUND', { error_code: 'MODEL_NOT_FOUND' }],
    [422, 'INVALID_REQUEST', { error_code: 'INVALID_REQUEST' }],
    [429, 'RATE_LIMITED', { error_code: 'RATE_LIMITED' }],
    [500, 'PROVIDER_ERROR', { error_code: 'PROVIDER_ERROR' }],
    [502, 'PROVIDER_ERROR', { error_code: 'PROVIDER_ERROR' }],
    [503, 'NOT_CONFIGURED', { error_code: 'NOT_CONFIGURED' }],
    [504, 'TIMEOUT', { error_code: 'TIMEOUT' }],
  ];

  for (const [status, expectedCode, payload] of cases) {
    const client = createClient(jsonFetch(payload, status));
    await assert.rejects(
      () =>
        client.analyze(articleInput(), {
          articleId: ARTICLE_ID,
          model: MODEL,
          promptVersion: FUNDAMENTAL_PROMPT_VERSION,
        }),
      (error) => error instanceof AiAnalysisError && error.code === expectedCode,
    );
    assert.equal(analysisErrorHttpStatus(expectedCode) >= 400, true);
  }

  const fallback = createClient(jsonFetch({}, 503));
  await assert.rejects(
    () =>
      fallback.analyze(articleInput(), {
        articleId: ARTICLE_ID,
        model: MODEL,
        promptVersion: FUNDAMENTAL_PROMPT_VERSION,
      }),
    (error) => error instanceof AiAnalysisError && error.code === 'PROVIDER_ERROR',
  );
});

test('AiAnalysisClient refuse les réponses invalides ou incohérentes', async () => {
  const base = aiResponse();
  const invalidCases = [
    { ...base, article_id: randomUUID() },
    { ...base, model: 'another-model' },
    { ...base, prompt_version: 'fundamental-v9' },
    { ...base, analysis: { ...base.analysis, confidence: 101 } },
    { ...base, analysis: { ...base.analysis, sentiment: 'MAYBE' } },
    { ...base, analysis: { ...base.analysis, gold_impact: 'UP' } },
    { ...base, analysis: { ...base.analysis, impact_level: 'EXTREME' } },
    { ...base, analysis: { ...base.analysis, confidence_explanation: '   ' } },
    { ...base, analysis: { ...base.analysis, key_factors: 'not-an-array' } },
    { ...base, analysis: { ...base.analysis, key_factors: [{ name: 'x', direction: 'UP', explanation: 'y' }] } },
  ];

  for (const payload of invalidCases) {
    const client = createClient(jsonFetch(payload));
    await assert.rejects(
      () =>
        client.analyze(articleInput(), {
          articleId: ARTICLE_ID,
          model: MODEL,
          promptVersion: FUNDAMENTAL_PROMPT_VERSION,
        }),
      (error) => error instanceof AiAnalysisError && error.code === 'INVALID_RESPONSE',
    );
  }

  assert.throws(
    () =>
      validateAiAnalysisResponse(
        { ...base, article_id: randomUUID() },
        { articleId: ARTICLE_ID, model: MODEL, promptVersion: FUNDAMENTAL_PROMPT_VERSION },
        12,
      ),
    (error) => error.code === 'INVALID_RESPONSE',
  );

  const invalidJson = createClient(jsonFetch('{not-json', 200));
  await assert.rejects(
    () =>
      invalidJson.analyze(articleInput(), {
        articleId: ARTICLE_ID,
        model: MODEL,
        promptVersion: FUNDAMENTAL_PROMPT_VERSION,
      }),
    (error) => error instanceof AiAnalysisError && error.code === 'INVALID_RESPONSE',
  );
});

test('resolveAiTimeoutMs respecte GEMINI_TIMEOUT_SECONDS avec marge', () => {
  assert.equal(resolveAiTimeoutMs('120'), 125000);
  assert.equal(resolveAiTimeoutMs(undefined), 125000);
  assert.equal(resolveAiTimeoutMs('0'), 6000);
  assert.equal(resolveAiTimeoutMs('9999'), 605000);
});

test('computeRetryAt applique un backoff progressif et respecte la limite de tentatives', () => {
  const now = new Date('2026-12-08T10:00:00.000Z');

  assert.equal(isRetryableAnalysisError('TIMEOUT'), true);
  assert.equal(isRetryableAnalysisError('RATE_LIMITED'), true);
  assert.equal(isRetryableAnalysisError('AUTH_ERROR'), false);
  assert.equal(isRetryableAnalysisError('MODEL_NOT_FOUND'), false);
  assert.equal(isRetryableAnalysisError('INVALID_REQUEST'), false);

  assert.equal(
    computeRetryAt({
      errorCode: 'TIMEOUT',
      attemptCount: 1,
      maxAttempts: 3,
      now,
      baseDelayMs: 60_000,
    }),
    '2026-12-08T10:01:00.000Z',
  );
  assert.equal(
    computeRetryAt({
      errorCode: 'RATE_LIMITED',
      attemptCount: 2,
      maxAttempts: 3,
      now,
      baseDelayMs: 60_000,
    }),
    '2026-12-08T10:02:00.000Z',
  );
  assert.equal(
    computeRetryAt({
      errorCode: 'TIMEOUT',
      attemptCount: 3,
      maxAttempts: 3,
      now,
      baseDelayMs: 60_000,
    }),
    null,
  );
  assert.equal(
    computeRetryAt({
      errorCode: 'AUTH_ERROR',
      attemptCount: 1,
      maxAttempts: 3,
      now,
      baseDelayMs: 60_000,
    }),
    null,
  );
});

test('FundamentalAnalysisService crée, exécute et enregistre une analyse SUCCESS', async () => {
  const { service, calls } = createService();

  const result = await service.analyzeArticle(ARTICLE_ID);

  assert.equal(result.status, 'SUCCESS');
  assert.equal(calls.ai.length, 1);
  assert.equal(calls.ai[0].expectations.model, MODEL);
  assert.equal(calls.ai[0].expectations.promptVersion, FUNDAMENTAL_PROMPT_VERSION);
  assert.deepEqual(Object.keys(calls.ai[0].input).sort(), [
    'article_id',
    'category',
    'description',
    'published_at',
    'source_name',
    'summary',
    'title',
  ]);
  assert.equal(calls.create.length, 0);
  assert.equal(calls.updateStatus.length, 0);
  assert.equal(calls.reserveArticleForAnalysis.length, 1);
  assert.equal(calls.reserveArticleForAnalysis[0].articleId, ARTICLE_ID);
  assert.equal(calls.reserveArticleForAnalysis[0].model, MODEL);
  assert.equal(calls.markSuccess.length, 1);
  assert.equal(calls.markSuccess[0].input.sentiment, 'POSITIVE');
  assert.equal(calls.markSuccess[0].input.confidence, 72);
  assert.equal(calls.markFailed.length, 0);
});

test('FundamentalAnalysisService retourne un SUCCESS existant sans rappeler AI', async () => {
  const existing = analysisRecord({ status: 'SUCCESS', sentiment: 'POSITIVE' });
  const { service, calls } = createService({
    analyses: {
      reserveArticleForAnalysis: async () => ({ kind: 'SUCCESS', analysis: existing }),
    },
  });

  const result = await service.analyzeArticle(ARTICLE_ID);

  assert.equal(result.id, existing.id);
  assert.equal(result.status, 'SUCCESS');
  assert.equal(result.leaseToken, undefined);
  assert.equal(calls.ai.length, 0);
  assert.equal(calls.create.length, 0);
  assert.equal(calls.updateStatus.length, 0);
  assert.equal(calls.markSuccess.length, 0);
  assert.equal(calls.markFailed.length, 0);
});

test('FundamentalAnalysisService réutilise une ligne FAILED et ne réécrit pas l’historique', async () => {
  const existing = analysisRecord({
    status: 'FAILED',
    errorCode: 'TIMEOUT',
    attemptCount: 1,
  });
  const { service, calls } = createService({
    analyses: {
      reserveArticleForAnalysis: async () => ({
        kind: 'RESERVED',
        analysis: existing,
        article: articleRecord(),
      }),
    },
  });

  const result = await service.analyzeArticle(ARTICLE_ID);

  assert.equal(result.status, 'SUCCESS');
  assert.equal(calls.create.length, 0);
  assert.equal(calls.updateStatus.length, 0);
  assert.equal(calls.markSuccess[0].id, existing.id);
});

test('FundamentalAnalysisService refuse de doubler une analyse RUNNING active', async () => {
  const existing = analysisRecord({
    status: 'RUNNING',
    nextAttemptAt: new Date(Date.now() + 60_000).toISOString(),
  });
  const { service, calls } = createService({
    analyses: {
      reserveArticleForAnalysis: async () => ({ kind: 'RUNNING', analysis: existing }),
    },
  });

  await assert.rejects(
    () => service.analyzeArticle(ARTICLE_ID),
    (error) =>
      error instanceof HttpException &&
      error.getStatus() === 409 &&
      error.getResponse().errorCode === 'ANALYSIS_ALREADY_RUNNING',
  );
  assert.equal(calls.ai.length, 0);
  assert.equal(calls.markSuccess.length, 0);
  assert.equal(calls.markFailed.length, 0);
});

test('FundamentalAnalysisService renvoie 404 si l’article ou l’analyse n’existe pas', async () => {
  const missingArticle = createService({
    news: { findById: async () => null },
    analyses: { reserveArticleForAnalysis: async () => null },
  });
  await assert.rejects(
    () => missingArticle.service.analyzeArticle(ARTICLE_ID),
    (error) => error instanceof HttpException && error.getStatus() === 404,
  );
  await assert.rejects(
    () => missingArticle.service.getLatest(ARTICLE_ID),
    (error) => error instanceof HttpException && error.getStatus() === 404,
  );

  const noAnalysis = createService();
  await assert.rejects(
    () => noAnalysis.service.getLatest(ARTICLE_ID),
    (error) => error instanceof HttpException && error.getStatus() === 404,
  );
});

test('FundamentalAnalysisService échoue explicitement sans GEMINI_MODEL', async () => {
  const { service, calls } = createService();
  const unconfigured = new FundamentalAnalysisService(
    { findById: async () => articleRecord() },
    {
      findSuccessByArticleModelPrompt: async () => null,
      findByArticleModelPrompt: async () => null,
      create: async () => {
        throw new Error('ne doit pas être appelé');
      },
    },
    { analyze: async () => aiResponse() },
    { model: '', promptVersion: FUNDAMENTAL_PROMPT_VERSION },
  );

  await assert.rejects(
    () => unconfigured.analyzeArticle(ARTICLE_ID),
    (error) =>
      error instanceof HttpException &&
      error.getStatus() === 503 &&
      error.getResponse().errorCode === 'AI_NOT_CONFIGURED',
  );
  assert.equal(calls.ai.length, 0);
  assert.equal(service instanceof FundamentalAnalysisService, true);
});

test('FundamentalAnalysisService enregistre FAILED et conserve TIMEOUT sans NEUTRAL', async () => {
  const { service, calls } = createService({
    ai: {
      analyze: async () => {
        throw new AiAnalysisError('TIMEOUT', safeMessageForCode('TIMEOUT'), 504, 15000);
      },
    },
  });

  await assert.rejects(
    () => service.analyzeArticle(ARTICLE_ID),
    (error) =>
      error instanceof HttpException &&
      error.getStatus() === 504 &&
      error.getResponse().errorCode === 'TIMEOUT' &&
      Boolean(error.getResponse().analysisId),
  );

  assert.equal(calls.markFailed.length, 1);
  assert.equal(calls.markFailed[0].input.errorCode, 'TIMEOUT');
  assert.equal(calls.markFailed[0].input.latencyMs, 15000);
  assert.ok(calls.markFailed[0].input.nextAttemptAt);
  assert.equal(calls.markSuccess.length, 0);
  assert.notEqual(calls.markFailed[0].input.sentiment, 'NEUTRAL');
  assert.equal(calls.reserveArticleForAnalysis.length, 1);
});

test('FundamentalAnalysisService ne replanifie pas les erreurs permanentes', async () => {
  const { service, calls } = createService({
    ai: {
      analyze: async () => {
        throw new AiAnalysisError('AUTH_ERROR', safeMessageForCode('AUTH_ERROR'), 401, 25);
      },
    },
  });

  await assert.rejects(
    () => service.analyzeArticle(ARTICLE_ID),
    (error) =>
      error instanceof HttpException &&
      error.getStatus() === 401 &&
      error.getResponse().errorCode === 'AUTH_ERROR' &&
      error.getResponse().retryAt === undefined,
  );
  assert.equal(calls.markFailed[0].input.errorCode, 'AUTH_ERROR');
  assert.equal(calls.markFailed[0].input.nextAttemptAt, null);
});

test('FundamentalAnalysisService n’analyse pas sans token interne', async () => {
  const { service, calls } = createService({ ai: { configured: false } });

  await assert.rejects(
    () => service.analyzeArticle(ARTICLE_ID),
    (error) =>
      error instanceof HttpException &&
      error.getStatus() === 503 &&
      error.getResponse().errorCode === 'AI_NOT_CONFIGURED',
  );
  assert.equal(calls.reserveArticleForAnalysis.length, 0);
  assert.equal(calls.ai.length, 0);
});

test('FundamentalAnalysisService traduit une réponse AI invalide et une erreur inattendue', async () => {
  const invalid = createService({
    ai: {
      analyze: async () => {
        throw new AiAnalysisError('INVALID_RESPONSE', safeMessageForCode('INVALID_RESPONSE'), 502, 90);
      },
    },
  });
  await assert.rejects(
    () => invalid.service.analyzeArticle(ARTICLE_ID),
    (error) =>
      error instanceof HttpException &&
      error.getStatus() === 502 &&
      error.getResponse().errorCode === 'INVALID_RESPONSE',
  );
  assert.equal(invalid.calls.markFailed[0].input.errorCode, 'INVALID_RESPONSE');

  const unexpected = createService({
    ai: {
      analyze: async () => {
        throw new Error('boom with sensitive detail');
      },
    },
  });
  await assert.rejects(
    () => unexpected.service.analyzeArticle(ARTICLE_ID),
    (error) =>
      error instanceof HttpException &&
      error.getStatus() === 500 &&
      error.getResponse().errorCode === 'INTERNAL_ERROR' &&
      !JSON.stringify(error.getResponse()).includes('sensitive'),
  );
  assert.equal(unexpected.calls.markFailed[0].input.errorCode, 'INTERNAL_ERROR');
});

test('FundamentalAnalysisService expose l’historique de toutes les versions', async () => {
  const rows = [
    analysisRecord({ status: 'SUCCESS', promptVersion: 'fundamental-v2' }),
    analysisRecord({ status: 'SUCCESS', promptVersion: 'fundamental-v1' }),
  ];
  const { service } = createService({
    analyses: {
      listByArticleId: async () => rows,
    },
  });

  const history = await service.getHistory(ARTICLE_ID);

  assert.equal(history.total, 2);
  assert.equal(history.data.length, 2);
  assert.deepEqual(history.analyses, history.data);
  assert.deepEqual(
    history.data.map((analysis) => analysis.id),
    rows.map((analysis) => analysis.id),
  );
  assert.equal(history.data.every((analysis) => analysis.leaseToken === undefined), true);
  assert.equal(history.data.every((analysis) => analysis.usage === undefined), true);
});

test('Le contrôleur expose les routes et protège uniquement le déclenchement par JWT + ADMIN', () => {
  const controllerPath = Reflect.getMetadata(PATH_METADATA, FundamentalAnalysisController);
  assert.equal(controllerPath, 'news');

  const analyzePath = Reflect.getMetadata(
    PATH_METADATA,
    FundamentalAnalysisController.prototype.analyze,
  );
  const latestPath = Reflect.getMetadata(
    PATH_METADATA,
    FundamentalAnalysisController.prototype.latest,
  );
  const historyPath = Reflect.getMetadata(
    PATH_METADATA,
    FundamentalAnalysisController.prototype.history,
  );
  assert.equal(analyzePath, ':id/analyze');
  assert.equal(latestPath, ':id/analysis');
  assert.equal(historyPath, ':id/analyses');
  assert.equal(
    Reflect.getMetadata(METHOD_METADATA, FundamentalAnalysisController.prototype.analyze),
    1,
  );
  assert.equal(
    Reflect.getMetadata(METHOD_METADATA, FundamentalAnalysisController.prototype.latest),
    0,
  );
  assert.equal(
    Reflect.getMetadata(METHOD_METADATA, FundamentalAnalysisController.prototype.history),
    0,
  );

  const guards = Reflect.getMetadata(
    GUARDS_METADATA,
    FundamentalAnalysisController.prototype.analyze,
  );
  assert.deepEqual(guards, [JwtAuthGuard, AdminGuard]);
  assert.equal(
    Reflect.getMetadata(GUARDS_METADATA, FundamentalAnalysisController.prototype.latest),
    undefined,
  );
  assert.equal(
    Reflect.getMetadata(GUARDS_METADATA, FundamentalAnalysisController.prototype.history),
    undefined,
  );
});

test('JwtAuthGuard et AdminGuard refusent les utilisateurs non autorisés', async () => {
  const request = { headers: { authorization: 'Bearer valid' } };
  const context = { switchToHttp: () => ({ getRequest: () => request }) };
  const jwt = {
    verifyAsync: async (token) => {
      if (token !== 'valid') throw new Error('invalid');
      return { sub: 'user-1', role: 'ADMIN' };
    },
  };
  const jwtGuard = new JwtAuthGuard(jwt);
  assert.equal(await jwtGuard.canActivate(context), true);
  assert.equal(request.user.role, 'ADMIN');

  await assert.rejects(
    () =>
      new JwtAuthGuard(jwt).canActivate({
        switchToHttp: () => ({ getRequest: () => ({ headers: {} }) }),
      }),
    (error) => error instanceof UnauthorizedException,
  );
  await assert.rejects(
    () =>
      new JwtAuthGuard(jwt).canActivate({
        switchToHttp: () => ({ getRequest: () => ({ headers: { authorization: 'Bearer bad' } }) }),
      }),
    (error) => error instanceof UnauthorizedException,
  );

  const adminGuard = new AdminGuard();
  assert.equal(
    adminGuard.canActivate({
      switchToHttp: () => ({ getRequest: () => ({ user: { role: 'ADMIN' } }) }),
    }),
    true,
  );
  assert.throws(
    () =>
      adminGuard.canActivate({
        switchToHttp: () => ({ getRequest: () => ({ user: { role: 'TRADER' } }) }),
      }),
    (error) => error instanceof ForbiddenException,
  );
  assert.throws(
    () => adminGuard.canActivate({ switchToHttp: () => ({ getRequest: () => ({}) }) }),
    (error) => error instanceof ForbiddenException,
  );
});
