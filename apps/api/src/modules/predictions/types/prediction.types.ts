/**
 * Pure Fundamental Prediction Engine — shared domain types.
 *
 * This module is intentionally dependency-free (no Nest, no pg, no Gemini).
 * It describes the XAUUSD fundamental prediction contract computed ONLY from
 * successful fundamental analyses. No technical analysis is represented here.
 */

export const PREDICTION_SESSIONS = ['ASIAN', 'LONDON', 'NEW_YORK'] as const;
export type PredictionSession = (typeof PREDICTION_SESSIONS)[number];

export const PREDICTION_DIRECTIONS = ['BULLISH', 'BEARISH', 'NEUTRAL'] as const;
export type PredictionDirection = (typeof PREDICTION_DIRECTIONS)[number];

export const PREDICTION_STATUSES = ['GENERATED', 'INSUFFICIENT_DATA'] as const;
export type PredictionStatus = (typeof PREDICTION_STATUSES)[number];

export const FUNDAMENTAL_SENTIMENTS = ['POSITIVE', 'NEGATIVE', 'NEUTRAL'] as const;
export type FundamentalSentiment = (typeof FUNDAMENTAL_SENTIMENTS)[number];

export const FUNDAMENTAL_GOLD_IMPACTS = ['BULLISH', 'BEARISH', 'NEUTRAL'] as const;
export type FundamentalGoldImpact = (typeof FUNDAMENTAL_GOLD_IMPACTS)[number];

export const FUNDAMENTAL_IMPACT_LEVELS = ['LOW', 'MEDIUM', 'HIGH'] as const;
export type FundamentalImpactLevel = (typeof FUNDAMENTAL_IMPACT_LEVELS)[number];

export const KEY_FACTOR_DIRECTIONS = ['BULLISH', 'BEARISH', 'NEUTRAL', 'MIXED'] as const;
export type KeyFactorDirection = (typeof KEY_FACTOR_DIRECTIONS)[number];

export const PREDICTION_NEWS_CATEGORIES = [
  'FED',
  'INFLATION',
  'EMPLOYMENT',
  'USD',
  'GEOPOLITICS',
  'GOLD',
  'ECONOMY',
  'OTHER',
] as const;
export type PredictionNewsCategory = (typeof PREDICTION_NEWS_CATEGORIES)[number];

/**
 * A single fundamental key factor attached to an analysis.
 *
 * IMPORTANT: key factors are explanatory/traceability metadata only. They are
 * NEVER summed into the score. `goldImpact` remains the single scalar signal
 * used for directional scoring; key factors are only surfaced in explanations.
 */
export type PredictionKeyFactor = {
  name: string;
  direction: KeyFactorDirection;
  explanation: string;
};

/**
 * Engine input: one SUCCESS fundamental analysis enriched with its article.
 *
 * Values must come from `fundamental_analyses` (sentiment, goldImpact,
 * impactLevel, confidence) and the joined `news_articles` row (category, dates,
 * source, canonical URL, title). Never fall back to UNKNOWN news_articles
 * sentiment/gold_impact/impact_level values.
 */
export type FundamentalPredictionInput = {
  analysisId: string;
  newsArticleId: string;
  /** ISO-8601 timestamp of the analysis (anti-look-ahead anchor). */
  analyzedAt: string;
  /** ISO-8601 publication timestamp of the source article. */
  publishedAt: string;
  category: PredictionNewsCategory;
  sentiment: FundamentalSentiment;
  goldImpact: FundamentalGoldImpact;
  impactLevel: FundamentalImpactLevel;
  /** 0..100 confidence reported by the fundamental analysis. */
  confidence: number;
  keyFactors?: PredictionKeyFactor[];
  economicExplanation?: string | null;
  uncertainty?: string | null;
  sourceName?: string | null;
  canonicalUrl?: string | null;
  /** Used only for prudent de-duplication when no canonical URL exists. */
  title?: string | null;
};

/**
 * Aggregated weights for a session. All weights are non-negative.
 *
 * normalizedScore = netScore / totalWeight, in [-1, 1].
 * agreement      = |bullishWeight - bearishWeight| / (bullishWeight + bearishWeight), in [0, 1].
 * freshness      = mean recency weight of retained evidence, in [0, 1].
 * diversity      = distinct sources / evidence count, in [0, 1].
 */
export type PredictionMetrics = {
  bullishWeight: number;
  bearishWeight: number;
  neutralWeight: number;
  totalWeight: number;
  netScore: number;
  normalizedScore: number;
  agreement: number;
  freshness: number;
  diversity: number;
};

/**
 * Descriptive distribution of the available signals, normalised to 100.
 *
 * These probabilities describe how the collected fundamental evidence is split
 * between bullish/bearish/neutral. They are NOT a validated statistical
 * probability of a correct prediction and must never be read as such.
 */
export type PredictionProbabilities = {
  bullish: number;
  bearish: number;
  neutral: number;
};

/** One retained contributor, kept for auditability/traceability. */
export type PredictionContributionFactor = {
  analysisId: string;
  newsArticleId: string;
  category: PredictionNewsCategory;
  goldImpact: FundamentalGoldImpact;
  impactLevel: FundamentalImpactLevel;
  confidence: number;
  weight: number;
  /** Signed contribution: weight * sign(goldImpact). */
  contribution: number;
  publishedAt: string;
  sourceName: string | null;
};

/** Complete result of a single session prediction. */
export type FundamentalPrediction = {
  engineVersion: string;
  session: PredictionSession;
  status: PredictionStatus;
  direction: PredictionDirection | null;
  /** 0..maximumConfidence. Descriptive only — not a success probability. */
  confidence: number;
  probabilities: PredictionProbabilities | null;
  evidenceCount: number;
  metrics: PredictionMetrics;
  explanation: string;
  factors: PredictionContributionFactor[];
  insufficientReasons: string[];
  referenceDate: string;
  dataCutoffAt: string;
  windowStart: string;
  windowEnd: string;
};
