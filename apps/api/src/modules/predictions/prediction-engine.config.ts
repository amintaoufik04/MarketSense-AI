/**
 * Versioned configuration for the pure fundamental prediction engine.
 *
 * Every tunable parameter lives here so the scoring behaviour can be adjusted
 * without touching the algorithm itself. Changing any value that affects the
 * produced predictions should be paired with a new `PREDICTION_ENGINE_VERSION`.
 */

import {
  DEFAULT_SESSION_WINDOWS,
  SESSION_WINDOW_ORDER,
  type SessionWindowDefinition,
} from './prediction-session';
import type {
  FundamentalImpactLevel,
  PredictionNewsCategory,
  PredictionSession,
} from './types/prediction.types';

export const PREDICTION_ENGINE_VERSION = 'fundamental-prediction-v1';

export type PredictionConfidenceWeights = {
  volume: number;
  agreement: number;
  freshness: number;
  diversity: number;
};

export type PredictionEngineConfig = {
  version: string;
  /** Only analyses produced within this many hours before the cutoff are kept. */
  lookbackHours: number;
  /** Half-life (hours) of the exponential recency decay applied to weights. */
  recencyHalfLifeHours: number;
  /** Minimum number of retained (deduplicated) analyses to emit a direction. */
  minimumEvidence: number;
  /** Minimum cumulative weight to emit a direction. */
  minimumTotalWeight: number;
  /** |normalizedScore| below this value yields a NEUTRAL direction. */
  directionThreshold: number;
  /** Upper bound applied to the reported confidence (never a certainty). */
  maximumConfidence: number;
  /** Evidence count at which the volume component of confidence saturates. */
  saturationEvidenceCount: number;
  /** Max publication-time gap (hours) when de-duplicating without a canonical URL. */
  duplicateTimeWindowHours: number;
  /** Max number of contribution factors surfaced in a prediction. */
  maxFactors: number;
  impactWeights: Record<FundamentalImpactLevel, number>;
  categoryWeights: Record<PredictionSession, Record<PredictionNewsCategory, number>>;
  confidenceWeights: PredictionConfidenceWeights;
  sessionWindows: Record<PredictionSession, SessionWindowDefinition>;
};

export type PartialPredictionEngineConfig = {
  version?: string;
  lookbackHours?: number;
  recencyHalfLifeHours?: number;
  minimumEvidence?: number;
  minimumTotalWeight?: number;
  directionThreshold?: number;
  maximumConfidence?: number;
  saturationEvidenceCount?: number;
  duplicateTimeWindowHours?: number;
  maxFactors?: number;
  impactWeights?: Partial<Record<FundamentalImpactLevel, number>>;
  categoryWeights?: Partial<
    Record<PredictionSession, Partial<Record<PredictionNewsCategory, number>>>
  >;
  confidenceWeights?: Partial<PredictionConfidenceWeights>;
  sessionWindows?: Partial<Record<PredictionSession, Partial<SessionWindowDefinition>>>;
};

export const DEFAULT_PREDICTION_ENGINE_CONFIG: PredictionEngineConfig = {
  version: PREDICTION_ENGINE_VERSION,
  lookbackHours: 48,
  recencyHalfLifeHours: 6,
  minimumEvidence: 3,
  minimumTotalWeight: 1.5,
  directionThreshold: 0.15,
  maximumConfidence: 85,
  saturationEvidenceCount: 8,
  duplicateTimeWindowHours: 12,
  maxFactors: 5,
  impactWeights: {
    LOW: 1,
    MEDIUM: 2,
    HIGH: 3,
  },
  categoryWeights: {
    ASIAN: {
      FED: 0.9,
      INFLATION: 0.9,
      EMPLOYMENT: 0.8,
      USD: 1.0,
      GEOPOLITICS: 1.2,
      GOLD: 1.2,
      ECONOMY: 0.9,
      OTHER: 0.7,
    },
    LONDON: {
      FED: 1.1,
      INFLATION: 1.1,
      EMPLOYMENT: 1.0,
      USD: 1.1,
      GEOPOLITICS: 1.0,
      GOLD: 1.0,
      ECONOMY: 1.0,
      OTHER: 0.8,
    },
    NEW_YORK: {
      FED: 1.3,
      INFLATION: 1.2,
      EMPLOYMENT: 1.1,
      USD: 1.3,
      GEOPOLITICS: 0.9,
      GOLD: 1.0,
      ECONOMY: 1.0,
      OTHER: 0.8,
    },
  },
  confidenceWeights: {
    volume: 0.4,
    agreement: 0.3,
    freshness: 0.15,
    diversity: 0.15,
  },
  sessionWindows: { ...DEFAULT_SESSION_WINDOWS },
};

function applyScalarOverrides(
  target: PredictionEngineConfig,
  overrides: PartialPredictionEngineConfig,
): void {
  const scalarKeys: Array<keyof PredictionEngineConfig> = [
    'version',
    'lookbackHours',
    'recencyHalfLifeHours',
    'minimumEvidence',
    'minimumTotalWeight',
    'directionThreshold',
    'maximumConfidence',
    'saturationEvidenceCount',
    'duplicateTimeWindowHours',
    'maxFactors',
  ];

  for (const key of scalarKeys) {
    const value = overrides[key as keyof PartialPredictionEngineConfig];
    if (value !== undefined) {
      (target as Record<string, unknown>)[key as string] = value;
    }
  }
}

/**
 * Produces a fully resolved, deep-cloned engine configuration.
 *
 * The returned object never shares references with the defaults, so callers can
 * safely mutate it without affecting other predictions.
 */
export function resolvePredictionEngineConfig(
  overrides: PartialPredictionEngineConfig = {},
): PredictionEngineConfig {
  const config: PredictionEngineConfig = {
    ...DEFAULT_PREDICTION_ENGINE_CONFIG,
    impactWeights: { ...DEFAULT_PREDICTION_ENGINE_CONFIG.impactWeights },
    confidenceWeights: { ...DEFAULT_PREDICTION_ENGINE_CONFIG.confidenceWeights },
    categoryWeights: {} as PredictionEngineConfig['categoryWeights'],
    sessionWindows: {} as PredictionEngineConfig['sessionWindows'],
  };

  applyScalarOverrides(config, overrides);

  for (const session of SESSION_WINDOW_ORDER) {
    config.categoryWeights[session] = {
      ...DEFAULT_PREDICTION_ENGINE_CONFIG.categoryWeights[session],
      ...(overrides.categoryWeights?.[session] ?? {}),
    };
    config.sessionWindows[session] = {
      ...DEFAULT_PREDICTION_ENGINE_CONFIG.sessionWindows[session],
      ...(overrides.sessionWindows?.[session] ?? {}),
      session,
    };
  }

  if (overrides.impactWeights) {
    config.impactWeights = {
      ...config.impactWeights,
      ...overrides.impactWeights,
    };
  }

  if (overrides.confidenceWeights) {
    config.confidenceWeights = {
      ...config.confidenceWeights,
      ...overrides.confidenceWeights,
    };
  }

  return config;
}
