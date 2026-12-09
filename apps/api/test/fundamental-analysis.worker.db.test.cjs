const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

const { requireTestDatabaseUrl } = require('./db-test-config.cjs');
const { MigrationService } = require('../dist/database/migration.service.js');
const {
  FundamentalAnalysisRepository,
} = require('../dist/modules/fundamental-analysis/fundamental-analysis.repository.js');
const {
  FundamentalAnalysisService,
  FUNDAMENTAL_PROMPT_VERSION,
} = require('../dist/modules/fundamental-analysis/fundamental-analysis.service.js');
const {
  FundamentalAnalysisWorker,
} = require('../dist/modules/fundamental-analysis/fundamental-analysis.worker.js');

const DATABASE_URL = requireTestDatabaseUrl();
const RUN_PREFIX = `worker-${randomUUID()}-`;
const pool = new Pool({ connectionString: DATABASE_URL });
const repo = new FundamentalAnalysisRepository(pool);

before(async () => {
  await new MigrationService(pool).run();
});

afterEach(async () => {
  await pool.query(`DELETE FROM news_articles WHERE external_id LIKE $1`, [`${RUN_PREFIX}%`]);
});

after(async () => {
  await pool.query(`DELETE FROM news_articles WHERE external_id LIKE $1`, [`${RUN_PREFIX}%`]);
  await pool.end();
});

async function createNewsArticle(overrides = {}) {
  const result = await pool.query(
    `INSERT INTO news_articles (provider, external_id, title, published_at)
     VALUES ($1, $2, $3, $4::timestamptz)
     RETURNING id`,
    [
      overrides.provider ?? 'marketaux',
      overrides.externalId ?? `${RUN_PREFIX}${randomUUID()}`,
      overrides.title ?? 'Gold market news',
      overrides.publishedAt ?? '2099-01-01T00:00:00.000Z',
    ],
  );
  await pool.query(`UPDATE news_articles SET created_at = $2::timestamptz WHERE id = $1`, [
    result.rows[0].id,
    overrides.createdAt ?? '2100-01-01T00:00:00.000Z',
  ]);
  return result.rows[0].id;
}

function claimInput(model, promptVersion, createdAfter, overrides = {}) {
  return {
    model,
    promptVersion,
    limit: 10,
    maxAttempts: 3,
    leaseMs: 300_000,
    retryableErrorCodes: ['TIMEOUT', 'RATE_LIMITED', 'PROVIDER_ERROR', 'ABANDONED'],
    createdAfter,
    ...overrides,
  };
}

function aiResponse(articleId, model) {
  return {
    article_id: articleId,
    provider: 'gemini',
    model,
    prompt_version: FUNDAMENTAL_PROMPT_VERSION,
    latency_ms: 12,
    usage: { input_tokens: 10, output_tokens: 5 },
    analysis: {
      sentiment: 'POSITIVE',
      gold_impact: 'BULLISH',
      impact_level: 'MEDIUM',
      confidence: 70,
      confidence_explanation: 'Signal clair.',
      economic_explanation: 'Taux plus bas.',
      uncertainty: 'Données à confirmer.',
      key_factors: [],
    },
  };
}

function successInput() {
  return {
    sentiment: 'POSITIVE',
    goldImpact: 'BULLISH',
    impactLevel: 'MEDIUM',
    confidence: 70,
    confidenceExplanation: 'Signal clair.',
    economicExplanation: 'Taux plus bas.',
    uncertainty: 'Données à confirmer.',
    keyFactors: [],
    latencyMs: 12,
    usage: { input_tokens: 10, output_tokens: 5 },
  };
}

test('deux workers concurrents ne réservent pas deux fois le même article', async () => {
  const model = `worker-${randomUUID()}`;
  const promptVersion = 'fundamental-v1';
  const articleId = await createNewsArticle({ createdAt: '2201-01-01T00:00:00.000Z' });
  const createdAfter = '2200-12-31T00:00:00.000Z';

  const [first, second] = await Promise.all([
    repo.reserveArticlesForAnalysis(claimInput(model, promptVersion, createdAfter)),
    repo.reserveArticlesForAnalysis(claimInput(model, promptVersion, createdAfter)),
  ]);

  const all = [...first, ...second];
  assert.equal(all.length, 1);
  assert.equal(all[0].article.id, articleId);
  assert.equal(all[0].analysis.status, 'RUNNING');
  assert.equal(all[0].analysis.attemptCount, 0);

  const count = await pool.query(
    `SELECT COUNT(*)::int AS count
     FROM fundamental_analyses
     WHERE news_article_id = $1 AND model = $2 AND prompt_version = $3`,
    [articleId, model, promptVersion],
  );
  assert.equal(count.rows[0].count, 1);
});

test('un ancien propriétaire ne peut plus écrire après reprise du lease', async () => {
  const model = `worker-${randomUUID()}`;
  const promptVersion = 'fundamental-v1';
  const articleId = await createNewsArticle({
    createdAt: '2210-01-01T00:00:00.000Z',
  });
  const createdAfter = '2209-12-31T00:00:00.000Z';

  const [first] = await repo.reserveArticlesForAnalysis(
    claimInput(model, promptVersion, createdAfter, { leaseMs: 1_000 }),
  );
  assert.equal(first.article.id, articleId);
  assert.ok(first.analysis.leaseToken);

  await pool.query(
    `UPDATE fundamental_analyses
     SET next_attempt_at = NOW() - INTERVAL '1 second'
     WHERE id = $1`,
    [first.analysis.id],
  );
  const [second] = await repo.reserveArticlesForAnalysis(
    claimInput(model, promptVersion, createdAfter, { leaseMs: 1_000 }),
  );
  assert.equal(second.analysis.id, first.analysis.id);
  assert.ok(second.analysis.leaseToken);
  assert.notEqual(second.analysis.leaseToken, first.analysis.leaseToken);

  assert.equal(
    await repo.markSuccess(first.analysis.id, first.analysis.leaseToken, successInput()),
    null,
  );
  assert.equal(
    await repo.markFailed(first.analysis.id, first.analysis.leaseToken, {
      errorCode: 'TIMEOUT',
      errorMessage: 'Ancien propriétaire.',
      nextAttemptAt: new Date(Date.now() + 60_000).toISOString(),
    }),
    null,
  );

  const current = await repo.findById(first.analysis.id);
  assert.equal(current.status, 'RUNNING');
  assert.equal(current.leaseToken, second.analysis.leaseToken);

  const success = await repo.markSuccess(
    second.analysis.id,
    second.analysis.leaseToken,
    successInput(),
  );
  assert.equal(success.status, 'SUCCESS');
  assert.equal(success.leaseToken, null);
});

test('seul le propriétaire actuel peut renouveler le lease', async () => {
  const model = `worker-${randomUUID()}`;
  const promptVersion = 'fundamental-v1';
  const articleId = await createNewsArticle({
    createdAt: '2212-01-01T00:00:00.000Z',
  });
  const createdAfter = '2211-12-31T00:00:00.000Z';

  const [first] = await repo.reserveArticlesForAnalysis(
    claimInput(model, promptVersion, createdAfter, { leaseMs: 1_000 }),
  );
  assert.equal(first.article.id, articleId);

  await pool.query(
    `UPDATE fundamental_analyses
     SET next_attempt_at = NOW() - INTERVAL '1 second'
     WHERE id = $1`,
    [first.analysis.id],
  );
  const [second] = await repo.reserveArticlesForAnalysis(
    claimInput(model, promptVersion, createdAfter, { leaseMs: 1_000 }),
  );

  assert.equal(
    await repo.renewLease(first.analysis.id, first.analysis.leaseToken, 60_000),
    null,
  );
  const renewed = await repo.renewLease(
    second.analysis.id,
    second.analysis.leaseToken,
    60_000,
  );
  assert.equal(renewed.id, second.analysis.id);
  assert.ok(new Date(renewed.nextAttemptAt).getTime() > Date.now());
});

test('une réservation manuelle et un worker ne réservent pas le même article', async () => {
  const model = `worker-${randomUUID()}`;
  const promptVersion = 'fundamental-v1';
  const articleId = await createNewsArticle({
    createdAt: '2214-01-01T00:00:00.000Z',
  });
  const createdAfter = '2213-12-31T00:00:00.000Z';

  const [workerReserved, manualReserved] = await Promise.all([
    repo.reserveArticlesForAnalysis(claimInput(model, promptVersion, createdAfter)),
    repo.reserveArticleForAnalysis({
      articleId,
      model,
      promptVersion,
      leaseMs: 300_000,
    }),
  ]);

  const reserved =
    workerReserved.length + (manualReserved?.kind === 'RESERVED' ? 1 : 0);
  assert.equal(reserved, 1);
  if (manualReserved?.kind !== 'RESERVED') {
    assert.equal(manualReserved?.kind, 'RUNNING');
  }

  const count = await pool.query(
    `SELECT COUNT(*)::int AS count
     FROM fundamental_analyses
     WHERE news_article_id = $1 AND model = $2 AND prompt_version = $3`,
    [articleId, model, promptVersion],
  );
  assert.equal(count.rows[0].count, 1);
});

test('aucun appel AI dupliqué quand deux requêtes manuelles se chevauchent', async () => {
  const model = `worker-${randomUUID()}`;
  const promptVersion = 'fundamental-v1';
  const articleId = await createNewsArticle();
  let aiCalls = 0;
  let releaseAi;
  let signalAiStarted;
  const aiStarted = new Promise((resolve) => {
    signalAiStarted = resolve;
  });
  const aiGate = new Promise((resolve) => {
    releaseAi = resolve;
  });
  const ai = {
    configured: true,
    analyze: async () => {
      aiCalls += 1;
      signalAiStarted();
      await aiGate;
      return aiResponse(articleId, model);
    },
  };
  const createService = () =>
    new FundamentalAnalysisService(
      { findById: async () => null },
      repo,
      ai,
      {
        model,
        promptVersion,
        maxAttempts: 3,
        retryBaseDelayMs: 60_000,
        leaseMs: 300_000,
      },
    );

  const first = createService().analyzeArticle(articleId);
  await aiStarted;
  await assert.rejects(
    () => createService().analyzeArticle(articleId),
    (error) =>
      error instanceof Error &&
      error.getStatus?.() === 409 &&
      error.getResponse?.().errorCode === 'ANALYSIS_ALREADY_RUNNING',
  );
  releaseAi();
  const result = await first;

  assert.equal(aiCalls, 1);
  assert.equal(result.status, 'SUCCESS');
});

test('la reprise applique un backoff et respecte le maximum de tentatives', async () => {
  const model = `worker-${randomUUID()}`;
  const promptVersion = 'fundamental-v1';
  const retryArticleId = await createNewsArticle({ title: 'Retry stale' });
  const exhaustedArticleId = await createNewsArticle({ title: 'Exhausted stale' });

  const retry = await repo.create({
    newsArticleId: retryArticleId,
    model,
    promptVersion,
  });
  await pool.query(
    `UPDATE fundamental_analyses
     SET status = 'RUNNING',
         attempt_count = 1,
         lease_token = $2,
         next_attempt_at = NOW() - INTERVAL '1 minute'
     WHERE id = $1`,
    [retry.id, randomUUID()],
  );

  const exhausted = await repo.create({
    newsArticleId: exhaustedArticleId,
    model,
    promptVersion,
  });
  await pool.query(
    `UPDATE fundamental_analyses
     SET status = 'RUNNING',
         attempt_count = 2,
         lease_token = $2,
         next_attempt_at = NOW() - INTERVAL '1 minute'
     WHERE id = $1`,
    [exhausted.id, randomUUID()],
  );

  const recovered = await repo.recoverStaleRunning({
    model,
    promptVersion,
    limit: 10,
    maxAttempts: 3,
    staleAfterMs: 1_000,
    retryBaseDelayMs: 60_000,
  });
  const retryRow = recovered.find((analysis) => analysis.id === retry.id);
  const exhaustedRow = recovered.find((analysis) => analysis.id === exhausted.id);

  assert.ok(retryRow);
  assert.equal(retryRow.attemptCount, 2);
  assert.equal(retryRow.errorCode, 'ABANDONED');
  assert.equal(retryRow.leaseToken, null);
  assert.ok(new Date(retryRow.nextAttemptAt).getTime() > Date.now() + 50_000);

  assert.ok(exhaustedRow);
  assert.equal(exhaustedRow.attemptCount, 3);
  assert.equal(exhaustedRow.nextAttemptAt, null);
});

test('un batch plus grand que la concurrence renouvelle les leases pendant l’appel AI', async () => {
  const model = `worker-${randomUUID()}`;
  const promptVersion = 'fundamental-v1';
  for (let index = 0; index < 4; index += 1) {
    await createNewsArticle({
      title: `Wave ${index}`,
      createdAt: `2230-01-0${index + 1}T00:00:00.000Z`,
    });
  }

  let aiCalls = 0;
  const service = new FundamentalAnalysisService(
    { findById: async () => null },
    repo,
    {
      configured: true,
      analyze: async (input) => {
        aiCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 1_800));
        return aiResponse(input.article_id, model);
      },
    },
    {
      model,
      promptVersion,
      maxAttempts: 3,
      retryBaseDelayMs: 60_000,
      leaseMs: 1_000,
      leaseRenewIntervalMs: 1_000,
    },
  );
  const worker = new FundamentalAnalysisWorker(
    repo,
    service,
    { run: async () => undefined },
    {
      model,
      promptVersion,
      maxAttempts: 3,
      batchSize: 4,
      concurrency: 2,
      backfillEnabled: false,
      leaseMs: 1_000,
      startupDelayMs: 0,
      startedAt: new Date('2225-01-01T00:00:00.000Z'),
    },
  );

  const running = worker.runBatch('SCHEDULED');
  await new Promise((resolve) => setTimeout(resolve, 1_300));

  const recovered = await repo.recoverStaleRunning({
    model,
    promptVersion,
    limit: 10,
    maxAttempts: 3,
    staleAfterMs: 1_000,
    retryBaseDelayMs: 60_000,
  });
  assert.deepEqual(recovered, []);

  const batch = await running;
  assert.equal(batch.claimed, 4);
  assert.equal(batch.success, 4);
  assert.equal(batch.failed, 0);
  assert.equal(aiCalls, 4);
});

test('aucune transaction ni verrou ne reste ouvert pendant l’appel AI manuel', async () => {
  const model = `worker-${randomUUID()}`;
  const promptVersion = 'fundamental-v1';
  const articleId = await createNewsArticle();
  let lockedDuringAi = false;
  const service = new FundamentalAnalysisService(
    { findById: async () => null },
    repo,
    {
      configured: true,
      analyze: async () => {
        const lock = await pool.query(
          'SELECT id FROM news_articles WHERE id = $1 FOR UPDATE NOWAIT',
          [articleId],
        );
        lockedDuringAi = lock.rowCount === 1;
        const analysis = await pool.query(
          `SELECT id FROM fundamental_analyses
           WHERE news_article_id = $1 AND model = $2 AND prompt_version = $3
           FOR UPDATE NOWAIT`,
          [articleId, model, promptVersion],
        );
        lockedDuringAi = lockedDuringAi && analysis.rowCount === 1;
        return aiResponse(articleId, model);
      },
    },
    {
      model,
      promptVersion,
      maxAttempts: 3,
      retryBaseDelayMs: 60_000,
      leaseMs: 300_000,
    },
  );

  const result = await service.analyzeArticle(articleId);

  assert.equal(lockedDuringAi, true);
  assert.equal(result.status, 'SUCCESS');
  assert.equal(result.sentiment, 'POSITIVE');
});

test('récupère les RUNNING abandonnés et laisse les RUNNING actifs', async () => {
  const model = `worker-${randomUUID()}`;
  const promptVersion = 'fundamental-v1';
  const staleArticleId = await createNewsArticle({ title: 'Stale' });
  const activeArticleId = await createNewsArticle({ title: 'Active' });

  const stale = await repo.create({
    newsArticleId: staleArticleId,
    model,
    promptVersion,
  });
  await pool.query(
    `UPDATE fundamental_analyses
     SET status = 'RUNNING',
         attempt_count = 1,
         next_attempt_at = NOW() - INTERVAL '1 minute',
         updated_at = NOW() - INTERVAL '10 minutes'
     WHERE id = $1`,
    [stale.id],
  );

  const active = await repo.create({
    newsArticleId: activeArticleId,
    model,
    promptVersion,
  });
  await pool.query(
    `UPDATE fundamental_analyses
     SET status = 'RUNNING',
         attempt_count = 0,
         next_attempt_at = NOW() + INTERVAL '10 minutes',
         updated_at = NOW()
     WHERE id = $1`,
    [active.id],
  );

  const recovered = await repo.recoverStaleRunning({
    model,
    promptVersion,
    limit: 10,
    maxAttempts: 3,
    staleAfterMs: 300_000,
  });

  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].id, stale.id);
  assert.equal(recovered[0].status, 'FAILED');
  assert.equal(recovered[0].errorCode, 'ABANDONED');
  assert.equal(recovered[0].attemptCount, 2);
  assert.ok(recovered[0].nextAttemptAt);

  const activeRow = await repo.findById(active.id);
  assert.equal(activeRow.status, 'RUNNING');
  assert.equal(activeRow.errorCode, null);
});

test('respecte next_attempt_at, les erreurs permanentes et la limite de tentatives', async () => {
  const model = `worker-${randomUUID()}`;
  const promptVersion = 'fundamental-v1';

  const retryArticleId = await createNewsArticle({
    title: 'Retry',
    createdAt: '2204-01-01T00:00:00.000Z',
  });
  const retryAfter = '2203-12-31T00:00:00.000Z';
  const [retryClaim] = await repo.reserveArticlesForAnalysis(
    claimInput(model, promptVersion, retryAfter),
  );
  assert.equal(retryClaim.article.id, retryArticleId);
  const future = new Date(Date.now() + 60 * 60_000);
  await repo.markFailed(retryClaim.analysis.id, retryClaim.analysis.leaseToken, {
    errorCode: 'TIMEOUT',
    errorMessage: 'Délai dépassé.',
    nextAttemptAt: future,
  });

  assert.deepEqual(
    await repo.reserveArticlesForAnalysis(claimInput(model, promptVersion, retryAfter)),
    [],
  );

  await pool.query(
    `UPDATE fundamental_analyses SET next_attempt_at = NOW() - INTERVAL '1 second' WHERE id = $1`,
    [retryClaim.analysis.id],
  );
  const [retried] = await repo.reserveArticlesForAnalysis(
    claimInput(model, promptVersion, retryAfter),
  );
  assert.equal(retried.analysis.id, retryClaim.analysis.id);
  assert.equal(retried.analysis.attemptCount, 1);

  const permanentArticleId = await createNewsArticle({
    title: 'Permanent',
    createdAt: '2204-02-01T00:00:00.000Z',
  });
  const permanentAfter = '2204-01-15T00:00:00.000Z';
  const [permanentClaim] = await repo.reserveArticlesForAnalysis(
    claimInput(model, 'fundamental-v2', permanentAfter),
  );
  assert.equal(permanentClaim.article.id, permanentArticleId);
  await repo.markFailed(permanentClaim.analysis.id, permanentClaim.analysis.leaseToken, {
    errorCode: 'AUTH_ERROR',
    errorMessage: 'Authentification refusée.',
    nextAttemptAt: null,
  });
  assert.deepEqual(
    await repo.reserveArticlesForAnalysis(claimInput(model, 'fundamental-v2', permanentAfter)),
    [],
  );

  const exhaustedArticleId = await createNewsArticle({
    title: 'Exhausted',
    createdAt: '2204-03-01T00:00:00.000Z',
  });
  const exhaustedAfter = '2204-02-15T00:00:00.000Z';
  const [exhaustedClaim] = await repo.reserveArticlesForAnalysis(
    claimInput(model, 'fundamental-v3', exhaustedAfter, { maxAttempts: 1 }),
  );
  assert.equal(exhaustedClaim.article.id, exhaustedArticleId);
  await repo.markFailed(exhaustedClaim.analysis.id, exhaustedClaim.analysis.leaseToken, {
    errorCode: 'TIMEOUT',
    errorMessage: 'Délai dépassé.',
    nextAttemptAt: new Date(Date.now() + 60 * 60_000).toISOString(),
  });
  assert.deepEqual(
    await repo.reserveArticlesForAnalysis(
      claimInput(model, 'fundamental-v3', exhaustedAfter, { maxAttempts: 1 }),
    ),
    [],
  );
});

test('le backfill respecte createdAfter et ne réanalyse pas les SUCCESS', async () => {
  const model = `worker-${randomUUID()}`;
  const promptVersion = 'fundamental-v1';
  const oldArticleId = await createNewsArticle({
    title: 'Old',
    createdAt: '2300-01-01T00:00:00.000Z',
  });
  const recentArticleId = await createNewsArticle({
    title: 'Recent',
    createdAt: '2300-01-02T00:00:00.000Z',
  });
  const successArticleId = await createNewsArticle({
    title: 'Already done',
    createdAt: '2300-01-03T00:00:00.000Z',
  });
  const success = await repo.create({
    newsArticleId: successArticleId,
    model,
    promptVersion,
    status: 'PENDING',
  });
  const successToken = randomUUID();
  await pool.query(
    `UPDATE fundamental_analyses
     SET status = 'RUNNING', lease_token = $2
     WHERE id = $1`,
    [success.id, successToken],
  );
  await repo.markSuccess(success.id, successToken, {
    sentiment: 'NEUTRAL',
    goldImpact: 'NEUTRAL',
    impactLevel: 'LOW',
    confidence: 50,
    confidenceExplanation: 'Aucun impact clair.',
    economicExplanation: 'Signal faible.',
    uncertainty: 'Faible.',
    keyFactors: [],
  });

  const restricted = await repo.reserveArticlesForAnalysis(
    claimInput(model, promptVersion, '2300-01-01T12:00:00.000Z'),
  );
  assert.deepEqual(restricted.map((item) => item.article.id), [recentArticleId]);
  await repo.updateStatus(restricted[0].analysis.id, { status: 'PENDING' });

  const all = await repo.reserveArticlesForAnalysis(
    claimInput(model, promptVersion, '2299-12-31T00:00:00.000Z', { limit: 10 }),
  );
  assert.deepEqual(
    all.map((item) => item.article.id).sort(),
    [oldArticleId, recentArticleId].sort(),
  );
});

test('une analyse FAILED due peut être réclamée puis réussir sans NEUTRAL forcé', async () => {
  const model = `worker-${randomUUID()}`;
  const promptVersion = 'fundamental-v1';
  const articleId = await createNewsArticle({
    createdAt: '2400-01-01T00:00:00.000Z',
  });
  const createdAfter = '2399-12-31T00:00:00.000Z';
  const service = new FundamentalAnalysisService(
    { findById: async () => null },
    repo,
    {
      configured: true,
      analyze: async () => aiResponse(articleId, model),
    },
    {
      model,
      promptVersion,
      maxAttempts: 3,
      retryBaseDelayMs: 60_000,
      leaseMs: 300_000,
    },
  );

  const [claim] = await repo.reserveArticlesForAnalysis(
    claimInput(model, promptVersion, createdAfter),
  );
  await repo.markFailed(claim.analysis.id, claim.analysis.leaseToken, {
    errorCode: 'RATE_LIMITED',
    errorMessage: 'Quota dépassé.',
    nextAttemptAt: new Date(Date.now() - 1_000).toISOString(),
  });
  const [retry] = await repo.reserveArticlesForAnalysis(
    claimInput(model, promptVersion, createdAfter),
  );

  const result = await service.processReservedAnalysis(retry.analysis, retry.article);

  assert.equal(result.status, 'SUCCESS');
  assert.equal(result.sentiment, 'POSITIVE');
  assert.equal(result.attemptCount, 2);
});

test('un PENDING existant reste eligible apres redemarrage meme si createdAfter est posterieur a la creation article', async () => {
  const model = `worker-${randomUUID()}`;
  const promptVersion = 'fundamental-v1';
  const articleId = await createNewsArticle({
    title: 'Pending before restart',
    createdAt: '2401-01-01T00:00:00.000Z',
  });
  await repo.createPendingForArticle({ newsArticleId: articleId, model, promptVersion });

  const [reserved] = await repo.reserveArticlesForAnalysis(
    claimInput(model, promptVersion, '2401-01-02T00:00:00.000Z'),
  );

  assert.ok(reserved);
  assert.equal(reserved.article.id, articleId);
  assert.equal(reserved.analysis.status, 'RUNNING');
});

test('un FAILED retryable existant reste eligible apres redemarrage sans backfill', async () => {
  const model = `worker-${randomUUID()}`;
  const promptVersion = 'fundamental-v1';
  const articleId = await createNewsArticle({
    title: 'Failed before restart',
    createdAt: '2402-01-01T00:00:00.000Z',
  });
  const pending = await repo.createPendingForArticle({ newsArticleId: articleId, model, promptVersion });
  const token = randomUUID();
  await pool.query(`UPDATE fundamental_analyses SET status='RUNNING', lease_token=$2, attempt_count=1 WHERE id=$1`, [pending.id, token]);
  await repo.markFailed(pending.id, token, { errorCode: 'TIMEOUT', errorMessage: 'timeout', nextAttemptAt: new Date(Date.now() - 1000).toISOString() });

  const [reserved] = await repo.reserveArticlesForAnalysis(
    claimInput(model, promptVersion, '2402-01-02T00:00:00.000Z'),
  );

  assert.ok(reserved);
  assert.equal(reserved.article.id, articleId);
  assert.equal(reserved.analysis.attemptCount, 1);
});

test('un article ancien sans ligne analyse reste exclu quand createdAfter est actif', async () => {
  const model = `worker-${randomUUID()}`;
  const promptVersion = 'fundamental-v1';
  await createNewsArticle({ title: 'Old no row', createdAt: '2403-01-01T00:00:00.000Z' });

  const reserved = await repo.reserveArticlesForAnalysis(
    claimInput(model, promptVersion, '2403-01-02T00:00:00.000Z'),
  );

  assert.deepEqual(reserved, []);
});
