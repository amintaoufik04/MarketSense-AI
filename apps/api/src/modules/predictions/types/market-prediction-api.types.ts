import type {
  MarketPredictionRecord,
  MarketPredictionStatus,
} from './market-prediction.types';
import type {
  PredictionContributionFactor,
  PredictionDirection,
  PredictionMetrics,
  PredictionProbabilities,
  PredictionSession,
} from './prediction.types';

export type PublicMarketPrediction = Omit<
  MarketPredictionRecord,
  'config' | 'idempotencyKey' | 'createdAt' | 'updatedAt'
>;

export type GeneratePredictionsResult = {
  generatedAt: string;
  referenceDate: string;
  predictions: PublicMarketPrediction[];
};

export type LatestPredictionsResult = {
  generatedAt: string;
  data: PublicMarketPrediction[];
};

export type PredictionListResult = {
  data: PublicMarketPrediction[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
};

export type PredictionEvidence = {
  predictionId: string;
  engineVersion: string;
  session: PredictionSession;
  status: MarketPredictionStatus;
  direction: PredictionDirection | null;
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
  generatedAt: string;
};

export type PredictionStatusSession = {
  session: PredictionSession;
  windowStart: string;
  windowEnd: string;
  dataCutoffAt: string;
  cutoffReached: boolean;
  latestPrediction: PublicMarketPrediction | null;
};

export type PredictionsStatus = {
  generatedAt: string;
  engineVersion: string;
  automaticGeneration: {
    available: boolean;
    reason: string;
    enabled?: boolean;
    pollIntervalSeconds?: number;
    startupDelaySeconds?: number;
    cutoffGraceSeconds?: number;
    catchupDays?: number;
    lastBatch?: unknown;
  };
  sessions: PredictionStatusSession[];
};
