const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

const { requireTestDatabaseUrl } = require('./db-test-config.cjs');
const { MigrationService } = require('../dist/database/migration.service.js');
const {
  FundamentalAnalysisRepository,
} = require('../dist/modules/fundamental-analysis/fundamental-analysis.repository.js');
const {
  MarketPredictionRepository,
  buildPredictionIdempotencyKey,
} = require('../dist/modules/predictions/market-prediction.repository.js');
const {
  PredictionsService,
} = require('../dist/modules/predictions/predictions.service.js');

const DATABASE_URL = requireTestDatabaseUrl();
const SCHEMA = `predictions_api_test_${randomUUID().replace(/-/g, '')}`;
const NOW = new Date('2026-12-14T12:00:00.000Z');
const REFERENCE_DAY = '2026-12-13';

let admin;
let pool;
let analyses;
let predictions;
let service;

before(async () => {
  admin = new Pool({ connectionString: DATABASE_URL });
  await admin.query(`CREATE SCHEMA "${SCHEMA}"`);
  pool = new Pool({
    connectionString: DATABASE_URL,
    options: `-c search_path=${SCHEMA}`,
  });
  await new MigrationService(pool).run();
  analyses = new FundamentalAnalysisRepository(pool);
  predictions = new MarketPredictionRepository(pool);
  service = new PredictionsService(analyses, predictions, { now: () => NOW });
});

beforeEach(async () => {
  await pool.query(
    'TRUNCATE TABLE market_predictions, fundamental_analyses, news_articles CASCADE',
  );
});

after(async () => {
  await pool?.end().catch(() => undefined);
  await admin?.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`).catch(() => undefined);
  await admin?.end().catch(() => undefined);
});

async function insertArticle(overrides = {}) {
  const id = overrides.id ?? randomUUID();
  const externalId = overrides.externalId ?? `ext-${randomUUID()}`;
  await pool.query(
    `INSERT INTO news_articles (
       id, provider, external_id, title, description, summary, source_name, source_url,
       canonical_url, language, published_at, category, sentiment, gold_impact, impact_level
     ) VALUES (
       $1, 'test', $2, $3, NULL, NULL, $4, $5, $6, 'en', $7, $8,
       'UNKNOWN', 'UNKNOWN', 'UNKNOWN'
     )`,
    [
      id,
      externalId,
      overrides.title ?? 'Gold article',
      overrides.sourceName ?? 'Test Source',
      overrides.sourceUrl ?? `https://example.com/${externalId}`,
      overrides.canonicalUrl ?? `https://example.com/canonical/${externalId}`,
      overrides.publishedAt ?? '2026-12-13T03:00:00.000Z',
      overrides.category ?? 'GOLD',
    ],
  );
  return id;
}

async function insertAnalysis(overrides = {}) {
  const id = overrides.id ?? randomUUID();
  const articleId =
    overrides.newsArticleId ??
    (await insertArticle({
      canonicalUrl: overrides.canonicalUrl,
      title: overrides.title,
      publishedAt: overrides.publishedAt,
      category: overrides.category,
      sourceName: overrides.sourceName,
    }));
  await pool.query(
    `INSERT INTO fundamental_analyses (
       id, news_article_id, status, sentiment, gold_impact, impact_level, confidence,
       confidence_explanation, economic_explanation, uncertainty, key_factors, model, provider,
       prompt_version, analyzed_at, created_at, updated_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, 'Confiance', 'Explication', NULL, '[]'::jsonb,
       $8, 'gemini', $9, $10, clock_timestamp(), clock_timestamp()
     )`,
    [
      id,
      articleId,
      overrides.status ?? 'SUCCESS',
      overrides.sentiment === undefined ? 'POSITIVE' : overrides.sentiment,
      overrides.goldImpact === undefined ? 'BULLISH' : overrides.goldImpact,
      overrides.impactLevel === undefined ? 'HIGH' : overrides.impactLevel,
      overrides.confidence === undefined ? 90 : overrides.confidence,
      overrides.model ?? 'gemini-test',
      overrides.promptVersion ?? 'fundamental-v1',
      overrides.analyzedAt === undefined
        ? '2026-12-13T04:00:00.000Z'
        : overrides.analyzedAt,
    ],
  );
  return { id, articleId };
}

async function seedValidSuccesses(count = 3) {
  const created = [];
  for (let index = 0; index < count; index += 1) {
    created.push(
      await insertAnalysis({
        analyzedAt: `2026-12-12T23:${String(index * 15).padStart(2, '0')}:00.000Z`,
        publishedAt: '2026-12-12T22:00:00.000Z',
        title: `Gold rises ${index}`,
        canonicalUrl: `https://example.com/gold-${index}`,
        sourceName: `Source ${index}`,
        category: index === 0 ? 'GOLD' : 'FED',
      }),
    );
  }
  return created;
}

async function countRows(table) {
  const result = await pool.query(`SELECT COUNT(*)::int AS total FROM ${table}`);
  return result.rows[0].total;
}

function assertNoSensitivePredictionFields(record) {
  for (const key of ['config', 'idempotencyKey', 'createdAt', 'updatedAt']) {
    assert.equal(Object.prototype.hasOwnProperty.call(record, key), false, `${key} ne doit pas être exposé`);
  }
}

test('utilise uniquement les SUCCESS de la fenêtre et ignore les autres statuts', async () => {
  const valid = await seedValidSuccesses(3);

  await insertAnalysis({
    analyzedAt: '2026-12-13T09:00:00.000Z',
    title: 'Après cutoff',
    canonicalUrl: 'https://example.com/after-cutoff',
  });
  await insertAnalysis({
    status: 'FAILED',
    sentiment: null,
    goldImpact: null,
    impactLevel: null,
    confidence: null,
    analyzedAt: '2026-12-13T05:00:00.000Z',
    title: 'Échec',
    canonicalUrl: 'https://example.com/failed',
  });
  await insertAnalysis({
    status: 'PENDING',
    sentiment: null,
    goldImpact: null,
    impactLevel: null,
    confidence: null,
    analyzedAt: null,
    title: 'En attente',
    canonicalUrl: 'https://example.com/pending',
  });
  await insertAnalysis({
    status: 'RUNNING',
    sentiment: null,
    goldImpact: null,
    impactLevel: null,
    confidence: null,
    analyzedAt: '2026-12-13T05:30:00.000Z',
    title: 'En cours',
    canonicalUrl: 'https://example.com/running',
  });
  await insertAnalysis({
    analyzedAt: '2026-12-11T07:00:00.000Z',
    title: 'Avant lookback',
    canonicalUrl: 'https://example.com/before-lookback',
  });

  const result = await service.generate({
    referenceDate: REFERENCE_DAY,
    sessions: ['LONDON'],
  });

  assert.equal(result.predictions.length, 1);
  const prediction = result.predictions[0];
  assert.equal(prediction.session, 'LONDON');
  assert.equal(prediction.referenceDate, '2026-12-13T00:00:00.000Z');
  assert.equal(prediction.status, 'GENERATED');
  assert.equal(prediction.evidenceCount, 3);
  assert.equal(prediction.factors.length, 3);
  assert.equal(
    prediction.factors.every((factor) => factor.goldImpact === 'BULLISH'),
    true,
  );
  assert.deepEqual(
    new Set(prediction.factors.map((factor) => factor.analysisId)),
    new Set(valid.map((row) => row.id)),
  );
  assertNoSensitivePredictionFields(prediction);

  const storedArticles = await pool.query(
    'SELECT sentiment, gold_impact, impact_level FROM news_articles',
  );
  assert.equal(
    storedArticles.rows.every(
      (row) =>
        row.sentiment === 'UNKNOWN' &&
        row.gold_impact === 'UNKNOWN' &&
        row.impact_level === 'UNKNOWN',
    ),
    true,
  );
});

test('même clé : aucune mutation, puis générations concurrentes : une seule ligne', async () => {
  await seedValidSuccesses(3);

  const first = await service.generate({
    referenceDate: REFERENCE_DAY,
    sessions: ['LONDON'],
  });
  const firstPrediction = first.predictions[0];
  const key = buildPredictionIdempotencyKey({
    engineVersion: firstPrediction.engineVersion,
    session: firstPrediction.session,
    referenceDate: firstPrediction.referenceDate,
  });

  await insertAnalysis({
    analyzedAt: '2026-12-13T06:00:00.000Z',
    title: 'Nouvelle preuve',
    canonicalUrl: 'https://example.com/new-evidence',
    goldImpact: 'BEARISH',
  });

  const second = await service.generate({
    referenceDate: REFERENCE_DAY,
    sessions: ['LONDON'],
  });
  assert.equal(second.predictions[0].id, firstPrediction.id);
  assert.deepEqual(second.predictions[0], firstPrediction);

  const stored = await pool.query(
    'SELECT * FROM market_predictions WHERE idempotency_key = $1',
    [key],
  );
  assert.equal(stored.rows.length, 1);
  assert.equal(stored.rows[0].explanation, firstPrediction.explanation);
  assert.equal(stored.rows[0].evidence_count, firstPrediction.evidenceCount);

  const later = new PredictionsService(analyses, predictions, {
    now: () => new Date('2026-12-15T12:00:00.000Z'),
  });
  const [a, b] = await Promise.all([
    later.generate({ referenceDate: '2026-12-14', sessions: ['ASIAN'] }),
    later.generate({ referenceDate: '2026-12-14', sessions: ['ASIAN'] }),
  ]);
  assert.equal(a.predictions[0].id, b.predictions[0].id);
  assert.deepEqual(a.predictions[0], b.predictions[0]);

  const concurrencyKey = buildPredictionIdempotencyKey({
    engineVersion: a.predictions[0].engineVersion,
    session: 'ASIAN',
    referenceDate: '2026-12-14T00:00:00.000Z',
  });
  const concurrentRows = await pool.query(
    'SELECT COUNT(*)::int AS total FROM market_predictions WHERE idempotency_key = $1',
    [concurrencyKey],
  );
  assert.equal(concurrentRows.rows[0].total, 1);
  assert.equal(await countRows('market_predictions'), 2);
});

test('consulte latest, détail, evidence, historique, filtres et pagination', async () => {
  await assert.rejects(
    () => service.getLatestBySession('LONDON'),
    (error) => error.getStatus() === 404,
  );
  await seedValidSuccesses(3);

  const generated = await service.generate({ referenceDate: REFERENCE_DAY });
  assert.equal(generated.predictions.length, 3);

  const latest = await service.getLatest();
  assert.equal(latest.data.length, 3);
  assert.deepEqual(
    latest.data.map((prediction) => prediction.session),
    ['ASIAN', 'LONDON', 'NEW_YORK'],
  );

  const london = await service.getLatestBySession('LONDON');
  assert.equal(london.session, 'LONDON');
  assertNoSensitivePredictionFields(london);

  const byId = await service.getById(london.id);
  assert.equal(byId.id, london.id);
  await assert.rejects(() => service.getById(randomUUID()), (error) => error.getStatus() === 404);

  const evidence = await service.getEvidence(london.id);
  assert.equal(evidence.predictionId, london.id);
  assert.equal(evidence.evidenceCount, 3);
  assert.equal(evidence.factors.length, 3);
  for (const key of ['config', 'idempotencyKey', 'createdAt', 'updatedAt', 'leaseToken', 'retryAt']) {
    assert.equal(Object.prototype.hasOwnProperty.call(evidence, key), false);
  }

  const bySession = await service.list({ session: 'LONDON' });
  assert.equal(bySession.data.length, 1);
  assert.equal(bySession.data[0].session, 'LONDON');

  const byStatus = await service.list({ status: 'GENERATED' });
  assert.equal(byStatus.pagination.total, 3);

  const byDirection = await service.list({ direction: 'BULLISH' });
  assert.equal(byDirection.pagination.total, 3);

  const byDate = await service.list({
    from: REFERENCE_DAY,
    to: REFERENCE_DAY,
  });
  assert.equal(byDate.pagination.total, 3);

  const page1 = await service.list({ page: 1, limit: 2 });
  const page2 = await service.list({ page: 2, limit: 2 });
  assert.equal(page1.pagination.total, 3);
  assert.equal(page1.data.length, 2);
  assert.equal(page2.data.length, 1);
  assert.equal(page1.pagination.hasNext, true);
  assert.equal(page2.pagination.hasPrev, true);

  const empty = await service.list({ from: '2027-01-01', to: '2027-01-02' });
  assert.equal(empty.pagination.total, 0);
  assert.deepEqual(empty.data, []);

  const status = await service.getStatus();
  assert.equal(status.sessions.length, 3);
  assert.equal(status.sessions.every((session) => session.latestPrediction !== null), true);
  assert.equal(status.automaticGeneration.available, false);
});
