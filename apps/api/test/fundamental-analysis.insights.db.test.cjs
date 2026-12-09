const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

const { requireTestDatabaseUrl } = require('./db-test-config.cjs');
const { MigrationService } = require('../dist/database/migration.service.js');
const { NewsRepository } = require('../dist/modules/news/news.repository.js');
const {
  FundamentalAnalysisRepository,
} = require('../dist/modules/fundamental-analysis/fundamental-analysis.repository.js');
const {
  FundamentalAnalysisService,
  FUNDAMENTAL_PROMPT_VERSION,
} = require('../dist/modules/fundamental-analysis/fundamental-analysis.service.js');

const DATABASE_URL = requireTestDatabaseUrl();
const pool = new Pool({ connectionString: DATABASE_URL });

before(async () => {
  await new MigrationService(pool).run();
});

after(async () => {
  await pool.end();
});

async function createNewsArticle(client, overrides = {}) {
  const externalId = overrides.externalId ?? `insights-${randomUUID()}`;
  const result = await client.query(
    `INSERT INTO news_articles (
       provider, external_id, title, description, summary, source_name, source_url,
       published_at, category
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9)
     RETURNING id`,
    [
      overrides.provider ?? 'marketaux',
      externalId,
      overrides.title ?? 'Gold market news',
      overrides.description ?? 'Description',
      overrides.summary ?? 'Summary',
      overrides.sourceName ?? 'Test Source',
      overrides.sourceUrl ?? `https://example.com/${externalId}`,
      overrides.publishedAt ?? '2026-12-08T10:00:00.000Z',
      overrides.category ?? 'GOLD',
    ],
  );
  return result.rows[0].id;
}

async function createAnalysis(client, articleId, overrides = {}) {
  const result = await client.query(
    `INSERT INTO fundamental_analyses (
       news_article_id, status, sentiment, gold_impact, impact_level, confidence,
       confidence_explanation, economic_explanation, uncertainty, key_factors,
       model, provider, prompt_version, latency_ms, attempt_count, error_code,
       error_message, analyzed_at, next_attempt_at, lease_token, created_at, updated_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb,
       $11, $12, $13, $14, $15, $16, $17, $18::timestamptz, $19::timestamptz,
       $20, $21::timestamptz, $22::timestamptz
     )
     RETURNING *`,
    [
      articleId,
      overrides.status ?? 'PENDING',
      overrides.sentiment ?? null,
      overrides.goldImpact ?? null,
      overrides.impactLevel ?? null,
      overrides.confidence ?? null,
      overrides.confidenceExplanation ?? null,
      overrides.economicExplanation ?? null,
      overrides.uncertainty ?? null,
      JSON.stringify(overrides.keyFactors ?? []),
      overrides.model ?? 'insights-test-model',
      overrides.provider ?? 'gemini',
      overrides.promptVersion ?? 'fundamental-v1',
      overrides.latencyMs ?? null,
      overrides.attemptCount ?? 0,
      overrides.errorCode ?? null,
      overrides.errorMessage ?? null,
      overrides.analyzedAt ?? null,
      overrides.nextAttemptAt ?? null,
      overrides.leaseToken ?? null,
      overrides.createdAt ?? new Date().toISOString(),
      overrides.updatedAt ?? new Date().toISOString(),
    ],
  );
  return result.rows[0];
}

function createService(repo, news, overrides = {}) {
  return new FundamentalAnalysisService(
    news,
    repo,
    { configured: true, analyze: async () => { throw new Error('AI ne doit pas être appelé.'); } },
    {
      model: 'gemini-insights-test',
      promptVersion: FUNDAMENTAL_PROMPT_VERSION,
      maxAttempts: 3,
      now: () => new Date('2026-12-08T12:00:00.000Z'),
      ...overrides,
    },
  );
}

async function withTransaction(fn) {
  const client = await pool.connect();
  const repo = new FundamentalAnalysisRepository({
    query: (text, params) => client.query(text, params),
  });
  const news = new NewsRepository({
    query: (text, params) => client.query(text, params),
  });
  const service = createService(repo, news);
  try {
    await client.query('BEGIN');
    await fn({ client, repo, news, service });
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    client.release();
  }
}

function offsetDate(ms) {
  return new Date(Date.now() - ms).toISOString();
}

test('statistiques : comptes par statut, couverture unique, taux et activité', async () => {
  await withTransaction(async ({ client, service }) => {
    const model = `stats-${randomUUID()}`;
    const promptVersion = 'stats-v1';
    const articleA = await createNewsArticle(client, { title: 'Article A' });
    const articleB = await createNewsArticle(client, { title: 'Article B' });
    const articleC = await createNewsArticle(client, { title: 'Article C' });
    const articleD = await createNewsArticle(client, { title: 'Article D' });
    const articleE = await createNewsArticle(client, { title: 'Article E' });
    await createNewsArticle(client, { title: 'Article jamais analysé' });

    await createAnalysis(client, articleA, {
      status: 'SUCCESS',
      model,
      promptVersion,
      sentiment: 'POSITIVE',
      goldImpact: 'BULLISH',
      impactLevel: 'HIGH',
      confidence: 80,
      analyzedAt: offsetDate(60_000),
      createdAt: offsetDate(60_000),
      updatedAt: offsetDate(60_000),
    });
    await createAnalysis(client, articleA, {
      status: 'FAILED',
      model,
      promptVersion: 'stats-v2',
      errorCode: 'TIMEOUT',
      createdAt: offsetDate(60_000),
      updatedAt: offsetDate(60_000),
    });
    await createAnalysis(client, articleB, {
      status: 'PENDING',
      model,
      promptVersion,
      createdAt: offsetDate(2 * 86_400_000),
      updatedAt: offsetDate(2 * 86_400_000),
    });
    await createAnalysis(client, articleC, {
      status: 'RUNNING',
      model,
      promptVersion,
      leaseToken: randomUUID(),
      nextAttemptAt: offsetDate(-300_000),
      createdAt: offsetDate(10 * 86_400_000),
      updatedAt: offsetDate(10 * 86_400_000),
    });
    await createAnalysis(client, articleD, {
      status: 'SKIPPED',
      model,
      promptVersion,
      createdAt: offsetDate(40 * 86_400_000),
      updatedAt: offsetDate(40 * 86_400_000),
    });
    await createAnalysis(client, articleE, {
      status: 'FAILED',
      model,
      promptVersion,
      errorCode: 'TIMEOUT',
      createdAt: offsetDate(40 * 86_400_000),
      updatedAt: offsetDate(40 * 86_400_000),
    });

    const eligible = Number(
      (await client.query('SELECT COUNT(*)::int AS count FROM news_articles')).rows[0].count,
    );
    const stats = await service.getStats({ model });
    assert.equal(stats.filters.model, model);
    assert.equal(stats.articles.eligible, eligible);
    assert.equal(stats.articles.analyzed, 5);
    assert.equal(stats.articles.withSuccess, 1);
    assert.equal(stats.articles.notAnalyzed, eligible - 5);
    assert.equal(stats.analyses.total, 6);
    assert.equal(stats.analyses.success, 1);
    assert.equal(stats.analyses.failed, 2);
    assert.equal(stats.analyses.pending, 1);
    assert.equal(stats.analyses.running, 1);
    assert.equal(stats.analyses.skipped, 1);
    assert.deepEqual(stats.analyses.byStatus, {
      PENDING: 1,
      RUNNING: 1,
      SUCCESS: 1,
      FAILED: 2,
      SKIPPED: 1,
    });
    assert.equal(stats.rates.successRate, 16.67);
    assert.equal(stats.rates.failureRate, 33.33);
    assert.equal(stats.rates.denominator, 'TOTAL_ANALYSES');
    assert.equal(stats.rates.coverageRate, Number(((5 / eligible) * 100).toFixed(2)));
    assert.equal(stats.activity.today, 2);
    assert.equal(stats.activity.last7Days, 3);
    assert.equal(stats.activity.last30Days, 4);

    const promptStats = await service.getStats({ model, promptVersion });
    assert.equal(promptStats.analyses.total, 5);
    assert.equal(promptStats.analyses.failed, 1);
    assert.equal(promptStats.articles.analyzed, 5);
    assert.equal(promptStats.articles.withSuccess, 1);

    const emptyModel = await service.getStats({ model: `empty-${randomUUID()}` });
    assert.equal(emptyModel.analyses.total, 0);
    assert.equal(emptyModel.articles.analyzed, 0);
    assert.equal(emptyModel.rates.successRate, 0);
    assert.equal(emptyModel.rates.failureRate, 0);
    assert.equal(emptyModel.rates.coverageRate, 0);
    assert.equal(emptyModel.articles.notAnalyzed, eligible);
  });
});

test('statistiques : filtres de dates inclusifs', async () => {
  await withTransaction(async ({ client, service }) => {
    const model = `date-${randomUUID()}`;
    const article = await createNewsArticle(client);
    await createAnalysis(client, article, {
      model,
      createdAt: offsetDate(60_000),
      updatedAt: offsetDate(60_000),
    });
    await createAnalysis(client, article, {
      model,
      promptVersion: 'date-v2',
      createdAt: offsetDate(10 * 86_400_000),
      updatedAt: offsetDate(10 * 86_400_000),
    });
    await createAnalysis(client, article, {
      model,
      promptVersion: 'date-v3',
      createdAt: offsetDate(40 * 86_400_000),
      updatedAt: offsetDate(40 * 86_400_000),
    });

    const from = offsetDate(7 * 86_400_000);
    const to = new Date(Date.now() + 60_000).toISOString();
    const recent = await service.getStats({ model, from, to });
    assert.equal(recent.analyses.total, 1);

    const before = await service.getStats({ model, to: from });
    assert.equal(before.analyses.total, 2);

    await assert.rejects(
      () => service.getStats({ model, from: to, to: from }),
      (error) => error.getStatus?.() === 400,
    );
  });
});

test('statut global : files, reprises, épuisements, dates et worker indisponible', async () => {
  await withTransaction(async ({ client, service }) => {
    const model = `status-${randomUUID()}`;
    const article = await createNewsArticle(client);
    const oldestPending = await createAnalysis(client, article, {
      model,
      status: 'PENDING',
      createdAt: offsetDate(10 * 60_000),
      updatedAt: offsetDate(10 * 60_000),
    });
    await createAnalysis(client, article, {
      model,
      promptVersion: 'status-future',
      status: 'PENDING',
      nextAttemptAt: offsetDate(-60 * 60_000),
      createdAt: offsetDate(5 * 60_000),
      updatedAt: offsetDate(5 * 60_000),
    });
    await createAnalysis(client, article, {
      model,
      promptVersion: 'status-running',
      status: 'RUNNING',
      leaseToken: randomUUID(),
      nextAttemptAt: offsetDate(-300_000),
    });
    await createAnalysis(client, article, {
      model,
      promptVersion: 'status-retry',
      status: 'FAILED',
      errorCode: 'TIMEOUT',
      attemptCount: 1,
      nextAttemptAt: offsetDate(60_000),
      updatedAt: offsetDate(3 * 60_000),
    });
    await createAnalysis(client, article, {
      model,
      promptVersion: 'status-retry-future',
      status: 'FAILED',
      errorCode: 'TIMEOUT',
      attemptCount: 1,
      nextAttemptAt: offsetDate(-60 * 60_000),
      updatedAt: offsetDate(4 * 60_000),
    });
    await createAnalysis(client, article, {
      model,
      promptVersion: 'status-permanent',
      status: 'FAILED',
      errorCode: 'AUTH_ERROR',
      attemptCount: 1,
      nextAttemptAt: offsetDate(60_000),
      updatedAt: offsetDate(5 * 60_000),
    });
    const exhausted = await createAnalysis(client, article, {
      model,
      promptVersion: 'status-exhausted',
      status: 'FAILED',
      errorCode: 'TIMEOUT',
      attemptCount: 3,
      nextAttemptAt: null,
      updatedAt: offsetDate(60_000),
    });
    const success = await createAnalysis(client, article, {
      model,
      promptVersion: 'status-success',
      status: 'SUCCESS',
      sentiment: 'POSITIVE',
      goldImpact: 'BULLISH',
      impactLevel: 'HIGH',
      confidence: 75,
      analyzedAt: offsetDate(2 * 60_000),
      updatedAt: offsetDate(2 * 60_000),
    });
    await createAnalysis(client, article, {
      model,
      promptVersion: 'status-skipped',
      status: 'SKIPPED',
    });

    const status = await service.getPipelineStatus();
    assert.equal(status.worker.state, 'UNAVAILABLE');
    assert.equal(status.worker.enabled, null);
    assert.match(status.worker.reason, /worker/i);
    assert.equal(status.database.counts.total, 9);
    assert.equal(status.database.counts.pending, 2);
    assert.equal(status.database.counts.running, 1);
    assert.equal(status.database.counts.success, 1);
    assert.equal(status.database.counts.failed, 4);
    assert.equal(status.database.counts.skipped, 1);
    assert.equal(status.database.pendingQueueSize, 1);
    assert.equal(status.database.retryEligibleFailures, 1);
    assert.equal(status.database.exhaustedFailures, 1);
    assert.equal(
      status.database.oldestPendingAt,
      new Date(oldestPending.created_at).toISOString(),
    );
    assert.equal(status.database.latestSuccessAt, new Date(success.analyzed_at).toISOString());
    assert.equal(status.database.latestFailedAt, new Date(exhausted.updated_at).toISOString());
  });
});

test('dernières analyses : jointure article, filtres, pagination et champs sûrs', async () => {
  await withTransaction(async ({ client, service }) => {
    const model = `latest-${randomUUID()}`;
    const articleA = await createNewsArticle(client, {
      title: 'Fed cuts rates',
      sourceName: 'Source A',
      publishedAt: '2026-12-01T10:00:00.000Z',
    });
    const articleB = await createNewsArticle(client, {
      title: 'Gold rises',
      sourceName: 'Source B',
      publishedAt: '2026-12-02T10:00:00.000Z',
    });
    const articleC = await createNewsArticle(client, {
      title: 'Dollar falls',
      sourceName: 'Source C',
      publishedAt: '2026-12-03T10:00:00.000Z',
    });

    const oldest = await createAnalysis(client, articleA, {
      status: 'SUCCESS',
      model,
      sentiment: 'POSITIVE',
      goldImpact: 'BULLISH',
      impactLevel: 'HIGH',
      confidence: 80,
      economicExplanation: 'Baisse des taux.',
      leaseToken: randomUUID(),
      analyzedAt: '2026-12-01T12:00:00.000Z',
      createdAt: '2026-12-01T12:00:00.000Z',
      updatedAt: '2026-12-01T12:00:00.000Z',
    });
    const middle = await createAnalysis(client, articleB, {
      status: 'FAILED',
      model,
      sentiment: 'NEGATIVE',
      goldImpact: 'BEARISH',
      impactLevel: 'LOW',
      errorCode: 'TIMEOUT',
      errorMessage: 'Détail interne.',
      createdAt: '2026-12-02T12:00:00.000Z',
      updatedAt: '2026-12-02T12:00:00.000Z',
    });
    const newest = await createAnalysis(client, articleC, {
      status: 'SUCCESS',
      model,
      sentiment: 'NEUTRAL',
      goldImpact: 'NEUTRAL',
      impactLevel: 'MEDIUM',
      confidence: 55,
      confidenceExplanation: 'Signal modéré.',
      analyzedAt: '2026-12-03T12:00:00.000Z',
      createdAt: '2026-12-03T12:00:00.000Z',
      updatedAt: '2026-12-03T12:00:00.000Z',
    });

    const firstPage = await service.listLatest({ model, page: 1, limit: 2 });
    assert.equal(firstPage.pagination.total, 3);
    assert.equal(firstPage.pagination.totalPages, 2);
    assert.equal(firstPage.pagination.hasNext, true);
    assert.equal(firstPage.pagination.hasPrev, false);
    assert.deepEqual(firstPage.data.map((row) => row.id), [newest.id, middle.id]);
    assert.equal(firstPage.data[0].article.title, 'Dollar falls');
    assert.equal(firstPage.data[0].article.sourceName, 'Source C');
    assert.equal(firstPage.data[0].article.publishedAt, '2026-12-03T10:00:00.000Z');
    assert.equal(firstPage.data[0].summary, 'Signal modéré.');
    assert.equal(firstPage.data[1].summary, null);
    assert.equal(JSON.stringify(firstPage).includes('leaseToken'), false);
    assert.equal(JSON.stringify(firstPage).includes('lease_token'), false);
    assert.equal(JSON.stringify(firstPage).includes('errorMessage'), false);
    assert.equal(JSON.stringify(firstPage).includes('Détail interne'), false);
    assert.equal(JSON.stringify(firstPage).includes('nextAttemptAt'), false);
    assert.equal(JSON.stringify(firstPage).includes('usage'), false);

    const secondPage = await service.listLatest({ model, page: 2, limit: 2 });
    assert.deepEqual(secondPage.data.map((row) => row.id), [oldest.id]);
    assert.equal(secondPage.pagination.hasNext, false);
    assert.equal(secondPage.pagination.hasPrev, true);

    const successes = await service.listLatest({ model, status: 'SUCCESS', page: 1, limit: 10 });
    assert.deepEqual(successes.data.map((row) => row.id), [newest.id, oldest.id]);
    const negative = await service.listLatest({ model, sentiment: 'NEGATIVE', page: 1, limit: 10 });
    assert.deepEqual(negative.data.map((row) => row.id), [middle.id]);
    const bearish = await service.listLatest({ model, goldImpact: 'BEARISH', page: 1, limit: 10 });
    assert.deepEqual(bearish.data.map((row) => row.id), [middle.id]);
    const high = await service.listLatest({ model, impactLevel: 'HIGH', page: 1, limit: 10 });
    assert.deepEqual(high.data.map((row) => row.id), [oldest.id]);
    const dateRange = await service.listLatest({
      model,
      from: '2026-12-02T00:00:00.000Z',
      to: '2026-12-02T23:59:59.999Z',
      page: 1,
      limit: 10,
    });
    assert.deepEqual(dateRange.data.map((row) => row.id), [middle.id]);
    const promptVersion = await service.listLatest({
      model,
      promptVersion: 'missing-version',
      page: 1,
      limit: 10,
    });
    assert.equal(promptVersion.data.length, 0);
    assert.equal(promptVersion.pagination.total, 0);
    assert.equal(promptVersion.pagination.totalPages, 1);
    const empty = await service.listLatest({
      model: `empty-${randomUUID()}`,
      page: 1,
      limit: 10,
    });
    assert.equal(empty.data.length, 0);
    assert.equal(empty.pagination.total, 0);
  });
});

test('statut article : NOT_ANALYZED, statuts simples et versions multiples', async () => {
  await withTransaction(async ({ client, service }) => {
    const model = `article-status-${randomUUID()}`;
    const pendingArticle = await createNewsArticle(client);
    const runningArticle = await createNewsArticle(client);
    const successArticle = await createNewsArticle(client);
    const failedArticle = await createNewsArticle(client);
    const skippedArticle = await createNewsArticle(client);
    const versionsArticle = await createNewsArticle(client);
    const withoutAnalysis = await createNewsArticle(client);

    const notAnalyzed = await service.getArticleStatus(withoutAnalysis);
    assert.equal(notAnalyzed.status, 'NOT_ANALYZED');
    assert.equal(notAnalyzed.hasAnalysis, false);
    assert.equal(notAnalyzed.latestAnalysis, null);

    await createAnalysis(client, pendingArticle, { model, status: 'PENDING' });
    assert.equal((await service.getArticleStatus(pendingArticle)).status, 'PENDING');

    await createAnalysis(client, runningArticle, {
      model,
      status: 'RUNNING',
      leaseToken: randomUUID(),
      nextAttemptAt: offsetDate(-300_000),
    });
    assert.equal((await service.getArticleStatus(runningArticle)).status, 'RUNNING');

    const success = await createAnalysis(client, successArticle, {
      model,
      status: 'SUCCESS',
      sentiment: 'POSITIVE',
      goldImpact: 'BULLISH',
      impactLevel: 'HIGH',
      confidence: 70,
      analyzedAt: offsetDate(60_000),
      leaseToken: randomUUID(),
    });
    const successStatus = await service.getArticleStatus(successArticle);
    assert.equal(successStatus.status, 'SUCCESS');
    assert.equal(successStatus.hasSuccessfulAnalysis, true);
    assert.equal(successStatus.latestAnalysis.id, success.id);
    assert.equal(successStatus.latestAnalysis.leaseToken, undefined);

    await createAnalysis(client, failedArticle, {
      model,
      status: 'FAILED',
      errorCode: 'TIMEOUT',
    });
    assert.equal((await service.getArticleStatus(failedArticle)).status, 'FAILED');

    await createAnalysis(client, skippedArticle, { model, status: 'SKIPPED' });
    assert.equal((await service.getArticleStatus(skippedArticle)).status, 'SKIPPED');

    const olderSuccess = await createAnalysis(client, versionsArticle, {
      model,
      status: 'SUCCESS',
      sentiment: 'POSITIVE',
      goldImpact: 'BULLISH',
      impactLevel: 'HIGH',
      confidence: 70,
      promptVersion: 'versions-v1',
      analyzedAt: '2026-12-01T12:00:00.000Z',
      createdAt: '2026-12-01T12:00:00.000Z',
      updatedAt: '2026-12-01T12:00:00.000Z',
    });
    const newerFailed = await createAnalysis(client, versionsArticle, {
      model,
      status: 'FAILED',
      errorCode: 'TIMEOUT',
      promptVersion: 'versions-v2',
      createdAt: '2026-12-02T12:00:00.000Z',
      updatedAt: '2026-12-02T12:00:00.000Z',
    });
    const versions = await service.getArticleStatus(versionsArticle);
    assert.equal(versions.status, 'SUCCESS');
    assert.equal(versions.hasSuccessfulAnalysis, true);
    assert.equal(versions.counts.total, 2);
    assert.equal(versions.counts.success, 1);
    assert.equal(versions.counts.failed, 1);
    assert.equal(versions.latestAnalysis.id, newerFailed.id);
    assert.equal(versions.latestAnalysis.id === olderSuccess.id, false);
    assert.equal(versions.latestAnalysis.leaseToken, undefined);

    const latest = await service.getLatest(successArticle);
    assert.equal(latest.id, success.id);
    assert.equal(latest.leaseToken, undefined);
    assert.equal(latest.usage, undefined);
    assert.equal(latest.nextAttemptAt, undefined);
    assert.equal(latest.errorCode, undefined);

    const history = await service.getHistory(versionsArticle);
    assert.equal(history.total, 2);
    assert.equal(history.data.every((row) => row.leaseToken === undefined), true);
    assert.equal(history.data.every((row) => row.nextAttemptAt === undefined), true);
    assert.deepEqual(
      history.data.map((row) => row.id),
      [newerFailed.id, olderSuccess.id],
    );

    await assert.rejects(
      () => service.getArticleStatus(randomUUID()),
      (error) => error.getStatus?.() === 404,
    );
    await assert.rejects(
      () => service.getLatest(withoutAnalysis),
      (error) => error.getStatus?.() === 404,
    );
  });
});
