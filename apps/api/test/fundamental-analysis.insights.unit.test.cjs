const { test } = require('node:test');
const assert = require('node:assert/strict');
const { plainToInstance } = require('class-transformer');
const { validate } = require('class-validator');
const { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } = require('@nestjs/common/constants');

const {
  FundamentalAnalysisController,
} = require('../dist/modules/fundamental-analysis/fundamental-analysis.controller.js');
const {
  FundamentalAnalysisInsightsController,
} = require('../dist/modules/fundamental-analysis/fundamental-analysis-insights.controller.js');
const {
  LatestFundamentalAnalysesQueryDto,
} = require('../dist/modules/fundamental-analysis/dto/latest-analyses-query.dto.js');
const {
  FundamentalAnalysisQueryDto,
} = require('../dist/modules/fundamental-analysis/dto/fundamental-analysis-query.dto.js');
const {
  FundamentalAnalysisService,
} = require('../dist/modules/fundamental-analysis/fundamental-analysis.service.js');

async function validationErrors(Dto, payload) {
  const instance = plainToInstance(Dto, payload, { enableImplicitConversion: true });
  return validate(instance);
}

function createService(overrides = {}) {
  const analyses = {
    getStats: async () => ({
      articles: { eligible: 0, analyzed: 0, withSuccess: 0, notAnalyzed: 0 },
      analyses: {
        total: 0,
        pending: 0,
        running: 0,
        success: 0,
        failed: 0,
        skipped: 0,
        byStatus: { PENDING: 0, RUNNING: 0, SUCCESS: 0, FAILED: 0, SKIPPED: 0 },
      },
      activity: { today: 0, last7Days: 0, last30Days: 0 },
    }),
    getPipelineData: async () => ({
      counts: {
        total: 0,
        pending: 0,
        running: 0,
        success: 0,
        failed: 0,
        skipped: 0,
        byStatus: { PENDING: 0, RUNNING: 0, SUCCESS: 0, FAILED: 0, SKIPPED: 0 },
      },
      pendingQueueSize: 0,
      retryEligibleFailures: 0,
      exhaustedFailures: 0,
      oldestPendingAt: null,
      latestSuccessAt: null,
      latestFailedAt: null,
    }),
    listLatest: async () => ({ rows: [], total: 0 }),
    findLatestByArticleId: async () => null,
    listByArticleId: async () => [],
    getStatusCountsByArticleId: async () => ({
      total: 0,
      pending: 0,
      running: 0,
      success: 0,
      failed: 0,
      skipped: 0,
      byStatus: { PENDING: 0, RUNNING: 0, SUCCESS: 0, FAILED: 0, SKIPPED: 0 },
    }),
    ...overrides.analyses,
  };
  const news = {
    findById: async () => ({ id: 'article-1' }),
    ...overrides.news,
  };
  const ai = { configured: true, analyze: async () => { throw new Error('AI non utilisé'); } };
  const service = new FundamentalAnalysisService(news, analyses, ai, {
    model: 'gemini-insights-test',
    promptVersion: 'fundamental-v1',
    maxAttempts: 3,
    now: () => new Date('2026-12-08T12:00:00.000Z'),
    ...overrides.options,
  });
  return { service, analyses, news, ai };
}

test('DTO : valide les dates, statuts, filtres et bornes de pagination', async () => {
  assert.equal((await validationErrors(LatestFundamentalAnalysesQueryDto, {})).length, 0);
  assert.equal(
    (
      await validationErrors(LatestFundamentalAnalysesQueryDto, {
        page: '2',
        limit: '100',
        from: '2026-12-01',
        to: '2026-12-08T23:59:59.999Z',
        status: 'SUCCESS',
        sentiment: 'POSITIVE',
        goldImpact: 'BULLISH',
        impactLevel: 'HIGH',
        model: 'gemini-test',
        promptVersion: 'fundamental-v1',
      })
    ).length,
    0,
  );
  assert.equal(
    (await validationErrors(LatestFundamentalAnalysesQueryDto, { status: '' })).length,
    0,
  );
  assert.ok((await validationErrors(LatestFundamentalAnalysesQueryDto, { status: 'DONE' })).length);
  assert.ok((await validationErrors(LatestFundamentalAnalysesQueryDto, { sentiment: 'MAYBE' })).length);
  assert.ok((await validationErrors(LatestFundamentalAnalysesQueryDto, { goldImpact: 'UP' })).length);
  assert.ok((await validationErrors(LatestFundamentalAnalysesQueryDto, { impactLevel: 'EXTREME' })).length);
  assert.ok((await validationErrors(LatestFundamentalAnalysesQueryDto, { limit: '101' })).length);
  assert.ok((await validationErrors(LatestFundamentalAnalysesQueryDto, { page: '0' })).length);
  assert.ok((await validationErrors(LatestFundamentalAnalysesQueryDto, { from: '2026-02-30' })).length);
  assert.ok((await validationErrors(LatestFundamentalAnalysesQueryDto, { to: 'not-a-date' })).length);
  assert.ok((await validationErrors(FundamentalAnalysisQueryDto, { model: 'x'.repeat(65) })).length);
  assert.ok(
    (await validationErrors(FundamentalAnalysisQueryDto, { promptVersion: 'x'.repeat(33) })).length,
  );
});

test('service : refuse une plage de dates inversée avant toute requête', async () => {
  let called = false;
  const { service } = createService({
    analyses: {
      getStats: async () => {
        called = true;
        throw new Error('ne doit pas être appelé');
      },
    },
  });

  await assert.rejects(
    () => service.getStats({ from: '2026-12-09T00:00:00.000Z', to: '2026-12-08T00:00:00.000Z' }),
    (error) => error.getStatus?.() === 400,
  );
  assert.equal(called, false);
});

test('service : taux nuls sans analyse et structure de statistiques stable', async () => {
  const { service } = createService();
  const stats = await service.getStats({ model: 'gemini-test' });

  assert.equal(stats.generatedAt, '2026-12-08T12:00:00.000Z');
  assert.deepEqual(stats.filters, {
    from: null,
    to: null,
    model: 'gemini-test',
    promptVersion: null,
  });
  assert.deepEqual(stats.rates, {
    successRate: 0,
    failureRate: 0,
    coverageRate: 0,
    denominator: 'TOTAL_ANALYSES',
  });
  assert.deepEqual(stats.analyses.byStatus, {
    PENDING: 0,
    RUNNING: 0,
    SUCCESS: 0,
    FAILED: 0,
    SKIPPED: 0,
  });
});

test('service : ne prétend pas connaître l’état du worker', async () => {
  const { service } = createService();
  const status = await service.getPipelineStatus();

  assert.equal(status.generatedAt, '2026-12-08T12:00:00.000Z');
  assert.equal(status.worker.state, 'UNAVAILABLE');
  assert.equal(status.worker.enabled, null);
  assert.match(status.worker.reason, /worker/i);
  assert.equal(status.database.pendingQueueSize, 0);
});

test('service : pagination des dernières analyses et absence de champs sensibles', async () => {
  const rows = [
    {
      id: 'analysis-1',
      article: { id: 'article-1', title: 'Gold' },
      status: 'SUCCESS',
    },
  ];
  const { service } = createService({
    analyses: {
      listLatest: async (filters) => {
        assert.deepEqual(filters, {
          from: undefined,
          to: undefined,
          model: 'gemini-test',
          promptVersion: null,
          status: 'SUCCESS',
          sentiment: undefined,
          goldImpact: undefined,
          impactLevel: undefined,
          page: 2,
          limit: 1,
        });
        return { rows, total: 3 };
      },
    },
  });

  const page = await service.listLatest({ model: 'gemini-test', status: 'SUCCESS', page: 2, limit: 1 });
  assert.deepEqual(page.data, rows);
  assert.deepEqual(page.pagination, {
    page: 2,
    limit: 1,
    total: 3,
    totalPages: 3,
    hasNext: true,
    hasPrev: true,
  });
});

test('contrôleurs : expose les nouvelles routes publiques et le statut article', () => {
  assert.equal(
    Reflect.getMetadata(PATH_METADATA, FundamentalAnalysisInsightsController),
    'fundamental-analysis',
  );
  for (const [method, path] of [
    ['stats', 'stats'],
    ['status', 'status'],
    ['latest', 'latest'],
  ]) {
    assert.equal(
      Reflect.getMetadata(PATH_METADATA, FundamentalAnalysisInsightsController.prototype[method]),
      path,
    );
    assert.equal(
      Reflect.getMetadata(METHOD_METADATA, FundamentalAnalysisInsightsController.prototype[method]),
      0,
    );
    assert.equal(
      Reflect.getMetadata(GUARDS_METADATA, FundamentalAnalysisInsightsController.prototype[method]),
      undefined,
    );
  }

  assert.equal(
    Reflect.getMetadata(PATH_METADATA, FundamentalAnalysisController.prototype.analysisStatus),
    ':id/analysis/status',
  );
  assert.equal(
    Reflect.getMetadata(METHOD_METADATA, FundamentalAnalysisController.prototype.analysisStatus),
    0,
  );
  assert.equal(
    Reflect.getMetadata(GUARDS_METADATA, FundamentalAnalysisController.prototype.analysisStatus),
    undefined,
  );
});
