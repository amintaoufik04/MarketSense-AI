const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

const { requireTestDatabaseUrl } = require('./db-test-config.cjs');
const { MigrationService } = require('../dist/database/migration.service.js');
const {
  FundamentalAnalysisRepository,
} = require('../dist/modules/fundamental-analysis/fundamental-analysis.repository.js');

const DATABASE_URL = requireTestDatabaseUrl();
const pool = new Pool({ connectionString: DATABASE_URL });

const MODEL = 'gemini-3.5-flash-lite';
const PROMPT_VERSION = 'fundamental-v1';

before(async () => {
  await new MigrationService(pool).run();
});

after(async () => {
  await pool.end();
});

async function createNewsArticle(client, overrides = {}) {
  const externalId = overrides.externalId ?? `fa-${randomUUID()}`;
  const result = await client.query(
    `INSERT INTO news_articles (provider, external_id, title, published_at)
     VALUES ($1, $2, $3, $4::timestamptz)
     RETURNING id`,
    [
      overrides.provider ?? 'marketaux',
      externalId,
      overrides.title ?? 'Gold market news',
      overrides.publishedAt ?? '2099-01-01T00:00:00.000Z',
    ],
  );
  return result.rows[0].id;
}

async function withTransaction(fn) {
  const client = await pool.connect();
  const repository = new FundamentalAnalysisRepository({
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

async function makeRunning(client, analysisId) {
  const leaseToken = randomUUID();
  await client.query(
    `UPDATE fundamental_analyses
     SET status = 'RUNNING', lease_token = $2, next_attempt_at = NOW() + INTERVAL '5 minutes'
     WHERE id = $1`,
    [analysisId, leaseToken],
  );
  return leaseToken;
}

function successInput(overrides = {}) {
  return {
    sentiment: 'POSITIVE',
    goldImpact: 'BULLISH',
    impactLevel: 'MEDIUM',
    confidence: 65,
    confidenceExplanation: 'Signal explicite.',
    economicExplanation: 'Baisse des taux attendue, dollar plus faible.',
    uncertainty: 'Révision possible des données.',
    keyFactors: ['Fed dovish', 'Dollar faible'],
    latencyMs: 1200,
    usage: { input_tokens: 120, output_tokens: 60 },
    ...overrides,
  };
}

test('crée une analyse PENDING liée à un article', async () => {
  await withTransaction(async ({ repo, client }) => {
    const articleId = await createNewsArticle(client);

    const analysis = await repo.create({
      newsArticleId: articleId,
      model: MODEL,
      promptVersion: PROMPT_VERSION,
    });

    assert.ok(analysis.id);
    assert.equal(analysis.newsArticleId, articleId);
    assert.equal(analysis.status, 'PENDING');
    assert.equal(analysis.provider, 'gemini');
    assert.equal(analysis.model, MODEL);
    assert.equal(analysis.promptVersion, PROMPT_VERSION);
    assert.equal(analysis.sentiment, null);
    assert.equal(analysis.goldImpact, null);
    assert.equal(analysis.impactLevel, null);
    assert.equal(analysis.confidence, null);
    assert.equal(analysis.errorCode, null);
    assert.equal(analysis.attemptCount, 0);
    assert.equal(analysis.analyzedAt, null);
    assert.deepEqual(analysis.keyFactors, []);
    assert.deepEqual(analysis.usage, {});
    assert.ok(analysis.createdAt);
    assert.ok(analysis.updatedAt);
  });
});

test('refuse une seconde analyse identique mais autorise une autre version', async () => {
  await withTransaction(async ({ repo, client }) => {
    const articleId = await createNewsArticle(client);
    const input = { newsArticleId: articleId, model: MODEL, promptVersion: PROMPT_VERSION };

    await repo.create(input);

    await client.query('SAVEPOINT unique_analysis');
    await assert.rejects(
      () => repo.create(input),
      (error) =>
        error.code === '23505' && error.constraint === 'uq_fundamental_analyses_news_version',
    );
    await client.query('ROLLBACK TO SAVEPOINT unique_analysis');

    const otherVersion = await repo.create({ ...input, promptVersion: 'fundamental-v2' });
    assert.equal(otherVersion.promptVersion, 'fundamental-v2');

    const otherModel = await repo.create({ ...input, model: 'gemini-other' });
    assert.equal(otherModel.model, 'gemini-other');

    const history = await repo.listByArticleId(articleId);
    assert.equal(history.length, 3);
  });
});

test("retourne l'historique et la dernière analyse d'un article", async () => {
  await withTransaction(async ({ repo, client }) => {
    const articleId = await createNewsArticle(client);
    const first = await repo.create({
      newsArticleId: articleId,
      model: MODEL,
      promptVersion: PROMPT_VERSION,
    });
    const second = await repo.create({
      newsArticleId: articleId,
      model: MODEL,
      promptVersion: 'fundamental-v2',
    });
    const third = await repo.create({
      newsArticleId: articleId,
      model: 'gemini-other',
      promptVersion: PROMPT_VERSION,
    });

    const history = await repo.listByArticleId(articleId);
    assert.deepEqual(history.map((analysis) => analysis.id), [third.id, second.id, first.id]);

    const latest = await repo.findLatestByArticleId(articleId);
    assert.equal(latest.id, third.id);

    const limited = await repo.listByArticleId(articleId, { limit: 2 });
    assert.deepEqual(limited.map((analysis) => analysis.id), [third.id, second.id]);

    const otherArticleId = await createNewsArticle(client);
    assert.deepEqual(await repo.listByArticleId(otherArticleId), []);
    assert.equal(await repo.findLatestByArticleId(otherArticleId), null);
  });
});

test('retrouve une analyse par article, modèle et version, et isole les SUCCESS', async () => {
  await withTransaction(async ({ repo, client }) => {
    const articleId = await createNewsArticle(client);
    const created = await repo.create({
      newsArticleId: articleId,
      model: MODEL,
      promptVersion: PROMPT_VERSION,
    });

    const found = await repo.findByArticleModelPrompt(articleId, MODEL, PROMPT_VERSION);
    assert.equal(found.id, created.id);
    assert.equal(
      await repo.findByArticleModelPrompt(articleId, MODEL, 'fundamental-v2'),
      null,
    );
    assert.equal(
      await repo.findByArticleModelPrompt(articleId, 'gemini-other', PROMPT_VERSION),
      null,
    );
    assert.equal(
      await repo.findSuccessByArticleModelPrompt(articleId, MODEL, PROMPT_VERSION),
      null,
    );

    const leaseToken = await makeRunning(client, created.id);
    await repo.markSuccess(created.id, leaseToken, successInput());
    const success = await repo.findSuccessByArticleModelPrompt(
      articleId,
      MODEL,
      PROMPT_VERSION,
    );
    assert.equal(success.id, created.id);
    assert.equal(success.status, 'SUCCESS');
    assert.equal(success.confidence, 65);
  });
});

test('met à jour le statut sans inventer de résultat', async () => {
  await withTransaction(async ({ repo, client }) => {
    const articleId = await createNewsArticle(client);
    const analysis = await repo.create({
      newsArticleId: articleId,
      model: MODEL,
      promptVersion: PROMPT_VERSION,
    });

    const running = await repo.updateStatus(analysis.id, { status: 'RUNNING' });
    assert.equal(running.status, 'RUNNING');
    assert.equal(running.sentiment, null);
    assert.equal(running.goldImpact, null);
    assert.equal(running.confidence, null);

    const retryAt = new Date(Date.now() + 60_000).toISOString();
    const skipped = await repo.updateStatus(analysis.id, {
      status: 'SKIPPED',
      nextAttemptAt: retryAt,
    });
    assert.equal(skipped.status, 'SKIPPED');
    assert.ok(skipped.nextAttemptAt);

    const missing = await repo.updateStatus(randomUUID(), { status: 'RUNNING' });
    assert.equal(missing, null);
  });
});

test('enregistre un résultat SUCCESS complet et traçable', async () => {
  await withTransaction(async ({ repo, client }) => {
    const articleId = await createNewsArticle(client);
    const analysis = await repo.create({
      newsArticleId: articleId,
      model: MODEL,
      promptVersion: PROMPT_VERSION,
    });

    const analyzedAt = '2026-12-08T12:00:00.000Z';
    const leaseToken = await makeRunning(client, analysis.id);
    const success = await repo.markSuccess(
      analysis.id,
      leaseToken,
      successInput({
        sentiment: 'NEGATIVE',
        goldImpact: 'BEARISH',
        impactLevel: 'HIGH',
        confidence: 82,
        analyzedAt,
      }),
    );

    assert.equal(success.status, 'SUCCESS');
    assert.equal(success.sentiment, 'NEGATIVE');
    assert.equal(success.goldImpact, 'BEARISH');
    assert.equal(success.impactLevel, 'HIGH');
    assert.equal(success.confidence, 82);
    assert.equal(success.confidenceExplanation, 'Signal explicite.');
    assert.equal(success.economicExplanation, 'Baisse des taux attendue, dollar plus faible.');
    assert.equal(success.uncertainty, 'Révision possible des données.');
    assert.deepEqual(success.keyFactors, ['Fed dovish', 'Dollar faible']);
    assert.equal(success.latencyMs, 1200);
    assert.deepEqual(success.usage, { input_tokens: 120, output_tokens: 60 });
    assert.equal(success.analyzedAt, analyzedAt);
    assert.equal(success.errorCode, null);
    assert.equal(success.errorMessage, null);
    assert.equal(success.nextAttemptAt, null);
    assert.equal(success.attemptCount, 1);
  });
});

test('persiste un échec FAILED sans le transformer en NEUTRAL', async () => {
  await withTransaction(async ({ repo, client }) => {
    const articleId = await createNewsArticle(client);
    const analysis = await repo.create({
      newsArticleId: articleId,
      model: MODEL,
      promptVersion: PROMPT_VERSION,
    });

    const retryAt = new Date(Date.now() + 15 * 60_000).toISOString();
    const leaseToken = await makeRunning(client, analysis.id);
    const failed = await repo.markFailed(analysis.id, leaseToken, {
      errorCode: 'TIMEOUT',
      errorMessage: 'Deadline expired before operation could complete.',
      latencyMs: 28613,
      nextAttemptAt: retryAt,
    });

    assert.equal(failed.status, 'FAILED');
    assert.equal(failed.errorCode, 'TIMEOUT');
    assert.equal(failed.errorMessage, 'Deadline expired before operation could complete.');
    assert.equal(failed.latencyMs, 28613);
    assert.equal(failed.sentiment, null);
    assert.equal(failed.goldImpact, null);
    assert.equal(failed.impactLevel, null);
    assert.equal(failed.confidence, null);
    assert.equal(failed.analyzedAt, null);
    assert.equal(failed.attemptCount, 1);
    assert.ok(failed.nextAttemptAt);
    assert.notEqual(failed.sentiment, 'NEUTRAL');

    await assert.rejects(
      () => repo.markFailed(analysis.id, leaseToken, { errorCode: '   ' }),
      /obligatoire/i,
    );
  });
});

test('valide confidence entre 0 et 100 aux bornes et hors bornes', async () => {
  await withTransaction(async ({ repo, client }) => {
    const articleId = await createNewsArticle(client);
    const zero = await repo.create({
      newsArticleId: articleId,
      model: MODEL,
      promptVersion: 'confidence-zero',
    });
    const hundred = await repo.create({
      newsArticleId: articleId,
      model: MODEL,
      promptVersion: 'confidence-hundred',
    });

    const zeroToken = await makeRunning(client, zero.id);
    const hundredToken = await makeRunning(client, hundred.id);

    assert.equal(
      (await repo.markSuccess(zero.id, zeroToken, successInput({ confidence: 0 }))).confidence,
      0,
    );
    assert.equal(
      (
        await repo.markSuccess(
          hundred.id,
          hundredToken,
          successInput({ confidence: 100 }),
        )
      ).confidence,
      100,
    );

    await assert.rejects(
      () => repo.markSuccess(zero.id, zeroToken, successInput({ confidence: 101 })),
      /entre 0 et 100/i,
    );
    await assert.rejects(
      () => repo.markSuccess(zero.id, zeroToken, successInput({ confidence: -1 })),
      /entre 0 et 100/i,
    );
    await assert.rejects(
      () => repo.markSuccess(zero.id, zeroToken, successInput({ confidence: 50.5 })),
      /entre 0 et 100/i,
    );

    await client.query('SAVEPOINT confidence_check');
    await assert.rejects(
      () => client.query('UPDATE fundamental_analyses SET confidence = 101 WHERE id = $1', [zero.id]),
      (error) => error.code === '23514',
    );
    await client.query('ROLLBACK TO SAVEPOINT confidence_check');
  });
});

test('respecte la relation news_articles (FK et ON DELETE CASCADE)', async () => {
  await withTransaction(async ({ repo, client }) => {
    await client.query('SAVEPOINT fk_check');
    await assert.rejects(
      () =>
        repo.create({
          newsArticleId: randomUUID(),
          model: MODEL,
          promptVersion: PROMPT_VERSION,
        }),
      (error) => error.code === '23503',
    );
    await client.query('ROLLBACK TO SAVEPOINT fk_check');

    const articleId = await createNewsArticle(client);
    const analysis = await repo.create({
      newsArticleId: articleId,
      model: MODEL,
      promptVersion: PROMPT_VERSION,
    });
    assert.ok(await repo.findById(analysis.id));

    await client.query('DELETE FROM news_articles WHERE id = $1', [articleId]);
    assert.equal(await repo.findById(analysis.id), null);
  });
});

test('sélectionne uniquement les articles à analyser ou à réessayer', async () => {
  await withTransaction(async ({ repo, client }) => {
    const model = `test-model-${randomUUID()}`;
    const promptVersion = 'candidates-v1';

    const freshArticleId = await createNewsArticle(client, { title: 'Jamais analysé' });
    const successArticleId = await createNewsArticle(client, { title: 'Déjà réussi' });
    const futureArticleId = await createNewsArticle(client, { title: 'Reprise future' });
    const dueArticleId = await createNewsArticle(client, { title: 'Reprise due' });
    const pendingArticleId = await createNewsArticle(client, { title: 'En attente' });

    const success = await repo.create({
      newsArticleId: successArticleId,
      model,
      promptVersion,
    });
    const successToken = await makeRunning(client, success.id);
    await repo.markSuccess(
      success.id,
      successToken,
      successInput({ analyzedAt: new Date().toISOString() }),
    );

    const future = await repo.create({
      newsArticleId: futureArticleId,
      model,
      promptVersion,
    });
    const futureToken = await makeRunning(client, future.id);
    await repo.markFailed(future.id, futureToken, {
      errorCode: 'RATE_LIMITED',
      nextAttemptAt: new Date(Date.now() + 60 * 60_000).toISOString(),
    });

    const due = await repo.create({ newsArticleId: dueArticleId, model, promptVersion });
    const dueToken = await makeRunning(client, due.id);
    await repo.markFailed(due.id, dueToken, {
      errorCode: 'TIMEOUT',
      nextAttemptAt: new Date(Date.now() - 60_000).toISOString(),
    });

    await repo.create({ newsArticleId: pendingArticleId, model, promptVersion });

    const candidates = await repo.findArticlesToAnalyze({ model, promptVersion, limit: 50 });
    const ids = candidates.map((candidate) => candidate.id);

    assert.ok(ids.includes(freshArticleId));
    assert.ok(ids.includes(dueArticleId));
    assert.ok(ids.includes(pendingArticleId));
    assert.ok(!ids.includes(successArticleId));
    assert.ok(!ids.includes(futureArticleId));

    const candidate = candidates.find((item) => item.id === freshArticleId);
    assert.equal(candidate.title, 'Jamais analysé');
    assert.equal(candidate.category, 'OTHER');
    assert.ok(candidate.publishedAt);

    const otherVersion = await repo.findArticlesToAnalyze({
      model,
      promptVersion: 'candidates-v2',
      limit: 50,
    });
    assert.ok(otherVersion.some((item) => item.id === successArticleId));
  });
});
