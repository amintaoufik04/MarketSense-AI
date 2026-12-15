/**
 * Persistence contract for stored XAUUSD fundamental predictions.
 *
 * These types describe the `market_predictions` table (migration 005). They are
 * deliberately independent from Nest/HTTP: only the persistence layer depends
 * on them. The pure engine remains the source of truth for the computed values.
 */

import type {
  FundamentalPrediction,
  PredictionContributionFactor,
  PredictionDirection,
  PredictionMetrics,
  PredictionProbabilities,
  PredictionSession,
} from './prediction.types';

export const MARKET_PREDICTION_STATUSES = [
  'GENERATED',
  'INSUFFICIENT_DATA',
  'SUPERSEDED',
] as const;
export type MarketPredictionStatus = (typeof MARKET_PREDICTION_STATUSES)[number];

/** A stored prediction, mapped back to camelCase domain fields. */
export type MarketPredictionRecord = {
  id: string;
  session: PredictionSession;
  direction: PredictionDirection | null;
  status: MarketPredictionStatus;
  referenceDate: string;
  dataCutoffAt: string;
  windowStart: string;
  windowEnd: string;
  evidenceCount: number;
  metrics: PredictionMetrics;
  confidence: number;
  probabilities: PredictionProbabilities | null;
  factors: PredictionContributionFactor[];
  explanation: string;
  insufficientReasons: string[];
  engineVersion: string;
  config: Record<string, unknown>;
  idempotencyKey: string;
  generatedAt: string;
  createdAt: string;
  updatedAt: string;
};

/**
 * Persistence request: the engine output plus the configuration snapshot that
 * produced it. An explicit `idempotencyKey` may be provided; otherwise it is
 * derived deterministically from engine version, session and reference date.
 */
export type SaveMarketPredictionInput = {
  prediction: FundamentalPrediction;
  config?: Record<string, unknown>;
  idempotencyKey?: string;
  generatedAt?: Date | string;
};

export type MarketPredictionListOptions = {
  session?: PredictionSession;
  status?: MarketPredictionStatus;
  direction?: PredictionDirection;
  /** Inclusive lower bound applied to `reference_date`. */
  from?: Date | string;
  /** Inclusive upper bound applied to `reference_date`. */
  to?: Date | string;
  page?: number;
  limit?: number;
};

export type MarketPredictionPage = {
  rows: MarketPredictionRecord[];
  total: number;
  page: number;
  limit: number;
};
