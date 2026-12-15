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
const { PredictionsService } = require('../dist/modules/predictions/predictions.service.js');
const { PredictionWorker } = require('../dist/modules/predictions/prediction.worker.js');

const RAW_DB_URL = requireTestDatabaseUrl();
{
  const u = new URL(RAW_DB_URL);
  const host = (u.hostname || '').toLowerCase();
  if (host.includes('neon.tech')) {
    throw new Error('Neon interdit pour cette suite de tests. Utilisez une base PostgreSQL de test locale/isolée.');
  }
}
const DATABASE_URL = RAW_DB_URL;
const SCHEMA = `prediction_worker_test_${randomUUID().replace(/-/g, '')}`;

let admin;
let pool;
let analyses;
let predictions;
let service;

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
      overrides.publishedAt ?? '2026-01-05T03:00:00.000Z',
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
      overrides.analyzedAt === undefined ? '2026-01-04T23:00:00.000Z' : overrides.analyzedAt,
    ],
  );
  return { id, articleId };
}

async function seedSuccessesForLondon(count = 3) {
  const out = [];
  for (let i = 0; i < count; i += 1) {
    out.push(
      await insertAnalysis({
        analyzedAt: `2026-01-05T0${i}:00:00.000Z`, // before LONDON cutoff 08:00
        publishedAt: `2026-01-05T0${i}:00:00.000Z`,
        title: `Gold ${i}`,
        canonicalUrl: `https://example.com/gold-${i}`,
        sourceName: `S${i}`,
        category: i === 0 ? 'GOLD' : 'FED',
        goldImpact: 'BULLISH',
      }),
    );
  }
  return out;
}

async function count(table) {
  const r = await pool.query(`SELECT COUNT(*)::int AS total FROM ${table}`);
  return r.rows[0].total;
}

before(async () => {
  admin = new Pool({ connectionString: DATABASE_URL });
  await admin.query(`CREATE SCHEMA "${SCHEMA}"`);
  pool = new Pool({ connectionString: DATABASE_URL, options: `-c search_path=${SCHEMA}` });
  try {
    await new MigrationService(pool).run();
  } catch (e) {
    await pool.end().catch(() => {});
    await admin.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`).catch(() => {});
    await admin.end().catch(() => {});
    throw e;
  }
  analyses = new FundamentalAnalysisRepository(pool);
  predictions = new MarketPredictionRepository(pool);
  service = new PredictionsService(analyses, predictions, { now: () => new Date('2026-01-05T09:30:00.000Z') });
});

beforeEach(async () => {
  await pool.query('TRUNCATE TABLE market_predictions, fundamental_analyses, news_articles CASCADE');
});

after(async () => {
  try {
    await pool?.end();
  } finally {
    try {
      await admin?.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    } finally {
      await admin?.end();
    }
  }
});

test('worker uses only SUCCESS, excludes FAILED/PENDING and post-cutoff', async () => {
  const valid = await seedSuccessesForLondon(3);
  await insertAnalysis({ status: 'FAILED', sentiment: null, goldImpact: null, impactLevel: null, confidence: null, analyzedAt: '2026-01-05T06:00:00.000Z', title: 'failed', canonicalUrl: 'https://example.com/failed' });
  await insertAnalysis({ status: 'PENDING', sentiment: null, goldImpact: null, impactLevel: null, confidence: null, analyzedAt: null, title: 'pending', canonicalUrl: 'https://example.com/pending' });
  await insertAnalysis({ status: 'SUCCESS', analyzedAt: '2026-01-05T09:00:00.000Z', title: 'after cutoff', canonicalUrl: 'https://example.com/after', goldImpact: 'BEARISH' }); // after LONDON cutoff

  const worker = new PredictionWorker({ run: async () => {} }, service, {
    enabled: true,
    now: () => new Date('2026-01-05T09:30:00.000Z'), // after LONDON+grace
    cutoffGraceSeconds: 900,
    catchupDays: 0,
    startupDelaySeconds: 0,
    pollIntervalSeconds: 300,
  });
  const batch = await worker.runCycle('SCHEDULED');
  assert.ok(batch.generated >= 1);

  const rows = (await predictions.list({ session: 'LONDON', limit: 10 })).rows;
  assert.equal(rows.length, 1);
  const p = rows[0];
  assert.equal(p.status, 'GENERATED');
  assert.equal(p.evidenceCount, 3);
  const ids = new Set(p.factors.map((f) => f.analysisId));
  for (const v of valid) assert.ok(ids.has(v.id));
});

test('three sessions respect UTC cutoffs (only eligible sessions generated)', async () => {
  // seed analyses before ASIAN cutoff? ASIAN cutoff is 00:00; use previous day
  for (let i = 0; i < 3; i += 1) {
    await insertAnalysis({ analyzedAt: `2026-01-04T2${i}:00:00.000Z`, publishedAt: `2026-01-04T2${i}:00:00.000Z`, title: `A${i}`, canonicalUrl: `https://example.com/a${i}`, sourceName: `SA${i}` });
  }
  const worker = new PredictionWorker({ run: async () => {} }, service, {
    enabled: true,
    now: () => new Date('2026-01-05T09:30:00.000Z'), // ASIAN+grace and LONDON+grace eligible, NY not
    cutoffGraceSeconds: 900,
    catchupDays: 0,
  });
  const batch = await worker.runCycle('SCHEDULED');
  const bySession = Object.fromEntries(batch.details.map((d) => [d.session, d]));
  assert.equal(bySession.ASIAN.status, 'GENERATED');
  assert.equal(bySession.LONDON.status, 'GENERATED');
  assert.equal(bySession.NEW_YORK.status, 'SKIPPED');
  assert.equal(bySession.NEW_YORK.reason, 'cutoff_not_reached');
});

test('two identical generations do not create duplicates and do not mutate existing', async () => {
  await seedSuccessesForLondon(3);
  const worker = new PredictionWorker({ run: async () => {} }, service, {
    enabled: true,
    now: () => new Date('2026-01-05T09:30:00.000Z'),
    cutoffGraceSeconds: 900,
    catchupDays: 0,
  });
  await worker.runCycle('SCHEDULED');
  const before = (await predictions.list({ session: 'LONDON', limit: 10 })).rows[0];
  await worker.runCycle('SCHEDULED');
  const after = (await predictions.list({ session: 'LONDON', limit: 10 })).rows[0];
  assert.equal(await count('market_predictions'), (await predictions.list({ limit: 100 })).total);
  // same row for LONDON day
  assert.equal(after.id, before.id);
  assert.equal(after.generatedAt, before.generatedAt);
  assert.equal(after.explanation, before.explanation);
});

test('worker and manual generation simultaneous create no duplicates', async () => {
  await seedSuccessesForLondon(3);
  const worker = new PredictionWorker({ run: async () => {} }, service, {
    enabled: true,
    now: () => new Date('2026-01-05T09:30:00.000Z'),
    cutoffGraceSeconds: 900,
    catchupDays: 0,
  });
  await Promise.all([
    worker.runCycle('SCHEDULED'),
    service.generate({ referenceDate: '2026-01-05', sessions: ['LONDON'] }),
    service.generate({ referenceDate: '2026-01-05', sessions: ['LONDON'] }),
  ]);
  const rows = (await predictions.list({ session: 'LONDON', limit: 10 })).rows;
  assert.equal(rows.length, 1);
});

test('two workers concurrent create at most one row per idempotency key', async () => {
  await seedSuccessesForLondon(3);
  const mk = () => new PredictionWorker({ run: async () => {} }, service, {
    enabled: true,
    now: () => new Date('2026-01-05T09:30:00.000Z'),
    cutoffGraceSeconds: 900,
    catchupDays: 0,
  });
  await Promise.all([mk().runCycle('SCHEDULED'), mk().runCycle('SCHEDULED')]);
  const rows = (await predictions.list({ session: 'LONDON', limit: 10 })).rows;
  assert.equal(rows.length, 1);
  const key = buildPredictionIdempotencyKey({ engineVersion: rows[0].engineVersion, session: 'LONDON', referenceDate: rows[0].referenceDate });
  const r = await pool.query('SELECT COUNT(*)::int AS total FROM market_predictions WHERE idempotency_key=$1', [key]);
  assert.equal(r.rows[0].total, 1);
});

test('catch-up ignores weekend UTC days', async () => {
  // 2026-01-03 is Saturday, 2026-01-04 Sunday, 2026-01-05 Monday
  await seedSuccessesForLondon(3);
  const worker = new PredictionWorker({ run: async () => {} }, service, {
    enabled: true,
    now: () => new Date('2026-01-05T09:30:00.000Z'),
    cutoffGraceSeconds: 900,
    catchupDays: 2, // includes Sun and Sat
  });
  const batch = await worker.runCycle('SCHEDULED');
  const weekendDetails = batch.details.filter((d) => d.referenceDate === '2026-01-03' || d.referenceDate === '2026-01-04');
  assert.ok(weekendDetails.length > 0);
  assert.ok(weekendDetails.every((d) => d.status === 'SKIPPED' && d.reason === 'weekend_utc'));
  const monday = batch.details.filter((d) => d.referenceDate === '2026-01-05');
  assert.ok(monday.some((d) => d.status === 'GENERATED' || d.status === 'SKIPPED'));
  // no prediction rows for weekend reference dates
  const r = await pool.query(`SELECT COUNT(*)::int AS total FROM market_predictions WHERE reference_date IN ('2026-01-03T00:00:00.000Z','2026-01-04T00:00:00.000Z')`);
  assert.equal(r.rows[0].total, 0);
});
