import type { NewsCategory } from './news';
import { apiRequest } from './http';

export type FundamentalAnalysisStatus = 'PENDING' | 'RUNNING' | 'SUCCESS' | 'FAILED' | 'SKIPPED';
export type ArticleAnalysisStatusValue = 'NOT_ANALYZED' | FundamentalAnalysisStatus;
export type FundamentalSentiment = 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL';
export type FundamentalGoldImpact = 'BULLISH' | 'BEARISH' | 'NEUTRAL';
export type FundamentalImpactLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export type FundamentalAnalysisFilters = {
  from?: string;
  to?: string;
  model?: string;
  promptVersion?: string;
};

export type LatestFundamentalAnalysesQuery = FundamentalAnalysisFilters & {
  page?: number;
  limit?: number;
  status?: FundamentalAnalysisStatus;
  sentiment?: FundamentalSentiment;
  goldImpact?: FundamentalGoldImpact;
  impactLevel?: FundamentalImpactLevel;
};

export type FundamentalAnalysisStatusCounts = {
  total: number;
  pending: number;
  running: number;
  success: number;
  failed: number;
  skipped: number;
  byStatus: Record<FundamentalAnalysisStatus, number>;
};

export type PublicFundamentalAnalysis = {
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
  analyzedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type LatestFundamentalAnalysis = PublicFundamentalAnalysis & {
  summary: string | null;
  article: {
    id: string;
    title: string;
    sourceName: string | null;
    sourceUrl: string | null;
    publishedAt: string;
    category: NewsCategory;
  };
};

export type FundamentalAnalysisStats = {
  generatedAt: string;
  filters: {
    from: string | null;
    to: string | null;
    model: string | null;
    promptVersion: string | null;
  };
  articles: {
    eligible: number;
    analyzed: number;
    withSuccess: number;
    notAnalyzed: number;
  };
  analyses: FundamentalAnalysisStatusCounts;
  rates: {
    successRate: number;
    failureRate: number;
    coverageRate: number;
    denominator: 'TOTAL_ANALYSES';
  };
  activity: {
    today: number;
    last7Days: number;
    last30Days: number;
  };
};

export type FundamentalAnalysisPipelineStatus = {
  generatedAt: string;
  worker:
    | { state: 'AVAILABLE'; enabled: boolean; details?: Record<string, unknown> }
    | { state: 'UNAVAILABLE'; enabled: null; reason: string };
  database: {
    counts: FundamentalAnalysisStatusCounts;
    pendingQueueSize: number;
    retryEligibleFailures: number;
    exhaustedFailures: number;
    oldestPendingAt: string | null;
    latestSuccessAt: string | null;
    latestFailedAt: string | null;
  };
};

export type LatestFundamentalAnalysesPage = {
  data: LatestFundamentalAnalysis[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
};

export type ArticleAnalysisStatus = {
  newsArticleId: string;
  status: ArticleAnalysisStatusValue;
  hasAnalysis: boolean;
  hasSuccessfulAnalysis: boolean;
  counts: FundamentalAnalysisStatusCounts;
  latestAnalysis: PublicFundamentalAnalysis | null;
};

export type FundamentalAnalysisHistory = {
  data: PublicFundamentalAnalysis[];
  analyses: PublicFundamentalAnalysis[];
  total: number;
};

function appendFilters(params: URLSearchParams, query: FundamentalAnalysisFilters) {
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  if (query.model) params.set('model', query.model);
  if (query.promptVersion) params.set('promptVersion', query.promptVersion);
}

function withQuery(path: string, params: URLSearchParams) {
  const suffix = params.toString();
  return `${path}${suffix ? `?${suffix}` : ''}`;
}

export function fetchFundamentalAnalysisStats(
  query: FundamentalAnalysisFilters = {},
  signal?: AbortSignal,
): Promise<FundamentalAnalysisStats> {
  const params = new URLSearchParams();
  appendFilters(params, query);
  return apiRequest<FundamentalAnalysisStats>(withQuery('/api/fundamental-analysis/stats', params), { signal });
}

export function fetchFundamentalAnalysisStatus(signal?: AbortSignal): Promise<FundamentalAnalysisPipelineStatus> {
  return apiRequest<FundamentalAnalysisPipelineStatus>('/api/fundamental-analysis/status', { signal });
}

export function fetchLatestFundamentalAnalyses(
  query: LatestFundamentalAnalysesQuery = {},
  signal?: AbortSignal,
): Promise<LatestFundamentalAnalysesPage> {
  const params = new URLSearchParams();
  appendFilters(params, query);
  if (query.page) params.set('page', String(query.page));
  if (query.limit) params.set('limit', String(query.limit));
  if (query.status) params.set('status', query.status);
  if (query.sentiment) params.set('sentiment', query.sentiment);
  if (query.goldImpact) params.set('goldImpact', query.goldImpact);
  if (query.impactLevel) params.set('impactLevel', query.impactLevel);
  return apiRequest<LatestFundamentalAnalysesPage>(withQuery('/api/fundamental-analysis/latest', params), { signal });
}

export function fetchArticleAnalysisStatus(
  articleId: string,
  signal?: AbortSignal,
): Promise<ArticleAnalysisStatus> {
  return apiRequest<ArticleAnalysisStatus>(
    `/api/news/${encodeURIComponent(articleId)}/analysis/status`,
    { signal },
  );
}

export function fetchArticleAnalysis(
  articleId: string,
  signal?: AbortSignal,
): Promise<PublicFundamentalAnalysis> {
  return apiRequest<PublicFundamentalAnalysis>(
    `/api/news/${encodeURIComponent(articleId)}/analysis`,
    { signal },
  );
}

export function fetchArticleAnalysisHistory(
  articleId: string,
  signal?: AbortSignal,
): Promise<FundamentalAnalysisHistory> {
  return apiRequest<FundamentalAnalysisHistory>(
    `/api/news/${encodeURIComponent(articleId)}/analyses`,
    { signal },
  );
}

export function triggerArticleAnalysis(
  articleId: string,
  accessToken: string,
): Promise<PublicFundamentalAnalysis> {
  return apiRequest<PublicFundamentalAnalysis>(
    `/api/news/${encodeURIComponent(articleId)}/analyze`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
}
