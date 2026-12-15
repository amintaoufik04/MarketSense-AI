/**
 * Pure fundamental prediction engine for XAUUSD.
 *
 * This module contains NO I/O: it never touches PostgreSQL, HTTP, Gemini, Nest
 * or any clock. It is a deterministic function of the analyses it is given plus
 * the reference date, which makes it trivially testable and reproducible.
 *
 * Important modelling decisions:
 * - Only `goldImpact` is a directional scalar signal. `keyFactors` are never
 *   summed into the score; they are explanatory metadata.
 * - The data cutoff of a session is its opening time. Analyses produced after
 *   that cutoff are excluded to avoid look-ahead bias.
 * - Confidence and probabilities are descriptive summaries of the collected
 *   evidence, never a validated probability of a correct prediction.
 */

import {
  SESSION_WINDOW_ORDER,
  resolveSessionWindow,
  type ResolvedSessionWindow,
} from './prediction-session';
import {
  resolvePredictionEngineConfig,
  type PredictionEngineConfig,
  type PartialPredictionEngineConfig,
} from './prediction-engine.config';
import type {
  FundamentalPredictionInput,
  FundamentalPrediction,
  PredictionContributionFactor,
  PredictionDirection,
  PredictionMetrics,
  PredictionProbabilities,
  PredictionSession,
  PredictionStatus,
} from './types/prediction.types';

const MS_PER_HOUR = 3_600_000;
const TRACKING_PARAMS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'gclid',
  'fbclid',
  'ref',
  'source',
];

export type GenerateSessionPredictionOptions = {
  referenceDate: Date | string;
  config?: PartialPredictionEngineConfig;
};

export type GeneratePredictionsOptions = GenerateSessionPredictionOptions;

type ScoredEvidence = {
  input: FundamentalPredictionInput;
  analyzedAtMs: number;
  publishedAtMs: number;
  recency: number;
  weight: number;
  contribution: number;
  sourceKey: string;
};

function parseReferenceDate(value: Date | string): number {
  const millis = value instanceof Date ? value.getTime() : Date.parse(value);
  if (!Number.isFinite(millis)) {
    throw new TypeError('referenceDate must be a valid Date or ISO-8601 string');
  }
  return millis;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

function normalizeCanonicalUrl(url: string | null | undefined): string | null {
  if (typeof url !== 'string') {
    return null;
  }
  const trimmed = url.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    parsed.hash = '';
    for (const param of TRACKING_PARAMS) {
      parsed.searchParams.delete(param);
    }
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    const path = parsed.pathname.replace(/\/+$/, '');
    const search = parsed.searchParams.toString();
    return `${host}${path}${search ? `?${search}` : ''}`;
  } catch {
    return trimmed.toLowerCase().replace(/#.*$/, '').replace(/\/+$/, '');
  }
}

function normalizeTitle(title: string | null | undefined): string {
  if (typeof title !== 'string') {
    return '';
  }
  return title
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function signForImpact(goldImpact: FundamentalPredictionInput['goldImpact']): number {
  if (goldImpact === 'BULLISH') {
    return 1;
  }
  if (goldImpact === 'BEARISH') {
    return -1;
  }
  return 0;
}

function sourceKeyFor(input: FundamentalPredictionInput): string {
  const name = typeof input.sourceName === 'string' ? input.sourceName.trim().toLowerCase() : '';
  return name ? `source:${name}` : `unknown:${input.analysisId}`;
}

function buildScoredEvidence(
  session: PredictionSession,
  analyses: readonly FundamentalPredictionInput[],
  window: ResolvedSessionWindow,
  config: PredictionEngineConfig,
): ScoredEvidence[] {
  const cutoffMs = Date.parse(window.dataCutoffAt);
  const lowerBoundMs = cutoffMs - Math.max(0, config.lookbackHours) * MS_PER_HOUR;
  const halfLifeHours = config.recencyHalfLifeHours > 0 ? config.recencyHalfLifeHours : 1;
  const categoryWeights = config.categoryWeights[session] ?? {};

  const scored: ScoredEvidence[] = [];

  for (const input of analyses) {
    if (!input || !input.analysisId) {
      continue;
    }

    const analyzedAtMs = Date.parse(input.analyzedAt);
    if (!Number.isFinite(analyzedAtMs)) {
      continue;
    }
    if (analyzedAtMs > cutoffMs || analyzedAtMs < lowerBoundMs) {
      continue;
    }

    const impactWeight = config.impactWeights[input.impactLevel] ?? 1;
    const categoryWeight = categoryWeights[input.category] ?? 1;
    const confidenceFactor = clamp(input.confidence, 0, 100) / 100;
    const ageHours = Math.max(0, (cutoffMs - analyzedAtMs) / MS_PER_HOUR);
    const recency = Math.pow(0.5, ageHours / halfLifeHours);
    const weight = recency * impactWeight * categoryWeight * confidenceFactor;
    const contribution = weight * signForImpact(input.goldImpact);

    scored.push({
      input,
      analyzedAtMs,
      publishedAtMs: Date.parse(input.publishedAt),
      recency,
      weight,
      contribution,
      sourceKey: sourceKeyFor(input),
    });
  }

  return scored;
}

function compareForRepresentative(a: ScoredEvidence, b: ScoredEvidence): number {
  if (b.weight !== a.weight) {
    return b.weight - a.weight;
  }
  const aConfidence = Number.isFinite(a.input.confidence) ? a.input.confidence : 0;
  const bConfidence = Number.isFinite(b.input.confidence) ? b.input.confidence : 0;
  if (bConfidence !== aConfidence) {
    return bConfidence - aConfidence;
  }
  if (b.analyzedAtMs !== a.analyzedAtMs) {
    return b.analyzedAtMs - a.analyzedAtMs;
  }
  return String(a.input.analysisId).localeCompare(String(b.input.analysisId));
}

function deduplicateEvidence(
  evidences: ScoredEvidence[],
  config: PredictionEngineConfig,
): ScoredEvidence[] {
  if (evidences.length <= 1) {
    return evidences.slice();
  }

  const parent = evidences.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) {
      root = parent[root];
    }
    while (parent[index] !== root) {
      const next = parent[index];
      parent[index] = root;
      index = next;
    }
    return root;
  };
  const union = (a: number, b: number): void => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) {
      parent[rootB] = rootA;
    }
  };

  const canonicalIndex = new Map<string, number>();
  evidences.forEach((evidence, index) => {
    const canonical = normalizeCanonicalUrl(evidence.input.canonicalUrl);
    if (!canonical) {
      return;
    }
    const existing = canonicalIndex.get(canonical);
    if (existing === undefined) {
      canonicalIndex.set(canonical, index);
    } else {
      union(existing, index);
    }
  });

  const duplicateWindowMs = Math.max(0, config.duplicateTimeWindowHours) * MS_PER_HOUR;

  for (let i = 0; i < evidences.length; i += 1) {
    for (let j = i + 1; j < evidences.length; j += 1) {
      if (find(i) === find(j)) {
        continue;
      }
      const a = evidences[i];
      const b = evidences[j];
      if (a.input.category !== b.input.category) {
        continue;
      }
      if (!Number.isFinite(a.publishedAtMs) || !Number.isFinite(b.publishedAtMs)) {
        continue;
      }
      if (Math.abs(a.publishedAtMs - b.publishedAtMs) > duplicateWindowMs) {
        continue;
      }
      const titleA = normalizeTitle(a.input.title);
      if (!titleA || titleA !== normalizeTitle(b.input.title)) {
        continue;
      }
      const canonicalA = normalizeCanonicalUrl(a.input.canonicalUrl);
      const canonicalB = normalizeCanonicalUrl(b.input.canonicalUrl);
      if (canonicalA && canonicalB && canonicalA !== canonicalB) {
        continue;
      }
      union(i, j);
    }
  }

  const groups = new Map<number, ScoredEvidence[]>();
  evidences.forEach((evidence, index) => {
    const root = find(index);
    const group = groups.get(root);
    if (group) {
      group.push(evidence);
    } else {
      groups.set(root, [evidence]);
    }
  });

  const representatives: ScoredEvidence[] = [];
  for (const group of groups.values()) {
    representatives.push(group.slice().sort(compareForRepresentative)[0]);
  }
  return representatives;
}

function computeMetrics(representatives: ScoredEvidence[]): PredictionMetrics {
  let bullishWeight = 0;
  let bearishWeight = 0;
  let neutralWeight = 0;
  let recencySum = 0;
  const sources = new Set<string>();

  for (const evidence of representatives) {
    if (evidence.input.goldImpact === 'BULLISH') {
      bullishWeight += evidence.weight;
    } else if (evidence.input.goldImpact === 'BEARISH') {
      bearishWeight += evidence.weight;
    } else {
      neutralWeight += evidence.weight;
    }
    recencySum += evidence.recency;
    sources.add(evidence.sourceKey);
  }

  const totalWeight = bullishWeight + bearishWeight + neutralWeight;
  const netScore = bullishWeight - bearishWeight;
  const directionalWeight = bullishWeight + bearishWeight;

  return {
    bullishWeight,
    bearishWeight,
    neutralWeight,
    totalWeight,
    netScore,
    normalizedScore: totalWeight > 0 ? netScore / totalWeight : 0,
    agreement: directionalWeight > 0 ? Math.abs(netScore) / directionalWeight : 0,
    freshness: representatives.length > 0 ? recencySum / representatives.length : 0,
    diversity:
      representatives.length > 0
        ? Math.min(1, sources.size / representatives.length)
        : 0,
  };
}

function resolveDirection(
  normalizedScore: number,
  directionThreshold: number,
): PredictionDirection {
  if (normalizedScore >= directionThreshold) {
    return 'BULLISH';
  }
  if (normalizedScore <= -directionThreshold) {
    return 'BEARISH';
  }
  return 'NEUTRAL';
}

function computeConfidence(
  evidenceCount: number,
  metrics: PredictionMetrics,
  config: PredictionEngineConfig,
): number {
  const volume =
    config.saturationEvidenceCount > 0
      ? Math.min(1, evidenceCount / config.saturationEvidenceCount)
      : evidenceCount > 0
        ? 1
        : 0;
  const weights = config.confidenceWeights;
  const score =
    volume * weights.volume +
    metrics.agreement * weights.agreement +
    metrics.freshness * weights.freshness +
    metrics.diversity * weights.diversity;
  return clamp(Math.round(100 * score), 0, config.maximumConfidence);
}

function computeProbabilities(metrics: PredictionMetrics): PredictionProbabilities {
  if (metrics.totalWeight <= 0) {
    return { bullish: 0, bearish: 0, neutral: 100 };
  }
  const bullish = Math.floor((metrics.bullishWeight / metrics.totalWeight) * 100);
  const bearish = Math.floor((metrics.bearishWeight / metrics.totalWeight) * 100);
  const neutral = Math.max(0, 100 - bullish - bearish);
  return { bullish, bearish, neutral };
}

function buildFactors(
  representatives: ScoredEvidence[],
  config: PredictionEngineConfig,
): PredictionContributionFactor[] {
  const sorted = representatives.slice().sort((a, b) => {
    const byContribution = Math.abs(b.contribution) - Math.abs(a.contribution);
    if (byContribution !== 0) {
      return byContribution;
    }
    if (b.weight !== a.weight) {
      return b.weight - a.weight;
    }
    if (b.analyzedAtMs !== a.analyzedAtMs) {
      return b.analyzedAtMs - a.analyzedAtMs;
    }
    return String(a.input.analysisId).localeCompare(String(b.input.analysisId));
  });

  const limit = Math.max(0, config.maxFactors);
  return sorted.slice(0, limit).map((evidence) => ({
    analysisId: evidence.input.analysisId,
    newsArticleId: evidence.input.newsArticleId,
    category: evidence.input.category,
    goldImpact: evidence.input.goldImpact,
    impactLevel: evidence.input.impactLevel,
    confidence: evidence.input.confidence,
    weight: evidence.weight,
    contribution: evidence.contribution,
    publishedAt: evidence.input.publishedAt,
    sourceName: evidence.input.sourceName ?? null,
  }));
}

function directionLabel(direction: PredictionDirection): string {
  if (direction === 'BULLISH') {
    return 'haussier (BULLISH)';
  }
  if (direction === 'BEARISH') {
    return 'baissier (BEARISH)';
  }
  return 'neutre (NEUTRAL)';
}

function buildExplanation(params: {
  session: PredictionSession;
  status: PredictionStatus;
  direction: PredictionDirection | null;
  evidenceCount: number;
  metrics: PredictionMetrics;
  confidence: number;
  config: PredictionEngineConfig;
  insufficientReasons: string[];
}): string {
  const { session, status, direction, evidenceCount, metrics, confidence, config } = params;

  if (status === 'INSUFFICIENT_DATA') {
    return [
      `Session ${session} : données fondamentales insuffisantes pour produire une direction fiable.`,
      ...params.insufficientReasons,
    ].join(' ');
  }

  const scorePercent = (metrics.normalizedScore * 100).toFixed(1);
  const parts = [
    `Session ${session} : signal ${directionLabel(direction as PredictionDirection)} pour l'or (XAUUSD)`,
    `fondé sur ${evidenceCount} analyse(s) fondamentale(s) dédupliquée(s).`,
    `Score normalisé ${scorePercent}%, poids cumulé ${metrics.totalWeight.toFixed(2)},`,
    `accord ${(metrics.agreement * 100).toFixed(0)}%,`,
    `fraîcheur ${(metrics.freshness * 100).toFixed(0)}%,`,
    `diversité ${(metrics.diversity * 100).toFixed(0)}%.`,
    `Confiance descriptive ${confidence}/100 (plafonnée, non probabiliste).`,
  ];

  if (direction === 'NEUTRAL') {
    parts.push(
      `Le score normalisé reste sous le seuil de ${(config.directionThreshold * 100).toFixed(0)}%.`,
    );
  }

  return parts.join(' ');
}

function generateWithConfig(
  session: PredictionSession,
  analyses: readonly FundamentalPredictionInput[] | null | undefined,
  referenceDate: Date | string,
  window: ResolvedSessionWindow,
  config: PredictionEngineConfig,
): FundamentalPrediction {
  const referenceIso = new Date(parseReferenceDate(referenceDate)).toISOString();
  const inputs = Array.isArray(analyses) ? analyses : [];

  const scored = buildScoredEvidence(session, inputs, window, config);
  const representatives = deduplicateEvidence(scored, config);
  const metrics = computeMetrics(representatives);
  const evidenceCount = representatives.length;

  const insufficientReasons: string[] = [];
  const belowMinimumEvidence = evidenceCount < config.minimumEvidence;
  const belowMinimumWeight = metrics.totalWeight < config.minimumTotalWeight;

  if (belowMinimumEvidence) {
    insufficientReasons.push(
      `Analyses retenues insuffisantes : ${evidenceCount} pour un minimum de ${config.minimumEvidence}.`,
    );
  }
  if (belowMinimumWeight) {
    insufficientReasons.push(
      `Poids cumulé insuffisant : ${metrics.totalWeight.toFixed(2)} pour un minimum de ${config.minimumTotalWeight.toFixed(2)}.`,
    );
  }

  const status: PredictionStatus =
    belowMinimumEvidence || belowMinimumWeight ? 'INSUFFICIENT_DATA' : 'GENERATED';

  let direction: PredictionDirection | null = null;
  let confidence = 0;
  let probabilities: PredictionProbabilities | null = null;

  if (status === 'GENERATED') {
    direction = resolveDirection(metrics.normalizedScore, config.directionThreshold);
    confidence = computeConfidence(evidenceCount, metrics, config);
    probabilities = computeProbabilities(metrics);
  }

  return {
    engineVersion: config.version,
    session,
    status,
    direction,
    confidence,
    probabilities,
    evidenceCount,
    metrics,
    explanation: buildExplanation({
      session,
      status,
      direction,
      evidenceCount,
      metrics,
      confidence,
      config,
      insufficientReasons,
    }),
    factors: buildFactors(representatives, config),
    insufficientReasons,
    referenceDate: referenceIso,
    dataCutoffAt: window.dataCutoffAt,
    windowStart: window.windowStart,
    windowEnd: window.windowEnd,
  };
}

export function generateSessionPrediction(
  session: PredictionSession,
  analyses: readonly FundamentalPredictionInput[] | null | undefined,
  options: GenerateSessionPredictionOptions,
): FundamentalPrediction {
  if (!SESSION_WINDOW_ORDER.includes(session)) {
    throw new TypeError(`Unknown prediction session: ${session}`);
  }
  if (!options || options.referenceDate === undefined) {
    throw new TypeError('referenceDate is required');
  }

  const config = resolvePredictionEngineConfig(options.config);
  const window = resolveSessionWindow(
    session,
    options.referenceDate,
    config.sessionWindows[session],
  );

  return generateWithConfig(session, analyses, options.referenceDate, window, config);
}

export function generatePredictions(
  analyses: readonly FundamentalPredictionInput[] | null | undefined,
  options: GeneratePredictionsOptions,
): FundamentalPrediction[] {
  if (!options || options.referenceDate === undefined) {
    throw new TypeError('referenceDate is required');
  }

  const config = resolvePredictionEngineConfig(options.config);
  const inputs = Array.isArray(analyses) ? analyses : [];

  return SESSION_WINDOW_ORDER.map((session) => {
    const window = resolveSessionWindow(
      session,
      options.referenceDate,
      config.sessionWindows[session],
    );
    return generateWithConfig(session, inputs, options.referenceDate, window, config);
  });
}
