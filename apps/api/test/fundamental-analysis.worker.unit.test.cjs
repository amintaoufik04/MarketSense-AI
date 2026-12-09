const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { HttpException } = require('@nestjs/common');

const {
  FundamentalAnalysisWorker,
} = require('../dist/modules/fundamental-analysis/fundamental-analysis.worker.js');
const {
  FUNDAMENTAL_PROMPT_VERSION,
} = require('../dist/modules/fundamental-analysis/fundamental-analysis.service.js');

const MODEL = 'gemini-test-model';
const ARTICLE_ID = randomUUID();
const STARTED_AT = new Date('2026-12-08T10:00:00.000Z');

function articleRecord() {
  return {
    id: ARTICLE_ID,
    provider: 'marketaux',
    externalId: 'article-1',
    title: 'Gold rises after Fed comments',
    description: null,
    summary: 'Gold gains.',
    sourceName: 'Example',
    sourceUrl: 'https://example.com/gold',
    language: 'en',
    publishedAt: '2026-12-08T10:00:00.000Z',
    category: 'MONETARY_POLICY',
  };
}

function analysisRecord(overrides = {}) {
  return {
    id: randomUUID(),
    newsArticleId: ARTICLE_ID,
    status: 'RUNNING',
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
    createdAt: '2026-12-08T10:00:00.000Z',
    updatedAt: '2026-12-08T10:00:00.000Z',
    ...overrides,
  };
}

function createRepo(overrides = {}) {
  const calls = { recover: [], reserve: [] };
  const repo = {
    calls,
    recoverStaleRunning: async (input) => {
      calls.recover.push(input);
      return [];
    },
    reserveArticlesForAnalysis: async (input) => {
      calls.reserve.push(input);
      return [];
    },
    ...overrides,
  };
  return repo;
}

function createAnalysisService(overrides = {}) {
  const calls = { processed: [] };
  const service = {
    calls,
    configured: true,
    modelName: MODEL,
    activePromptVersion: FUNDAMENTAL_PROMPT_VERSION,
    maxAttempts: 3,
    leaseMs: 300_000,
    processReservedAnalysis: async (analysis, article) => {
      calls.processed.push({ analysis, article });
      return analysisRecord({ id: analysis.id, status: 'SUCCESS' });
    },
    ...overrides,
  };
  return service;
}

function createWorker(options = {}, dependencies = {}) {
  const repo = dependencies.repo ?? createRepo();
  const service = dependencies.service ?? createAnalysisService();
  const migrations = dependencies.migrations ?? { run: async () => undefined };
  const worker = new FundamentalAnalysisWorker(repo, service, migrations, {
    model: MODEL,
    promptVersion: FUNDAMENTAL_PROMPT_VERSION,
    startedAt: STARTED_AT,
    pollIntervalSeconds: 60,
    batchSize: 10,
    concurrency: 2,
    backfillEnabled: false,
    leaseMs: 300_000,
    ...options,
  });
  return { worker, repo, service };
}

test('le worker réserve et analyse automatiquement un nouvel article', async () => {
  const analysis = analysisRecord();
  const article = articleRecord();
  let served = false;
  const repo = createRepo({
    reserveArticlesForAnalysis: async (input) => {
      repo.calls.reserve.push(input);
      if (served) return [];
      served = true;
      return [{ analysis, article }];
    },
  });
  const service = createAnalysisService();
  const { worker } = createWorker({}, { repo, service });

  const batch = await worker.runBatch('STARTUP');

  assert.equal(batch.claimed, 1);
  assert.equal(batch.success, 1);
  assert.equal(batch.failed, 0);
  assert.equal(service.calls.processed.length, 1);
  assert.equal(service.calls.processed[0].analysis.id, analysis.id);
  assert.equal(repo.calls.recover[0].model, MODEL);
  assert.equal(repo.calls.reserve[0].limit, 2);
  assert.equal(repo.calls.reserve[0].maxAttempts, 3);
  assert.equal(repo.calls.reserve[0].createdAfter.toISOString(), STARTED_AT.toISOString());
  assert.ok(repo.calls.reserve[0].retryableErrorCodes.includes('TIMEOUT'));
  assert.ok(repo.calls.reserve[0].retryableErrorCodes.includes('RATE_LIMITED'));
  assert.ok(!repo.calls.reserve[0].retryableErrorCodes.includes('AUTH_ERROR'));
});

test('le worker ignore les articles déjà SUCCESS', async () => {
  const repo = createRepo();
  const service = createAnalysisService();
  const { worker } = createWorker({}, { repo, service });

  const batch = await worker.runBatch('SCHEDULED');

  assert.equal(batch.claimed, 0);
  assert.equal(batch.success, 0);
  assert.equal(service.calls.processed.length, 0);
});

test('le backfill est désactivé par défaut et limité quand activé', async () => {
  const disabledRepo = createRepo();
  const disabled = createWorker({ startupLookbackMs: 0 }, { repo: disabledRepo });
  await disabled.worker.runBatch('SCHEDULED');
  assert.equal(
    disabledRepo.calls.reserve[0].createdAfter.toISOString(),
    STARTED_AT.toISOString(),
  );

  const enabledRepo = createRepo();
  const enabled = createWorker(
    { backfillEnabled: true, batchSize: 2, startupLookbackMs: 0 },
    { repo: enabledRepo },
  );
  await enabled.worker.runBatch('SCHEDULED');
  assert.equal(enabledRepo.calls.reserve[0].createdAfter, null);
  assert.equal(enabledRepo.calls.reserve[0].limit, 2);
  assert.equal(enabled.worker.getStatus().backfillEnabled, true);
});

test('le worker borne la configuration et expose les valeurs effectives', () => {
  const previous = {
    poll: process.env.ANALYSIS_POLL_INTERVAL_SECONDS,
    batch: process.env.ANALYSIS_BATCH_SIZE,
    concurrency: process.env.ANALYSIS_CONCURRENCY,
    backfill: process.env.ANALYSIS_BACKFILL_ENABLED,
  };
  process.env.ANALYSIS_POLL_INTERVAL_SECONDS = '1';
  process.env.ANALYSIS_BATCH_SIZE = '999';
  process.env.ANALYSIS_CONCURRENCY = '999';
  process.env.ANALYSIS_BACKFILL_ENABLED = 'true';

  try {
    const { worker } = createWorker({
      pollIntervalSeconds: undefined,
      batchSize: undefined,
      concurrency: undefined,
      backfillEnabled: undefined,
    });
    const status = worker.getStatus();
    assert.equal(status.pollIntervalSeconds, 5);
    assert.equal(status.batchSize, 50);
    assert.equal(status.concurrency, 10);
    assert.equal(status.backfillEnabled, true);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      const name =
        key === 'poll'
          ? 'ANALYSIS_POLL_INTERVAL_SECONDS'
          : key === 'batch'
            ? 'ANALYSIS_BATCH_SIZE'
            : key === 'concurrency'
              ? 'ANALYSIS_CONCURRENCY'
              : 'ANALYSIS_BACKFILL_ENABLED';
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test('le worker récupère les RUNNING abandonnés avant de réserver', async () => {
  const recovered = analysisRecord({ status: 'FAILED', errorCode: 'ABANDONED' });
  const repo = createRepo({
    recoverStaleRunning: async (input) => {
      repo.calls.recover.push(input);
      return [recovered];
    },
  });
  const { worker } = createWorker({}, { repo });

  const batch = await worker.runBatch('SCHEDULED');

  assert.equal(batch.recovered, 1);
  assert.equal(repo.calls.recover[0].staleAfterMs, 300_000);
  assert.equal(repo.calls.reserve.length, 1);
});

test('le worker ne lance qu’un seul batch à la fois', async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const repo = createRepo({
    reserveArticlesForAnalysis: async (input) => {
      repo.calls.reserve.push(input);
      await gate;
      return [];
    },
  });
  const { worker } = createWorker({}, { repo });

  const first = worker.runBatch('SCHEDULED');
  const second = worker.runBatch('STARTUP');

  release();
  const [firstBatch, secondBatch] = await Promise.all([first, second]);
  assert.equal(firstBatch.claimed, secondBatch.claimed);
  assert.equal(repo.calls.reserve.length, 1);
});

test('le worker attend le batch en cours lors de l’arrêt', async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let signalStarted;
  const started = new Promise((resolve) => {
    signalStarted = resolve;
  });
  const repo = createRepo({
    reserveArticlesForAnalysis: async (input) => {
      repo.calls.reserve.push(input);
      return [{ analysis: analysisRecord(), article: articleRecord() }];
    },
  });
  const service = createAnalysisService({
    processReservedAnalysis: async () => {
      signalStarted();
      await gate;
      return analysisRecord({ status: 'SUCCESS' });
    },
  });
  const { worker } = createWorker({}, { repo, service });

  const running = worker.runBatch('SCHEDULED');
  await started;
  let stopped = false;
  const stopping = worker.onModuleDestroy().then(() => {
    stopped = true;
  });

  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(stopped, false);
  release();
  await running;
  await stopping;
  assert.equal(stopped, true);
});

test('le worker respecte la concurrence configurée', async () => {
  let active = 0;
  let maxActive = 0;
  const queue = Array.from({ length: 4 }, () => ({
    analysis: analysisRecord(),
    article: articleRecord(),
  }));
  const repo = createRepo({
    reserveArticlesForAnalysis: async (input) => {
      repo.calls.reserve.push(input);
      return queue.splice(0, input.limit);
    },
  });
  const service = createAnalysisService({
    processReservedAnalysis: async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active -= 1;
      return analysisRecord({ status: 'SUCCESS' });
    },
  });
  const { worker } = createWorker({ concurrency: 2 }, { repo, service });

  const batch = await worker.runBatch('SCHEDULED');

  assert.equal(batch.claimed, 4);
  assert.equal(batch.success, 4);
  assert.equal(maxActive, 2);
  assert.deepEqual(
    repo.calls.reserve.map((input) => input.limit),
    [2, 2, 2],
  );
});

test('le worker compte les échecs sans interrompre le batch', async () => {
  const queue = Array.from({ length: 2 }, () => ({
    analysis: analysisRecord(),
    article: articleRecord(),
  }));
  const repo = createRepo({
    reserveArticlesForAnalysis: async (input) => {
      repo.calls.reserve.push(input);
      return queue.splice(0, input.limit);
    },
  });
  let count = 0;
  const service = createAnalysisService({
    processReservedAnalysis: async () => {
      count += 1;
      if (count === 1) {
        throw new HttpException(
          { status: 'FAILED', errorCode: 'TIMEOUT', message: 'Délai dépassé.' },
          504,
        );
      }
      return analysisRecord({ status: 'SUCCESS' });
    },
  });
  const { worker } = createWorker({ concurrency: 1 }, { repo, service });

  const batch = await worker.runBatch('SCHEDULED');

  assert.equal(batch.claimed, 2);
  assert.equal(batch.success, 1);
  assert.equal(batch.failed, 1);
  assert.equal(batch.errorCodes.TIMEOUT, 1);
  assert.equal(batch.skipped, 0);
});
