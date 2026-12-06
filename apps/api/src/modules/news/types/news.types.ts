export const NEWS_CATEGORIES = [
  'FED',
  'INFLATION',
  'EMPLOYMENT',
  'USD',
  'GEOPOLITICS',
  'GOLD',
  'ECONOMY',
  'OTHER',
] as const;
export type NewsCategory = (typeof NEWS_CATEGORIES)[number];

export const NEWS_SENTIMENTS = ['POSITIVE', 'NEGATIVE', 'NEUTRAL', 'UNKNOWN'] as const;
export type NewsSentiment = (typeof NEWS_SENTIMENTS)[number];

export const NEWS_GOLD_IMPACTS = ['BULLISH', 'BEARISH', 'NEUTRAL', 'UNKNOWN'] as const;
export type GoldImpact = (typeof NEWS_GOLD_IMPACTS)[number];

export const NEWS_IMPACT_LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'UNKNOWN'] as const;
export type ImpactLevel = (typeof NEWS_IMPACT_LEVELS)[number];

export const NEWS_PROVIDER_NAMES = ['marketaux', 'finnhub'] as const;
export type NewsProviderName = (typeof NEWS_PROVIDER_NAMES)[number];

export const NEWS_SYNC_STATUSES = ['RUNNING', 'SUCCESS', 'PARTIAL', 'SKIPPED', 'FAILED'] as const;
export type NewsSyncStatus = (typeof NEWS_SYNC_STATUSES)[number];

export const NEWS_SYNC_TRIGGERS = ['STARTUP', 'SCHEDULED', 'MANUAL'] as const;
export type NewsSyncTrigger = (typeof NEWS_SYNC_TRIGGERS)[number];

export type ProviderFetchStatus =
  | 'SUCCESS'
  | 'SKIPPED'
  | 'ERROR'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'INVALID_RESPONSE';

export type ProviderArticle = {
  provider: NewsProviderName;
  externalId: string;
  title: string;
  description: string | null;
  summary: string | null;
  sourceName: string | null;
  sourceUrl: string | null;
  canonicalUrl: string | null;
  imageUrl: string | null;
  language: string | null;
  publishedAt: string;
  goldRelevance: number | null;
  rawMetadata: Record<string, unknown>;
};

export type ClassifiedArticle = ProviderArticle & {
  category: NewsCategory;
  sentiment: NewsSentiment;
  goldImpact: GoldImpact;
  impactLevel: ImpactLevel;
};

export type NewsArticleRecord = ClassifiedArticle & {
  id: string;
  firstSeenAt: string;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
};

export type PublicNewsArticle = Omit<NewsArticleRecord, 'canonicalUrl' | 'rawMetadata'>;

export type NewsFilters = {
  page: number;
  pageSize: number;
  search?: string;
  category?: NewsCategory;
  sentiment?: NewsSentiment;
  goldImpact?: GoldImpact;
  impactLevel?: ImpactLevel;
  from?: Date;
  to?: Date;
  sort: 'published_desc' | 'published_asc';
};

export type ProviderRunResult = {
  provider: NewsProviderName;
  configured: boolean;
  status: ProviderFetchStatus | 'RUNNING';
  fetched: number;
  inserted: number;
  updated: number;
  duplicates: number;
  errors: number;
  httpStatus?: number;
  message?: string;
};

export type SyncTotals = {
  fetched: number;
  inserted: number;
  updated: number;
  duplicates: number;
};

export type SyncResult = {
  ok: boolean;
  status: NewsSyncStatus;
  trigger: NewsSyncTrigger;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  providers: ProviderRunResult[];
  totals: SyncTotals;
  message: string;
};

export type SyncRunRow = {
  id: string;
  triggerSource: NewsSyncTrigger;
  status: NewsSyncStatus;
  startedAt: Date;
  finishedAt: Date | null;
  durationMs: number | null;
  providers: ProviderRunResult[];
  articlesFetched: number;
  articlesInserted: number;
  articlesUpdated: number;
  duplicatesSkipped: number;
  errorMessage: string | null;
};

export type ProviderInfo = {
  provider: NewsProviderName;
  configured: boolean;
  enabled: boolean;
  lastStatus: ProviderFetchStatus | 'RUNNING' | 'NEVER';
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  articlesStored: number;
  message: string;
};

export type NewsStats = {
  total: number;
  byCategory: Record<NewsCategory, number>;
  bySentiment: Record<NewsSentiment, number>;
  byGoldImpact: Record<GoldImpact, number>;
  byImpactLevel: Record<ImpactLevel, number>;
  latestPublishedAt: string | null;
  byProvider: Record<string, number>;
};
