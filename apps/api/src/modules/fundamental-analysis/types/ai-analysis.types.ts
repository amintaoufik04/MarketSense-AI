import type {
  FundamentalGoldImpact,
  FundamentalImpactLevel,
  FundamentalSentiment,
} from './fundamental-analysis.types';

export type AiArticleInput = {
  article_id: string;
  title: string;
  description: string | null;
  summary: string | null;
  source_name: string | null;
  published_at: string;
  category: string;
};

export const AI_KEY_FACTOR_DIRECTIONS = ['BULLISH', 'BEARISH', 'NEUTRAL', 'MIXED'] as const;
export type AiKeyFactorDirection = (typeof AI_KEY_FACTOR_DIRECTIONS)[number];

export type AiKeyFactor = {
  name: string;
  direction: AiKeyFactorDirection;
  explanation: string;
};

export type AiFundamentalAnalysis = {
  sentiment: FundamentalSentiment;
  gold_impact: FundamentalGoldImpact;
  impact_level: FundamentalImpactLevel;
  confidence: number;
  confidence_explanation: string;
  economic_explanation: string;
  uncertainty: string;
  key_factors: AiKeyFactor[];
};

export type AiAnalysisResponse = {
  article_id: string;
  provider: string;
  model: string;
  prompt_version: string;
  latency_ms: number | null;
  usage: Record<string, unknown> | null;
  analysis: AiFundamentalAnalysis;
};

export type AiAnalysisExpectations = {
  articleId: string;
  model: string;
  promptVersion: string;
};

export type AiFetchResponse = {
  ok: boolean;
  status: number;
  text(): Promise<string>;
};

export type AiFetchInit = {
  method: 'POST';
  headers: Record<string, string>;
  body: string;
  signal: AbortSignal;
  redirect: 'error';
};

export type AiFetch = (url: string, init: AiFetchInit) => Promise<AiFetchResponse>;
