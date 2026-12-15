import type { NewsCategory } from '../../news/types/news.types';

export const FUNDAMENTAL_ANALYSIS_STATUSES = [
  'PENDING',
  'RUNNING',
  'SUCCESS',
  'FAILED',
  'SKIPPED',
] as const;
export type FundamentalAnalysisStatus = (typeof FUNDAMENTAL_ANALYSIS_STATUSES)[number];

export const FUNDAMENTAL_SENTIMENTS = ['POSITIVE', 'NEGATIVE', 'NEUTRAL'] as const;
export type FundamentalSentiment = (typeof FUNDAMENTAL_SENTIMENTS)[number];

export const FUNDAMENTAL_GOLD_IMPACTS = ['BULLISH', 'BEARISH', 'NEUTRAL'] as const;
export type FundamentalGoldImpact = (typeof FUNDAMENTAL_GOLD_IMPACTS)[number];

export const FUNDAMENTAL_IMPACT_LEVELS = ['LOW', 'MEDIUM', 'HIGH'] as const;
export type FundamentalImpactLevel = (typeof FUNDAMENTAL_IMPACT_LEVELS)[number];

export type FundamentalAnalysisRecord = {
  id: string;
  newsArticleId: string;
  status: FundamentalAnalysisStatus;
  sentiment: FundamentalSentiment | null;
  goldImpact: FundamentalGoldImpact | null;
  impactLevel: FundamentalImpactLevel | null;
  confidence: number | null;
  confidenceExplanation: string | null;
  economicExplanation: string | null;
  uncertainty: string | null;
  keyFactors: unknown[];
  model: string;
  provider: string;
  promptVersion: string;
  latencyMs: number | null;
  usage: Record<string, unknown>;
  attemptCount: number;
  errorCode: string | null;
  errorMessage: string | null;
  analyzedAt: string | null;
  nextAttemptAt: string | null;
  leaseToken: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateFundamentalAnalysisInput = {
  newsArticleId: string;
  model: string;
  promptVersion: string;
  provider?: string;
  status?: FundamentalAnalysisStatus;
  nextAttemptAt?: Date | string | null;
};

export type UpdateFundamentalAnalysisStatusInput = {
  status: FundamentalAnalysisStatus;
  attemptCount?: number;
  nextAttemptAt?: Date | string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
};

export type FundamentalAnalysisSuccessInput = {
  sentiment: FundamentalSentiment;
  goldImpact: FundamentalGoldImpact;
  impactLevel: FundamentalImpactLevel;
  confidence: number;
  confidenceExplanation?: string | null;
  economicExplanation?: string | null;
  uncertainty?: string | null;
  keyFactors?: unknown[];
  latencyMs?: number | null;
  usage?: Record<string, unknown> | null;
  analyzedAt?: Date | string;
};

export type FundamentalAnalysisFailureInput = {
  errorCode: string;
  errorMessage?: string | null;
  latencyMs?: number | null;
  nextAttemptAt?: Date | string | null;
};

export type ListFundamentalAnalysesOptions = {
  limit?: number;
  offset?: number;
};

export type FindArticlesToAnalyzeInput = {
  model: string;
  promptVersion: string;
  limit?: number;
  maxAttempts?: number;
  retryableErrorCodes?: readonly string[];
  createdAfter?: Date | string | null;
};

export type FundamentalAnalysisCandidate = {
  id: string;
  provider: string;
  externalId: string;
  title: string;
  description: string | null;
  summary: string | null;
  sourceName: string | null;
  sourceUrl: string | null;
  language: string | null;
  publishedAt: string;
  category: NewsCategory;
};

export type ReserveArticlesForAnalysisInput = {
  model: string;
  promptVersion: string;
  limit: number;
  maxAttempts: number;
  leaseMs: number;
  retryableErrorCodes: readonly string[];
  createdAfter?: Date | string | null;
};

export type RecoverStaleRunningInput = {
  model: string;
  promptVersion: string;
  limit: number;
  maxAttempts: number;
  staleAfterMs: number;
  retryBaseDelayMs?: number;
  retryMaxDelayMs?: number;
};

export type ReservedFundamentalAnalysis = {
  analysis: FundamentalAnalysisRecord;
  article: FundamentalAnalysisCandidate;
};

export type ReserveArticleForAnalysisInput = {
  articleId: string;
  model: string;
  promptVersion: string;
  leaseMs: number;
};

export type ManualAnalysisReservation =
  | { kind: 'RESERVED'; analysis: FundamentalAnalysisRecord; article: FundamentalAnalysisCandidate }
  | { kind: 'SUCCESS'; analysis: FundamentalAnalysisRecord }
  | { kind: 'RUNNING'; analysis: FundamentalAnalysisRecord };

export type FindSuccessfulPredictionAnalysesInput = {
  /** Inclusive lower bound applied to `fundamental_analyses.analyzed_at`. */
  from: Date | string;
  /** Inclusive upper bound applied to `fundamental_analyses.analyzed_at`. */
  to: Date | string;
  limit?: number;
};

export type SuccessfulPredictionAnalysis = {
  analysisId: string;
  newsArticleId: string;
  analyzedAt: string;
  publishedAt: string;
  category: NewsCategory;
  sentiment: FundamentalSentiment;
  goldImpact: FundamentalGoldImpact;
  impactLevel: FundamentalImpactLevel;
  confidence: number;
  confidenceExplanation: string | null;
  economicExplanation: string | null;
  uncertainty: string | null;
  keyFactors: unknown[];
  sourceName: string | null;
  canonicalUrl: string | null;
  title: string;
};

