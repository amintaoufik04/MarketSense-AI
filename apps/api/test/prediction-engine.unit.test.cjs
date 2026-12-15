const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  generateSessionPrediction,
  generatePredictions,
} = require('../dist/modules/predictions/prediction-engine.js');
const {
  resolveSessionWindow,
  resolveAllSessionWindows,
} = require('../dist/modules/predictions/prediction-session.js');
const {
  resolvePredictionEngineConfig,
  DEFAULT_PREDICTION_ENGINE_CONFIG,
  PREDICTION_ENGINE_VERSION,
} = require('../dist/modules/predictions/prediction-engine.config.js');

const REFERENCE = '2026-12-13T12:00:00Z';
const LONDON_CUTOFF = '2026-12-13T08:00:00.000Z';

let sequence = 0;

function analysis(overrides = {}) {
  sequence += 1;
  const id = overrides.analysisId ?? `analysis-${sequence}`;
  return {
    analysisId: id,
    newsArticleId: overrides.newsArticleId ?? `article-${id}`,
    analyzedAt: '2026-12-13T06:00:00Z',
    publishedAt: '2026-12-13T05:00:00Z',
    category: 'GOLD',
    sentiment: 'POSITIVE',
    goldImpact: 'BULLISH',
    impactLevel: 'HIGH',
    confidence: 80,
    keyFactors: [],
    economicExplanation: null,
    uncertainty: null,
    sourceName: 'Source A',
    canonicalUrl: null,
    title: `Unique title ${id}`,
    ...overrides,
  };
}

function london(analyses, config) {
  return generateSessionPrediction('LONDON', analyses, { referenceDate: REFERENCE, config });
}

// 1. A clear bullish majority yields a BULLISH direction.
test('bullish dominant evidence yields BULLISH', () => {
  const analyses = [
    analysis({ goldImpact: 'BULLISH' }),
    analysis({ goldImpact: 'BULLISH' }),
    analysis({ goldImpact: 'BULLISH' }),
  ];
  const prediction = london(analyses);

  assert.equal(prediction.session, 'LONDON');
  assert.equal(prediction.status, 'GENERATED');
  assert.equal(prediction.direction, 'BULLISH');
  assert.equal(prediction.evidenceCount, 3);
  assert.equal(prediction.engineVersion, PREDICTION_ENGINE_VERSION);
  assert.ok(prediction.probabilities.bullish > prediction.probabilities.bearish);
  assert.ok(prediction.confidence > 0 && prediction.confidence <= 85);
});

// 2. A clear bearish majority yields a BEARISH direction.
test('bearish dominant evidence yields BEARISH', () => {
  const analyses = [
    analysis({ goldImpact: 'BEARISH' }),
    analysis({ goldImpact: 'BEARISH' }),
    analysis({ goldImpact: 'BEARISH' }),
  ];
  const prediction = london(analyses);

  assert.equal(prediction.status, 'GENERATED');
  assert.equal(prediction.direction, 'BEARISH');
  assert.ok(prediction.probabilities.bearish > prediction.probabilities.bullish);
});

// 3. Balanced evidence yields a NEUTRAL direction (below the threshold).
test('balanced evidence yields NEUTRAL', () => {
  const analyses = [
    analysis({ goldImpact: 'BULLISH' }),
    analysis({ goldImpact: 'BULLISH' }),
    analysis({ goldImpact: 'BEARISH' }),
    analysis({ goldImpact: 'BEARISH' }),
  ];
  const prediction = london(analyses);

  assert.equal(prediction.status, 'GENERATED');
  assert.equal(prediction.direction, 'NEUTRAL');
  assert.ok(Math.abs(prediction.metrics.normalizedScore) < 0.15);
});

// 4. Contradictory signals stay NEUTRAL and report weak agreement.
test('contradictory signals are reported as neutral with low agreement', () => {
  const analyses = [
    analysis({ goldImpact: 'BULLISH', confidence: 90 }),
    analysis({ goldImpact: 'BULLISH', confidence: 90 }),
    analysis({ goldImpact: 'BEARISH', confidence: 90 }),
    analysis({ goldImpact: 'BEARISH', confidence: 90 }),
  ];
  const prediction = london(analyses);

  assert.equal(prediction.status, 'GENERATED');
  assert.equal(prediction.direction, 'NEUTRAL');
  assert.ok(prediction.metrics.bullishWeight > 0);
  assert.ok(prediction.metrics.bearishWeight > 0);
  assert.ok(prediction.metrics.agreement < 0.2);
});

// 5. Below the minimum evidence count no direction is invented.
test('insufficient evidence yields INSUFFICIENT_DATA without direction', () => {
  const prediction = london([analysis({ goldImpact: 'BULLISH' })]);

  assert.equal(prediction.status, 'INSUFFICIENT_DATA');
  assert.equal(prediction.direction, null);
  assert.equal(prediction.confidence, 0);
  assert.equal(prediction.probabilities, null);
  assert.ok(prediction.insufficientReasons.length > 0);
  assert.ok(prediction.evidenceCount < DEFAULT_PREDICTION_ENGINE_CONFIG.minimumEvidence);
});

// 6. Analyses older than the lookback window are excluded.
test('analyses older than the lookback window are excluded', () => {
  const oldEnough = [
    analysis({ analyzedAt: '2026-12-10T08:00:00Z' }),
    analysis({ analyzedAt: '2026-12-10T08:00:00Z' }),
    analysis({ analyzedAt: '2026-12-10T08:00:00Z' }),
  ];
  const prediction = london(oldEnough);

  assert.equal(prediction.evidenceCount, 0);
  assert.equal(prediction.status, 'INSUFFICIENT_DATA');
  assert.equal(prediction.direction, null);
});

// 7. Analyses produced after the session cutoff are excluded (anti look-ahead).
test('analyses after the session cutoff are excluded', () => {
  const analyses = [
    analysis({ analyzedAt: '2026-12-13T09:00:00Z' }),
    analysis({ analyzedAt: '2026-12-13T09:00:00Z' }),
    analysis({ analyzedAt: '2026-12-13T09:00:00Z' }),
    analysis({ analyzedAt: '2026-12-13T06:00:00Z' }),
    analysis({ analyzedAt: '2026-12-13T06:00:00Z' }),
    analysis({ analyzedAt: '2026-12-13T06:00:00Z' }),
  ];
  const prediction = london(analyses);

  assert.equal(prediction.evidenceCount, 3);
  const retainedIds = new Set(prediction.factors.map((factor) => factor.analysisId));
  for (const item of analyses.slice(0, 3)) {
    assert.equal(retainedIds.has(item.analysisId), false);
  }
  for (const item of analyses.slice(3)) {
    assert.equal(retainedIds.has(item.analysisId), true);
  }
});

// 8. Duplicate canonical URLs are collapsed into a single proof.
test('duplicate canonical URLs are de-duplicated', () => {
  const sharedUrl = 'https://example.com/gold-rally?utm_source=newsletter';
  const analyses = [
    analysis({ canonicalUrl: sharedUrl, title: 'Gold rally one' }),
    analysis({ canonicalUrl: 'https://www.example.com/gold-rally/#top', title: 'Gold rally two' }),
    analysis({ canonicalUrl: 'https://example.com/other-1', title: 'Other one' }),
    analysis({ canonicalUrl: 'https://example.com/other-2', title: 'Other two' }),
  ];
  const prediction = london(analyses);

  assert.equal(prediction.evidenceCount, 3);
  assert.equal(prediction.status, 'GENERATED');
});

// 9. Without canonical URLs, near-duplicate titles are merged but distant ones are not.
test('prudent de-duplication without canonical URLs', () => {
  const merged = [
    analysis({ title: 'Gold jumps on Fed pause' }),
    analysis({ title: 'Gold jumps on Fed pause' }),
    analysis({ title: 'Distinct report one' }),
    analysis({ title: 'Distinct report two' }),
  ];
  const mergedPrediction = london(merged);
  assert.equal(mergedPrediction.evidenceCount, 3);

  const distant = [
    analysis({ title: 'Same headline', publishedAt: '2026-12-13T05:00:00Z' }),
    analysis({ title: 'Same headline', publishedAt: '2026-12-14T01:00:00Z' }),
    analysis({ title: 'Distinct distant one' }),
    analysis({ title: 'Distinct distant two' }),
  ];
  const distantPrediction = london(distant);
  assert.equal(distantPrediction.evidenceCount, 4);
});

// 10. Confidence is always bounded by the configured maximum.
test('confidence never exceeds the configured maximum', () => {
  const analyses = Array.from({ length: 20 }, (_, index) =>
    analysis({
      analyzedAt: LONDON_CUTOFF,
      goldImpact: 'BULLISH',
      impactLevel: 'HIGH',
      confidence: 100,
      sourceName: `Source ${index}`,
    }),
  );
  const prediction = london(analyses);

  assert.equal(prediction.status, 'GENERATED');
  assert.equal(prediction.confidence, 85);
  assert.ok(prediction.confidence <= DEFAULT_PREDICTION_ENGINE_CONFIG.maximumConfidence);
  assert.ok(prediction.confidence >= 0);
});

// 11. Sessions are computed independently because of their distinct cutoffs.
test('sessions are computed independently', () => {
  const analyses = [
    analysis({ analyzedAt: '2026-12-13T06:00:00Z' }),
    analysis({ analyzedAt: '2026-12-13T06:00:00Z' }),
    analysis({ analyzedAt: '2026-12-13T06:00:00Z' }),
  ];
  const predictions = generatePredictions(analyses, { referenceDate: REFERENCE });
  const bySession = Object.fromEntries(predictions.map((p) => [p.session, p]));

  assert.equal(bySession.ASIAN.status, 'INSUFFICIENT_DATA');
  assert.equal(bySession.ASIAN.evidenceCount, 0);
  assert.equal(bySession.LONDON.status, 'GENERATED');
  assert.equal(bySession.NEW_YORK.status, 'GENERATED');
  assert.notEqual(bySession.LONDON.dataCutoffAt, bySession.NEW_YORK.dataCutoffAt);
});

// 12. Cutoffs are anchored to the UTC calendar day of the reference date.
test('cutoffs roll over with the UTC date', () => {
  const analyses = [
    analysis({ analyzedAt: '2026-12-13T12:00:00Z' }),
    analysis({ analyzedAt: '2026-12-13T12:00:00Z' }),
    analysis({ analyzedAt: '2026-12-13T12:00:00Z' }),
  ];
  const beforeMidnight = generateSessionPrediction('LONDON', analyses, {
    referenceDate: '2026-12-13T12:00:00Z',
  });
  const afterMidnight = generateSessionPrediction('LONDON', analyses, {
    referenceDate: '2026-12-14T00:30:00Z',
  });

  assert.equal(beforeMidnight.dataCutoffAt, '2026-12-13T08:00:00.000Z');
  assert.equal(afterMidnight.dataCutoffAt, '2026-12-14T08:00:00.000Z');
  assert.equal(beforeMidnight.evidenceCount, 0);
  assert.equal(afterMidnight.evidenceCount, 3);
});

// 13. keyFactors are explanatory only and never double-count the score.
test('keyFactors do not affect the score', () => {
  const base = [
    analysis({ goldImpact: 'BULLISH', confidence: 70 }),
    analysis({ goldImpact: 'BEARISH', confidence: 60 }),
    analysis({ goldImpact: 'BULLISH', confidence: 80 }),
  ];
  const enriched = base.map((item) => ({
    ...item,
    keyFactors: [
      { name: 'Fed dovish', direction: 'BULLISH', explanation: 'Rate cuts expected.' },
      { name: 'Risk-off', direction: 'BULLISH', explanation: 'Safe-haven demand.' },
    ],
  }));

  const withoutFactors = london(base);
  const withFactors = london(enriched);

  assert.deepEqual(withFactors.metrics, withoutFactors.metrics);
  assert.equal(withFactors.direction, withoutFactors.direction);
  assert.equal(withFactors.confidence, withoutFactors.confidence);
  assert.deepEqual(withFactors.probabilities, withoutFactors.probabilities);
});

// 14. Same inputs produce byte-for-byte identical predictions.
test('the engine is deterministic and returns the three sessions in order', () => {
  const analyses = [
    analysis({ goldImpact: 'BULLISH' }),
    analysis({ goldImpact: 'BEARISH' }),
    analysis({ goldImpact: 'BULLISH' }),
    analysis({ goldImpact: 'NEUTRAL' }),
  ];
  const first = generatePredictions(analyses, { referenceDate: REFERENCE });
  const second = generatePredictions(analyses, { referenceDate: REFERENCE });

  assert.deepEqual(second, first);
  assert.deepEqual(
    first.map((prediction) => prediction.session),
    ['ASIAN', 'LONDON', 'NEW_YORK'],
  );
});

// Supporting contract checks for the session helper and config merging.
test('session windows and config resolution follow the documented defaults', () => {
  assert.equal(resolveSessionWindow('LONDON', REFERENCE).dataCutoffAt, LONDON_CUTOFF);

  const windows = resolveAllSessionWindows(REFERENCE);
  assert.deepEqual(
    windows.map((window) => window.session),
    ['ASIAN', 'LONDON', 'NEW_YORK'],
  );
  assert.equal(windows[0].dataCutoffAt, '2026-12-13T00:00:00.000Z');
  assert.equal(windows[2].dataCutoffAt, '2026-12-13T13:00:00.000Z');

  const config = resolvePredictionEngineConfig({
    directionThreshold: 0.2,
    impactWeights: { HIGH: 5 },
  });
  assert.equal(config.directionThreshold, 0.2);
  assert.equal(config.impactWeights.HIGH, 5);
  assert.equal(config.impactWeights.LOW, 1);
  assert.equal(
    DEFAULT_PREDICTION_ENGINE_CONFIG.directionThreshold,
    0.15,
    'overrides must not mutate the defaults',
  );
});
