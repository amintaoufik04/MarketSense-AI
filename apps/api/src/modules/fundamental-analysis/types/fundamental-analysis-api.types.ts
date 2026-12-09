import type {
  FundamentalAnalysisRecord,
  FundamentalAnalysisStatus,
} from './fundamental-analysis.types';

export type PublicFundamentalAnalysis = Omit<
  FundamentalAnalysisRecord,
  'leaseToken' | 'usage' | 'attemptCount' | 'errorCode' | 'errorMessage' | 'nextAttemptAt'
>;

export type LatestAnalysisArticle = {
  id: string;
  title: string;
  sourceName: string | null;
  sourceUrl: string | null;
  publishedAt: string;
  category: string;
};

export type LatestFundamentalAnalysisRecord = PublicFundamentalAnalysis & {
  summary: string | null;
  article: LatestAnalysisArticle;
};

export type FundamentalAnalysisQueryFilters = {
  from?: Date | string | null;
  to?: Date | string | null;
  model?: string | null;
  promptVersion?: string | null;
};

export type LatestFundamentalAnalysesFilters = FundamentalAnalysisQueryFilters & {
  status?: FundamentalAnalysisStatus | null;
  sentiment?: FundamentalAnalysisRecord['sentiment'];
  goldImpact?: FundamentalAnalysisRecord['goldImpact'];
  impactLevel?: FundamentalAnalysisRecord['impactLevel'];
  page: number;
  limit: number;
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

export type FundamentalAnalysisArticleCoverage = {
  eligible: number;
  analyzed: number;
  withSuccess: number;
  notAnalyzed: number;
};

export type FundamentalAnalysisActivity = {
  today: number;
  last7Days: number;
  last30Days: number;
};

export type FundamentalAnalysisStatsData = {
  articles: FundamentalAnalysisArticleCoverage;
  analyses: FundamentalAnalysisStatusCounts;
  activity: FundamentalAnalysisActivity;
};

export type FundamentalAnalysisStatsRates = {
  successRate: number;
  failureRate: number;
  coverageRate: number;
  denominator: 'TOTAL_ANALYSES';
};

export type FundamentalAnalysisStats = {
  generatedAt: string;
  filters: {
    from: string | null;
    to: string | null;
    model: string | null;
    promptVersion: string | null;
  };
  articles: FundamentalAnalysisArticleCoverage;
  analyses: FundamentalAnalysisStatusCounts;
  rates: FundamentalAnalysisStatsRates;
  activity: FundamentalAnalysisActivity;
};

export type FundamentalAnalysisWorkerRuntime =
  | {
      state: 'AVAILABLE';
      enabled: boolean;
      details?: Record<string, unknown>;
    }
  | {
      state: 'UNAVAILABLE';
      enabled: null;
      reason: string;
    };

export type FundamentalAnalysisPipelineData = {
  counts: FundamentalAnalysisStatusCounts;
  pendingQueueSize: number;
  retryEligibleFailures: number;
  exhaustedFailures: number;
  oldestPendingAt: string | null;
  latestSuccessAt: string | null;
  latestFailedAt: string | null;
};

export type FundamentalAnalysisPipelineStatus = {
  generatedAt: string;
  worker: FundamentalAnalysisWorkerRuntime;
  database: FundamentalAnalysisPipelineData;
};

export type LatestFundamentalAnalysesPage = {
  data: LatestFundamentalAnalysisRecord[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
};

export type ArticleAnalysisStatusValue = 'NOT_ANALYZED' | FundamentalAnalysisStatus;

export type ArticleAnalysisStatus = {
  newsArticleId: string;
  status: ArticleAnalysisStatusValue;
  hasAnalysis: boolean;
  hasSuccessfulAnalysis: boolean;
  counts: FundamentalAnalysisStatusCounts;
  latestAnalysis: PublicFundamentalAnalysis | null;
};
