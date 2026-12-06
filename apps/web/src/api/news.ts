export type NewsCategory =
  | 'FED'
  | 'INFLATION'
  | 'EMPLOYMENT'
  | 'USD'
  | 'GEOPOLITICS'
  | 'GOLD'
  | 'ECONOMY'
  | 'OTHER';

export type NewsSentiment = 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL' | 'UNKNOWN';
export type GoldImpact = 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'UNKNOWN';
export type ImpactLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'UNKNOWN';
export type NewsProviderName = 'marketaux' | 'finnhub';
export type NewsSort = 'published_desc' | 'published_asc';

export type NewsArticle = {
  id: string;
  provider: NewsProviderName;
  externalId: string;
  title: string;
  description: string | null;
  summary: string | null;
  sourceName: string | null;
  sourceUrl: string | null;
  imageUrl: string | null;
  language: string | null;
  publishedAt: string;
  category: NewsCategory;
  sentiment: NewsSentiment;
  goldRelevance: number | null;
  goldImpact: GoldImpact;
  impactLevel: ImpactLevel;
  firstSeenAt: string;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
};

export type NewsQuery = {
  page?: number;
  pageSize?: number;
  search?: string;
  category?: NewsCategory;
  sentiment?: NewsSentiment;
  goldImpact?: GoldImpact;
  impactLevel?: ImpactLevel;
  from?: string;
  to?: string;
  sort?: NewsSort;
};

export type NewsPagePayload = {
  data: NewsArticle[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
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

export type NewsProviderInfo = {
  provider: NewsProviderName;
  configured: boolean;
  enabled: boolean;
  lastStatus: string;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  articlesStored: number;
  message: string;
};

export type NewsSyncStatus = {
  isRunning: boolean;
  intervalMinutes: number;
  timeoutMs: number;
  lastAttemptAt: string | null;
  lastFinishedAt: string | null;
  lastStatus: string | null;
  lastSuccessAt: string | null;
  lastMessage: string | null;
  totals: { fetched: number; inserted: number; updated: number; duplicates: number };
  providers: NewsProviderInfo[];
};

export type NewsSyncResult = {
  ok: boolean;
  status: string;
  trigger: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  totals: { fetched: number; inserted: number; updated: number; duplicates: number };
  message: string;
};

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const reason = Array.isArray((result as { message?: unknown }).message)
      ? (result as { message: string[] }).message.join(' ')
      : (result as { message?: string }).message;
    throw new Error(reason || 'Le service d’actualités est indisponible. Réessayez.');
  }
  return result as T;
}

export function fetchNews(query: NewsQuery = {}, signal?: AbortSignal): Promise<NewsPagePayload> {
  const params = new URLSearchParams();
  if (query.page) params.set('page', String(query.page));
  if (query.pageSize) params.set('pageSize', String(query.pageSize));
  if (query.search) params.set('search', query.search);
  if (query.category) params.set('category', query.category);
  if (query.sentiment) params.set('sentiment', query.sentiment);
  if (query.goldImpact) params.set('goldImpact', query.goldImpact);
  if (query.impactLevel) params.set('impactLevel', query.impactLevel);
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  if (query.sort) params.set('sort', query.sort);

  const suffix = params.toString();
  return request<NewsPagePayload>(`/api/news${suffix ? `?${suffix}` : ''}`, { signal });
}

export function fetchNewsStats(signal?: AbortSignal): Promise<NewsStats> {
  return request<NewsStats>('/api/news/stats/summary', { signal });
}

export function fetchNewsSyncStatus(signal?: AbortSignal): Promise<NewsSyncStatus> {
  return request<NewsSyncStatus>('/api/news/sync/status', { signal });
}

export function triggerNewsSync(accessToken: string): Promise<NewsSyncResult> {
  return request<NewsSyncResult>('/api/news/sync', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}
