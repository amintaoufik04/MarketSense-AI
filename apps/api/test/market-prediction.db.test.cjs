const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

const { requireTestDatabaseUrl } = require('./db-test-config.cjs');
const { MigrationService } = require('../dist/database/migration.service.js');
const {
  MarketPredictionRepository,
  buildPredictionIdempotencyKey,
} = require('../dist/modules/predictions/market-prediction.repository.js');

const DATABASE_URL = requireTestDatabaseUrl();
const SCHEMA = `predictions_test_${randomUUID().replace(/-/g, '')}`;

let admin;
let pool;

const SESSION_START_HOUR = { ASIAN: 0, LONDON: 8, NEW_YORK: 13 };
const SESSION_END_HOUR = { ASIAN: 9, LONDON: 17, NEW_YORK: 22 };

function sessionWindow(session, day = '2026-12-13') {
  const [year, month, date] = day.split('-').map(Number);
  const start = new Date(
    Date.UTC(year, month - 1, date, SESSION_START_HOUR[session]),
  ).toISOString();
  const end = new Date(
    Date.UTC(year, month - 1, date, SESSION_END_HOUR[session]),
  ).toISOString();
  return { dataCutoffAt: start, windowStart: start, windowEnd: end };
}

function basePrediction(session = 'LONDON', day = '2026-12-13', overrides = {}) {
  const window = sessionWindow(session, day);
  return {
    engineVersion: 'fundamental-prediction-v1',
    session,
    status: 'GENERATED',
    direction: 'BULLISH',
    confidence: 60,
    probabilities: { bullish: 50, bearish: 30, neutral: 20 },
    evidenceCount: 3,
    metrics: {
      bullishWeight: 3.5,
      bearishWeight: 1.5,
      neutralWeight: 1,
      totalWeight: 6,
      netScore: 2,
      normalizedScore: 2 / 6,
      agreement: 2 / 5,
      freshness: 0.75,
      diversity: 2 / 3,
    },
    explanation: `Session ${session} : signal haussier (test).`,
    factors: [
      {
        analysisId: 'analysis-1',
        newsArticleId: 'article-1',
        category: 'FED',
        goldImpact: 'BULLISH',
        impactLevel: 'HIGH',
        confidence: 80,
        weight: 1.2,
        contribution: 1.2,
        publishedAt: '2026-12-13T05:00:00.000Z',
        sourceName: 'Source A',
      },
    ],
    insufficientReasons: [],
    referenceDate: `${day}T12:00:00.000Z`,
    ...window,
    ...overrides,
  };
}

function insufficientPrediction(session = 'ASIAN', day = '2026-12-13', overrides = {}) {
  return basePrediction(session, day, {
    status: 'INSUFFICIENT_DATA',
    direction: null,
    confidence: 0,
    probabilities: null,
    evidenceCount: 1,
    metrics: {
      bullishWeight: 0.9,
      bearishWeight: 0,
      neutralWeight: 0,
      totalWeight: 0.9,
      netScore: 0.9,
      normalizedScore: 1,
      agreement: 1,
      freshness: 0.9,
      diversity: 1,
    },
    factors: [],
    insufficientReasons: [
      'Analyses retenues insuffisantes : 1 pour un minimum de 3.',
    ],
    ...overrides,
  });
}

before(async () => {
  admin = new Pool({ connectionString: DATABASE_URL });
  await admin.query(`CREATE SCHEMA "${SCHEMA}"`);
  pool = new Pool({
    connectionString: DATABASE_URL,
    options: `-c search_path=${SCHEMA}`,
  });
  await new MigrationService(pool).run();
});

after(async () => {
  await pool?.end().catch(() => undefined);
  await admin?.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`).catch(() => undefined);
  await admin?.end().catch(() => undefined);
});

async function withTransaction(fn) {
  const client = await pool.connect();
  const repo = new MarketPredictionRepository({
    query: (text, params) => client.query(text, params),
  });
  try {
    await client.query('BEGIN');
    await fn({ repo, client });
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    client.release();
  }
}

async function countByKey(client, key) {
  const result = await client.query(
    'SELECT COUNT(*)::int AS total FROM market_predictions WHERE idempotency_key = $1',
    [key],
  );
  return result.rows[0].total;
}

async function expectConstraint(client, sql, params, expectedCode) {
  await client.query('SAVEPOINT constraint_check');
  try {
    await assert.rejects(
      () => client.query(sql, params),
      (error) => {
        assert.equal(error.code, expectedCode);
        return true;
      },
    );
  } finally {
    await client.query('ROLLBACK TO SAVEPOINT constraint_check');
    await client.query('RELEASE SAVEPOINT constraint_check');
  }
}

test('crée et relit une prédiction avec ses dates et métriques', async () => {
  await withTransaction(async ({ repo }) => {
    const saved = await repo.save({ prediction: basePrediction() });

    assert.ok(saved.id);
    assert.equal(saved.session, 'LONDON');
    assert.equal(saved.direction, 'BULLISH');
    assert.equal(saved.status, 'GENERATED');
    assert.equal(saved.referenceDate, '2026-12-13T12:00:00.000Z');
    assert.equal(saved.dataCutoffAt, '2026-12-13T08:00:00.000Z');
    assert.equal(saved.windowStart, '2026-12-13T08:00:00.000Z');
    assert.equal(saved.windowEnd, '2026-12-13T17:00:00.000Z');
    assert.equal(saved.evidenceCount, 3);
    assert.equal(saved.confidence, 60);
    assert.equal(saved.metrics.bullishWeight, 3.5);
    assert.equal(saved.metrics.bearishWeight, 1.5);
    assert.equal(saved.metrics.neutralWeight, 1);
    assert.equal(saved.metrics.totalWeight, 6);
    assert.equal(saved.metrics.netScore, 2);
    assert.equal(saved.metrics.normalizedScore, 2 / 6);
    assert.equal(saved.metrics.agreement, 2 / 5);
    assert.equal(saved.metrics.freshness, 0.75);
    assert.equal(saved.metrics.diversity, 2 / 3);
    assert.equal(saved.engineVersion, 'fundamental-prediction-v1');
    assert.ok(saved.createdAt);
    assert.ok(saved.generatedAt);

    const found = await repo.findById(saved.id);
    assert.deepEqual(found, saved);
    assert.equal(await repo.findById(randomUUID()), null);

    const byKey = await repo.findByIdempotencyKey(saved.idempotencyKey);
    assert.deepEqual(byKey, saved);
  });
});

test('persiste et relit les champs JSONB sans perte', async () => {
  await withTransaction(async ({ repo }) => {
    const factors = [
      {
        analysisId: 'analysis-a',
        newsArticleId: 'article-a',
        category: 'INFLATION',
        goldImpact: 'BULLISH',
        impactLevel: 'HIGH',
        confidence: 82,
        weight: 2.1,
        contribution: 2.1,
        publishedAt: '2026-12-13T04:30:00.000Z',
        sourceName: 'Reuters',
      },
      {
        analysisId: 'analysis-b',
        newsArticleId: 'article-b',
        category: 'USD',
        goldImpact: 'BEARISH',
        impactLevel: 'MEDIUM',
        confidence: 55,
        weight: 0.7,
        contribution: -0.7,
        publishedAt: '2026-12-13T06:00:00.000Z',
        sourceName: null,
      },
    ];
    const config = {
      lookbackHours: 48,
      confidenceWeights: { volume: 0.4, agreement: 0.3, freshness: 0.15, diversity: 0.15 },
      categoryWeights: { LONDON: { FED: 1.1, GOLD: 1.0 } },
      sessionWindows: { LONDON: { startHourUtc: 8, endHourUtc: 17 } },
    };

    const saved = await repo.save({
      prediction: basePrediction('LONDON', '2026-12-13', {
        probabilities: { bullish: 64, bearish: 21, neutral: 15 },
        factors,
        insufficientReasons: ['Note de traçabilité.'],
      }),
      config,
    });

    assert.deepEqual(saved.probabilities, { bullish: 64, bearish: 21, neutral: 15 });
    assert.deepEqual(saved.factors, factors);
    assert.deepEqual(saved.config, config);
    assert.deepEqual(saved.insufficientReasons, ['Note de traçabilité.']);

    const found = await repo.findById(saved.id);
    assert.deepEqual(found.probabilities, { bullish: 64, bearish: 21, neutral: 15 });
    assert.deepEqual(found.factors, factors);
    assert.deepEqual(found.config, config);

    const insufficient = await repo.save({ prediction: insufficientPrediction() });
    assert.equal(insufficient.status, 'INSUFFICIENT_DATA');
    assert.equal(insufficient.direction, null);
    assert.equal(insufficient.probabilities, null);
    assert.deepEqual(insufficient.insufficientReasons, [
      'Analyses retenues insuffisantes : 1 pour un minimum de 3.',
    ]);

    const reloaded = await repo.findById(insufficient.id);
    assert.equal(reloaded.direction, null);
    assert.equal(reloaded.probabilities, null);
    assert.deepEqual(reloaded.insufficientReasons, [
      'Analyses retenues insuffisantes : 1 pour un minimum de 3.',
    ]);
  });
});

test('gère les conflits d’idempotence sans créer de doublons', async () => {
  await withTransaction(async ({ repo, client }) => {
    const prediction = basePrediction();
    const first = await repo.save({ prediction });

    assert.equal(
      first.idempotencyKey,
      buildPredictionIdempotencyKey({
        engineVersion: 'fundamental-prediction-v1',
        session: 'LONDON',
        referenceDate: '2026-12-13T12:00:00.000Z',
      }),
    );
    assert.equal(await countByKey(client, first.idempotencyKey), 1);

    const second = await repo.save({ prediction });
    assert.equal(second.id, first.id);
    assert.equal(await countByKey(client, first.idempotencyKey), 1);

    const repeated = await repo.save({
      prediction: basePrediction('LONDON', '2026-12-14', {
        explanation: 'Tentative d’écrasement (idempotence).',
        direction: 'BEARISH',
        confidence: 7,
      }),
      config: { tentative: 2 },
      idempotencyKey: first.idempotencyKey,
    });
    assert.deepEqual(repeated, first);
    assert.equal(repeated.explanation, first.explanation);
    assert.equal(repeated.referenceDate, first.referenceDate);
    assert.equal(await countByKey(client, first.idempotencyKey), 1);

    const otherDay = await repo.save({
      prediction: basePrediction('LONDON', '2026-12-14'),
    });
    assert.notEqual(otherDay.id, first.id);
    assert.equal(otherDay.referenceDate, '2026-12-14T12:00:00.000Z');

    const otherSession = await repo.save({
      prediction: basePrediction('NEW_YORK', '2026-12-13'),
    });
    assert.notEqual(otherSession.id, first.id);
    assert.equal(otherSession.session, 'NEW_YORK');

    const total = await client.query('SELECT COUNT(*)::int AS total FROM market_predictions');
    assert.equal(total.rows[0].total, 3);
  });
});

test('refuse les valeurs invalides via les contraintes et validations', async () => {
  await withTransaction(async ({ repo, client }) => {
    const saved = await repo.save({ prediction: basePrediction() });
    const id = saved.id;

    await expectConstraint(
      client,
      "UPDATE market_predictions SET session = 'SYDNEY' WHERE id = $1",
      [id],
      '23514',
    );
    await expectConstraint(
      client,
      "UPDATE market_predictions SET direction = 'UP' WHERE id = $1",
      [id],
      '23514',
    );
    await expectConstraint(
      client,
      "UPDATE market_predictions SET status = 'UNKNOWN' WHERE id = $1",
      [id],
      '23514',
    );
    await expectConstraint(
      client,
      'UPDATE market_predictions SET confidence = 150 WHERE id = $1',
      [id],
      '23514',
    );
    await expectConstraint(
      client,
      'UPDATE market_predictions SET normalized_score = 1.5 WHERE id = $1',
      [id],
      '23514',
    );
    await expectConstraint(
      client,
      'UPDATE market_predictions SET agreement = -0.1 WHERE id = $1',
      [id],
      '23514',
    );
    await expectConstraint(
      client,
      "UPDATE market_predictions SET window_end = window_start - INTERVAL '1 hour' WHERE id = $1",
      [id],
      '23514',
    );
    await expectConstraint(
      client,
      "UPDATE market_predictions SET status = 'INSUFFICIENT_DATA' WHERE id = $1",
      [id],
      '23514',
    );
    await expectConstraint(
      client,
      'UPDATE market_predictions SET probabilities = NULL WHERE id = $1',
      [id],
      '23514',
    );
    await expectConstraint(
      client,
      `UPDATE market_predictions SET probabilities = '"not-an-object"'::jsonb WHERE id = $1`,
      [id],
      '23514',
    );
    await expectConstraint(
      client,
      `UPDATE market_predictions SET factors = '{}'::jsonb WHERE id = $1`,
      [id],
      '23514',
    );
    await expectConstraint(
      client,
      'UPDATE market_predictions SET evidence_count = -1 WHERE id = $1',
      [id],
      '23514',
    );

    const other = await repo.save({ prediction: basePrediction('ASIAN', '2026-12-13') });
    await expectConstraint(
      client,
      'UPDATE market_predictions SET idempotency_key = $2 WHERE id = $1',
      [other.id, saved.idempotencyKey],
      '23505',
    );

    await assert.rejects(
      () =>
        repo.save({
          prediction: basePrediction('LONDON', '2026-12-13', { confidence: 150 }),
        }),
      RangeError,
    );
    await assert.rejects(
      () =>
        repo.save({
          prediction: basePrediction('LONDON', '2026-12-13', {
            probabilities: { bullish: 80, bearish: 80, neutral: 80 },
          }),
        }),
      RangeError,
    );
    await assert.rejects(
      () =>
        repo.save({
          prediction: basePrediction('LONDON', '2026-12-13', {
            status: 'INSUFFICIENT_DATA',
            direction: 'BULLISH',
          }),
        }),
      RangeError,
    );
    await assert.rejects(
      () =>
        repo.save({
          prediction: basePrediction('LONDON', '2026-12-13', {
            metrics: { ...basePrediction().metrics, normalizedScore: 2 },
          }),
        }),
      RangeError,
    );
  });
});

test('consulte l’historique avec filtres et pagination', async () => {
  await withTransaction(async ({ repo }) => {
    const london13 = await repo.save({ prediction: basePrediction('LONDON', '2026-12-13') });
    const london12 = await repo.save({
      prediction: basePrediction('LONDON', '2026-12-12', {
        direction: 'BEARISH',
        probabilities: { bullish: 30, bearish: 50, neutral: 20 },
      }),
    });
    const asian13 = await repo.save({ prediction: basePrediction('ASIAN', '2026-12-13') });
    const ny13 = await repo.save({ prediction: basePrediction('NEW_YORK', '2026-12-13') });
    const asian12 = await repo.save({ prediction: insufficientPrediction('ASIAN', '2026-12-12') });

    const all = await repo.list({ limit: 100 });
    assert.equal(all.total, 5);
    assert.equal(all.rows.length, 5);
    for (let index = 1; index < all.rows.length; index += 1) {
      assert.ok(
        all.rows[index - 1].referenceDate >= all.rows[index].referenceDate,
        'les prédictions doivent être triées par date de référence décroissante',
      );
    }

    const londonOnly = await repo.list({ session: 'LONDON' });
    assert.equal(londonOnly.total, 2);
    assert.deepEqual(
      new Set(londonOnly.rows.map((row) => row.id)),
      new Set([london13.id, london12.id]),
    );

    const insufficientOnly = await repo.list({ status: 'INSUFFICIENT_DATA' });
    assert.equal(insufficientOnly.total, 1);
    assert.equal(insufficientOnly.rows[0].id, asian12.id);

    const bearishOnly = await repo.list({ direction: 'BEARISH' });
    assert.equal(bearishOnly.total, 1);
    assert.equal(bearishOnly.rows[0].id, london12.id);

    const byDate = await repo.list({
      from: '2026-12-13T00:00:00.000Z',
      to: '2026-12-13T23:59:59.999Z',
    });
    assert.equal(byDate.total, 3);
    assert.deepEqual(
      new Set(byDate.rows.map((row) => row.id)),
      new Set([london13.id, asian13.id, ny13.id]),
    );

    const page1 = await repo.list({ page: 1, limit: 2 });
    const page3 = await repo.list({ page: 3, limit: 2 });
    assert.equal(page1.total, 5);
    assert.equal(page1.rows.length, 2);
    assert.equal(page3.total, 5);
    assert.equal(page3.rows.length, 1);
    const pagedIds = new Set([...page1.rows, ...page3.rows].map((row) => row.id));
    assert.equal(pagedIds.size, 3);

    const empty = await repo.list({ session: 'NEW_YORK', from: '2027-01-01T00:00:00.000Z' });
    assert.equal(empty.total, 0);
    assert.deepEqual(empty.rows, []);
  });
});

test('isole plusieurs sessions et plusieurs dates', async () => {
  await withTransaction(async ({ repo }) => {
    const sessions = ['ASIAN', 'LONDON', 'NEW_YORK'];
    const days = ['2026-12-12', '2026-12-13'];
    const created = [];
    for (const session of sessions) {
      for (const day of days) {
        created.push(await repo.save({ prediction: basePrediction(session, day) }));
      }
    }

    const all = await repo.list({ limit: 100 });
    assert.equal(all.total, 6);

    for (const session of sessions) {
      const latest = await repo.findLatestBySession(session);
      assert.equal(latest.session, session);
      assert.equal(latest.referenceDate, '2026-12-13T12:00:00.000Z');

      const history = await repo.list({ session });
      assert.equal(history.total, 2);
      assert.deepEqual(
        history.rows.map((row) => row.referenceDate),
        ['2026-12-13T12:00:00.000Z', '2026-12-12T12:00:00.000Z'],
      );
    }

    const perDate = await repo.list({
      from: '2026-12-12T00:00:00.000Z',
      to: '2026-12-12T23:59:59.999Z',
    });
    assert.equal(perDate.total, 3);

    const latestAsian = await repo.findLatestBySession('ASIAN');
    assert.equal(latestAsian.id, created[1].id);
  });
});

const NUMERIC_METRIC_FIELDS = [
  'bullishWeight',
  'bearishWeight',
  'neutralWeight',
  'totalWeight',
  'netScore',
  'normalizedScore',
  'agreement',
  'freshness',
  'diversity',
];
const NUMERIC_SQL_FIELDS = [
  'bullish_weight',
  'bearish_weight',
  'neutral_weight',
  'total_weight',
  'net_score',
  'normalized_score',
  'agreement',
  'freshness',
  'diversity',
];
const NON_FINITE_VALUES = [NaN, Infinity, -Infinity];
const NON_FINITE_LITERALS = ['NaN', 'Infinity', '-Infinity'];

test('refuse NaN, Infinity et -Infinity sur tous les champs numériques (repository)', async () => {
  const repo = new MarketPredictionRepository(pool);
  for (const field of NUMERIC_METRIC_FIELDS) {
    for (const value of NON_FINITE_VALUES) {
      const prediction = basePrediction('LONDON', '2026-12-13', {
        metrics: { ...basePrediction().metrics, [field]: value },
      });
      await assert.rejects(
        () => repo.save({ prediction }),
        (error) =>
          error instanceof TypeError && error.message.includes(`metrics.${field}`),
        `metrics.${field} = ${String(value)} doit être refusé`,
      );
    }
  }
});

test('refuse NaN, Infinity et -Infinity via les contraintes SQL', async () => {
  await withTransaction(async ({ repo, client }) => {
    const saved = await repo.save({ prediction: basePrediction() });
    for (const field of NUMERIC_SQL_FIELDS) {
      for (const literal of NON_FINITE_LITERALS) {
        await expectConstraint(
          client,
          `UPDATE market_predictions SET ${field} = '${literal}'::double precision WHERE id = $1`,
          [saved.id],
          '23514',
        );
      }
    }
  });
});

test('une réinsertion avec la même clé ne modifie jamais la prédiction existante', async () => {
  await withTransaction(async ({ repo, client }) => {
    const first = await repo.save({ prediction: basePrediction('LONDON', '2026-12-13') });

    const repeated = await repo.save({
      prediction: basePrediction('LONDON', '2026-12-14', {
        direction: 'BEARISH',
        confidence: 9,
        probabilities: { bullish: 5, bearish: 90, neutral: 5 },
        explanation: 'Tentative de modification de l’instantané.',
        factors: [],
        insufficientReasons: ['Tentative'],
      }),
      config: { tentative: true },
      generatedAt: '2030-01-01T00:00:00.000Z',
      idempotencyKey: first.idempotencyKey,
    });

    assert.deepEqual(repeated, first);
    const stored = await repo.findById(first.id);
    assert.deepEqual(stored, first);
    assert.equal(stored.referenceDate, '2026-12-13T12:00:00.000Z');
    assert.equal(stored.direction, 'BULLISH');
    assert.equal(stored.confidence, 60);
    assert.equal(stored.explanation, first.explanation);
    assert.deepEqual(stored.factors, first.factors);
    assert.deepEqual(stored.config, {});
    assert.equal(await countByKey(client, first.idempotencyKey), 1);
  });
});

async function saveAndCommit(input) {
  const client = await pool.connect();
  const repo = new MarketPredictionRepository({
    query: (text, params) => client.query(text, params),
  });
  try {
    await client.query('BEGIN');
    const saved = await repo.save(input);
    await client.query('COMMIT');
    return saved;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

test('deux insertions concurrentes avec la même clé retournent le même enregistrement', async () => {
  const key = buildPredictionIdempotencyKey({
    engineVersion: 'fundamental-prediction-v1',
    session: 'NEW_YORK',
    referenceDate: '2026-12-13T12:00:00.000Z',
  });
  const inputA = { prediction: basePrediction('NEW_YORK', '2026-12-13') };
  const inputB = {
    prediction: basePrediction('NEW_YORK', '2026-12-13', {
      direction: 'BEARISH',
      confidence: 11,
      probabilities: { bullish: 20, bearish: 70, neutral: 10 },
      explanation: 'Prédiction concurrente B.',
    }),
  };

  try {
    const results = await Promise.all([saveAndCommit(inputA), saveAndCommit(inputB)]);
    assert.equal(results[0].id, results[1].id);
    assert.deepEqual(results[1], results[0]);

    const repo = new MarketPredictionRepository(pool);
    const stored = await repo.findByIdempotencyKey(key);
    assert.deepEqual(stored, results[0]);

    const count = await pool.query(
      'SELECT COUNT(*)::int AS total FROM market_predictions WHERE idempotency_key = $1',
      [key],
    );
    assert.equal(count.rows[0].total, 1);
  } finally {
    await pool
      .query('DELETE FROM market_predictions WHERE idempotency_key = $1', [key])
      .catch(() => undefined);
  }
});
