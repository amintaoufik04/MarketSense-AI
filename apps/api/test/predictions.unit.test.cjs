const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { ForbiddenException, UnauthorizedException } = require('@nestjs/common');
const { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } = require('@nestjs/common/constants');
const { plainToInstance } = require('class-transformer');
const { validate } = require('class-validator');

const {
  GeneratePredictionsDto,
} = require('../dist/modules/predictions/dto/generate-predictions.dto.js');
const {
  PredictionsQueryDto,
} = require('../dist/modules/predictions/dto/predictions-query.dto.js');
const {
  PredictionSessionPipe,
} = require('../dist/modules/predictions/prediction-session.pipe.js');
const {
  PredictionsController,
} = require('../dist/modules/predictions/predictions.controller.js');
const {
  PredictionsService,
} = require('../dist/modules/predictions/predictions.service.js');
const {
  buildPredictionIdempotencyKey,
} = require('../dist/modules/predictions/market-prediction.repository.js');
const { JwtAuthGuard } = require('../dist/modules/auth/jwt-auth.guard.js');
const { AdminGuard } = require('../dist/modules/news/guards/admin.guard.js');

const NOW = new Date('2026-12-13T14:30:00.000Z');
const REFERENCE_DAY = '2026-12-13T00:00:00.000Z';

function validationErrors(Dto, payload) {
  const instance = plainToInstance(Dto, payload, { enableImplicitConversion: true });
  return validate(instance);
}

function analysisRow(overrides = {}) {
  return {
    analysisId: randomUUID(),
    newsArticleId: randomUUID(),
    analyzedAt: '2026-12-12T23:00:00.000Z',
    publishedAt: '2026-12-12T22:00:00.000Z',
    category: 'GOLD',
    sentiment: 'POSITIVE',
    goldImpact: 'BULLISH',
    impactLevel: 'HIGH',
    confidence: 90,
    confidenceExplanation: 'Forte confiance.',
    economicExplanation: 'La demande d’or progresse.',
    uncertainty: null,
    keyFactors: [],
    sourceName: 'Source A',
    canonicalUrl: 'https://example.com/gold-a',
    title: 'Gold rises',
    ...overrides,
  };
}

function predictionRecord(overrides = {}) {
  const session = overrides.session ?? 'LONDON';
  const day = '2026-12-13';
  const sessionStart = {
    ASIAN: '2026-12-13T00:00:00.000Z',
    LONDON: '2026-12-13T08:00:00.000Z',
    NEW_YORK: '2026-12-13T13:00:00.000Z',
  }[session];
  const sessionEnd = {
    ASIAN: '2026-12-13T09:00:00.000Z',
    LONDON: '2026-12-13T17:00:00.000Z',
    NEW_YORK: '2026-12-13T22:00:00.000Z',
  }[session];
  return {
    id: randomUUID(),
    session,
    direction: 'BULLISH',
    status: 'GENERATED',
    referenceDate: `${day}T00:00:00.000Z`,
    dataCutoffAt: sessionStart,
    windowStart: sessionStart,
    windowEnd: sessionEnd,
    evidenceCount: 3,
    metrics: {
      bullishWeight: 5,
      bearishWeight: 1,
      neutralWeight: 0,
      totalWeight: 6,
      netScore: 4,
      normalizedScore: 4 / 6,
      agreement: 4 / 5,
      freshness: 0.8,
      diversity: 1,
    },
    confidence: 70,
    probabilities: { bullish: 70, bearish: 15, neutral: 15 },
    factors: [],
    explanation: 'Signal haussier de test.',
    insufficientReasons: [],
    engineVersion: 'fundamental-prediction-v1',
    config: { lookbackHours: 48 },
    idempotencyKey: buildPredictionIdempotencyKey({
      engineVersion: 'fundamental-prediction-v1',
      session,
      referenceDate: REFERENCE_DAY,
    }),
    generatedAt: '2026-12-13T14:30:00.000Z',
    createdAt: '2026-12-13T14:30:00.000Z',
    updatedAt: '2026-12-13T14:30:00.000Z',
    ...overrides,
  };
}

function createRepositories(overrides = {}) {
  const calls = { findSuccessful: [], save: [] };
  const records = new Map();
  const analyses = {
    findSuccessfulPredictionAnalyses: async (input) => {
      calls.findSuccessful.push(input);
      return (
        overrides.analysesRows ?? [
          analysisRow({
            title: 'Gold rises A',
            canonicalUrl: 'https://example.com/gold-a',
            sourceName: 'Source A',
          }),
          analysisRow({
            title: 'Gold rises B',
            canonicalUrl: 'https://example.com/gold-b',
            sourceName: 'Source B',
          }),
          analysisRow({
            title: 'Gold rises C',
            canonicalUrl: 'https://example.com/gold-c',
            sourceName: 'Source C',
          }),
        ]
      );
    },
    ...overrides.analyses,
  };
  const predictions = {
    save: async (input) => {
      calls.save.push(input);
      const key = buildPredictionIdempotencyKey({
        engineVersion: input.prediction.engineVersion,
        session: input.prediction.session,
        referenceDate: input.prediction.referenceDate,
      });
      if (records.has(key)) return records.get(key);
      const record = {
        id: randomUUID(),
        ...input.prediction,
        config: input.config ?? {},
        idempotencyKey: key,
        generatedAt: new Date(input.generatedAt ?? NOW).toISOString(),
        createdAt: new Date(input.generatedAt ?? NOW).toISOString(),
        updatedAt: new Date(input.generatedAt ?? NOW).toISOString(),
      };
      records.set(key, record);
      return record;
    },
    findLatestBySession: async (session) => {
      const rows = [...records.values()]
        .filter((record) => record.session === session)
        .sort((a, b) => b.referenceDate.localeCompare(a.referenceDate));
      return rows[0] ?? null;
    },
    findById: async (id) => [...records.values()].find((record) => record.id === id) ?? null,
    list: async () => ({ rows: [...records.values()], total: records.size, page: 1, limit: 20 }),
    ...overrides.predictions,
  };
  return { analyses, predictions, calls, records };
}

function createService(overrides = {}, repoOverrides = {}) {
  const repos = createRepositories(repoOverrides);
  const service = new PredictionsService(repos.analyses, repos.predictions, {
    now: () => NOW,
    ...overrides,
  });
  return { service, ...repos };
}

function assertNoSensitivePredictionFields(record) {
  for (const key of ['config', 'idempotencyKey', 'createdAt', 'updatedAt']) {
    assert.equal(Object.prototype.hasOwnProperty.call(record, key), false, `${key} ne doit pas être exposé`);
  }
}

test('DTO : valide strictement la génération et les filtres', async () => {
  assert.equal((await validationErrors(GeneratePredictionsDto, {})).length, 0);
  assert.equal(
    (
      await validationErrors(GeneratePredictionsDto, {
        sessions: ['ASIAN', 'LONDON', 'NEW_YORK'],
        referenceDate: '2026-12-13',
      })
    ).length,
    0,
  );
  assert.ok((await validationErrors(GeneratePredictionsDto, { sessions: [] })).length);
  assert.ok(
    (await validationErrors(GeneratePredictionsDto, { sessions: ['LONDON', 'LONDON'] })).length,
  );
  assert.ok((await validationErrors(GeneratePredictionsDto, { sessions: ['SYDNEY'] })).length);
  assert.ok(
    (await validationErrors(GeneratePredictionsDto, { referenceDate: '2026-12-13T00:00:00.000Z' }))
      .length,
  );
  assert.ok((await validationErrors(GeneratePredictionsDto, { referenceDate: '2026-02-30' })).length);
  assert.ok((await validationErrors(GeneratePredictionsDto, { referenceDate: 'not-a-date' })).length);

  assert.equal((await validationErrors(PredictionsQueryDto, {})).length, 0);
  assert.equal(
    (
      await validationErrors(PredictionsQueryDto, {
        session: 'LONDON',
        status: 'GENERATED',
        direction: 'BULLISH',
        from: '2026-12-01',
        to: '2026-12-13',
        page: '2',
        limit: '100',
      })
    ).length,
    0,
  );
  assert.ok((await validationErrors(PredictionsQueryDto, { session: 'SYDNEY' })).length);
  assert.ok((await validationErrors(PredictionsQueryDto, { status: 'DONE' })).length);
  assert.ok((await validationErrors(PredictionsQueryDto, { direction: 'UP' })).length);
  assert.ok((await validationErrors(PredictionsQueryDto, { from: '2026-12-01T00:00:00.000Z' })).length);
  assert.ok((await validationErrors(PredictionsQueryDto, { page: '0' })).length);
  assert.ok((await validationErrors(PredictionsQueryDto, { limit: '101' })).length);
});

test('pipe : normalise et rejette les sessions invalides', () => {
  const pipe = new PredictionSessionPipe();
  assert.equal(pipe.transform('london'), 'LONDON');
  assert.equal(pipe.transform(' NEW_YORK '), 'NEW_YORK');
  assert.throws(() => pipe.transform('SYDNEY'), (error) => error.getStatus() === 400);
  assert.throws(() => pipe.transform(''), (error) => error.getStatus() === 400);
});

test('génère toutes les sessions ouvertes et ne fuit aucun champ technique', async () => {
  const { service, calls, records } = createService();

  const result = await service.generate({ referenceDate: '2026-12-13' });

  assert.equal(result.referenceDate, REFERENCE_DAY);
  assert.deepEqual(
    result.predictions.map((prediction) => prediction.session),
    ['ASIAN', 'LONDON', 'NEW_YORK'],
  );
  assert.deepEqual(calls.findSuccessful, [
    {
      from: '2026-12-11T00:00:00.000Z',
      to: '2026-12-13T13:00:00.000Z',
      limit: 1000,
    },
  ]);
  assert.equal(calls.save.length, 3);
  assert.equal(records.size, 3);
  for (const prediction of result.predictions) {
    assert.equal(prediction.evidenceCount, 3);
    assert.equal(prediction.status, 'GENERATED');
    assertNoSensitivePredictionFields(prediction);
    assert.equal(calls.save.some((call) => call.prediction === prediction), false);
  }
  assert.equal(calls.save[0].config.version, 'fundamental-prediction-v1');
  assert.equal(calls.save[0].generatedAt, NOW);
});

test('rejette une date future, une session future et une session inconnue', async () => {
  const early = createService({ now: () => new Date('2026-12-13T07:00:00.000Z') });
  await assert.rejects(
    () => early.service.generate({ referenceDate: '2026-12-13', sessions: ['LONDON'] }),
    (error) => error.getStatus() === 400,
  );
  await assert.rejects(
    () => early.service.generate({ referenceDate: '2026-12-14' }),
    (error) => error.getStatus() === 400,
  );
  await assert.rejects(
    () => early.service.generate({ sessions: ['SYDNEY'] }),
    (error) => error.getStatus() === 400,
  );

  const opened = await early.service.generate({ referenceDate: '2026-12-13' });
  assert.deepEqual(opened.predictions.map((prediction) => prediction.session), ['ASIAN']);
});

test('une prédiction existante est retournée sans mutation', async () => {
  const existing = predictionRecord({ session: 'LONDON' });
  const { service, calls } = createService(
    {},
    {
      predictions: {
        save: async (input) => {
          calls.save.push(input);
          return existing;
        },
      },
    },
  );

  const first = await service.generate({ referenceDate: '2026-12-13', sessions: ['LONDON'] });
  const second = await service.generate({ referenceDate: '2026-12-13', sessions: ['LONDON'] });

  assert.equal(first.predictions[0].id, existing.id);
  assert.deepEqual(second.predictions[0], first.predictions[0]);
  assert.equal(calls.save.length, 2);
  assertNoSensitivePredictionFields(first.predictions[0]);
});

test('consulte latest, détail, evidence, historique et statut', async () => {
  const london = predictionRecord({ session: 'LONDON' });
  const asian = predictionRecord({ session: 'ASIAN', direction: 'BEARISH' });
  const rows = [london, asian];
  const { service } = createService(
    {},
    {
      predictions: {
        findLatestBySession: async (session) =>
          rows.find((row) => row.session === session) ?? null,
        findById: async (id) => rows.find((row) => row.id === id) ?? null,
        list: async (options) => {
          assert.deepEqual(options, {
            session: 'LONDON',
            status: 'GENERATED',
            direction: 'BULLISH',
            from: new Date('2026-12-01T00:00:00.000Z'),
            to: new Date('2026-12-13T23:59:59.999Z'),
            page: 2,
            limit: 1,
          });
          return { rows: [london], total: 3, page: 2, limit: 1 };
        },
      },
    },
  );

  const latest = await service.getLatest();
  assert.deepEqual(
    latest.data.map((prediction) => prediction.session),
    ['ASIAN', 'LONDON'],
  );

  const one = await service.getLatestBySession('LONDON');
  assert.equal(one.id, london.id);
  assertNoSensitivePredictionFields(one);
  await assert.rejects(
    () => service.getLatestBySession('NEW_YORK'),
    (error) => error.getStatus() === 404,
  );
  await assert.rejects(
    () => service.getLatestBySession('SYDNEY'),
    (error) => error.getStatus() === 400,
  );

  const byId = await service.getById(london.id);
  assert.equal(byId.id, london.id);
  await assert.rejects(() => service.getById(randomUUID()), (error) => error.getStatus() === 404);

  const evidence = await service.getEvidence(london.id);
  assert.equal(evidence.predictionId, london.id);
  assert.equal(evidence.factors.length, 0);
  for (const key of ['config', 'idempotencyKey', 'createdAt', 'updatedAt', 'leaseToken', 'retryAt']) {
    assert.equal(Object.prototype.hasOwnProperty.call(evidence, key), false);
  }
  await assert.rejects(
    () => service.getEvidence(randomUUID()),
    (error) => error.getStatus() === 404,
  );

  const page = await service.list({
    session: 'LONDON',
    status: 'GENERATED',
    direction: 'BULLISH',
    from: '2026-12-01',
    to: '2026-12-13',
    page: 2,
    limit: 1,
  });
  assert.deepEqual(page.pagination, {
    page: 2,
    limit: 1,
    total: 3,
    totalPages: 3,
    hasNext: true,
    hasPrev: true,
  });
  assert.equal(page.data[0].id, london.id);
  assertNoSensitivePredictionFields(page.data[0]);

  const status = await service.getStatus();
  assert.equal(status.engineVersion, 'fundamental-prediction-v1');
  assert.equal(status.automaticGeneration.available, false);
  assert.equal(status.sessions.length, 3);
  assert.equal(status.sessions.every((session) => session.cutoffReached), true);
});

test('contrôleur : routes, méthodes et guards attendus', () => {
  assert.equal(Reflect.getMetadata(PATH_METADATA, PredictionsController), 'predictions');

  const expected = [
    ['generate', 'generate', 1, [JwtAuthGuard, AdminGuard]],
    ['latest', 'latest', 0, [JwtAuthGuard]],
    ['latestBySession', 'latest/:session', 0, [JwtAuthGuard]],
    ['status', 'status', 0, [JwtAuthGuard]],
    ['list', '/', 0, [JwtAuthGuard]],
    ['evidence', ':id/evidence', 0, [JwtAuthGuard]],
    ['byId', ':id', 0, [JwtAuthGuard]],
  ];
  for (const [method, path, httpMethod, guards] of expected) {
    assert.equal(
      Reflect.getMetadata(PATH_METADATA, PredictionsController.prototype[method]),
      path,
    );
    assert.equal(
      Reflect.getMetadata(METHOD_METADATA, PredictionsController.prototype[method]),
      httpMethod,
    );
    assert.deepEqual(
      Reflect.getMetadata(GUARDS_METADATA, PredictionsController.prototype[method]),
      guards,
    );
  }
});

test('JwtAuthGuard et AdminGuard appliquent 401, 403 et les deux rôles de lecture', async () => {
  const request = { headers: { authorization: 'Bearer valid' } };
  const context = { switchToHttp: () => ({ getRequest: () => request }) };
  const jwt = {
    verifyAsync: async (token) => {
      if (token !== 'valid') throw new Error('invalid');
      return { sub: 'user-1', role: 'TRADER' };
    },
  };
  const jwtGuard = new JwtAuthGuard(jwt);
  assert.equal(await jwtGuard.canActivate(context), true);
  assert.equal(request.user.role, 'TRADER');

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
});
