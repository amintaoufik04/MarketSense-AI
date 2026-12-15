import { apiRequest, ApiRequestError } from './http';

export type PredictionSession = 'ASIAN' | 'LONDON' | 'NEW_YORK';
export type PredictionDirection = 'BULLISH' | 'BEARISH' | 'NEUTRAL';
export type MarketPredictionStatus = 'GENERATED' | 'INSUFFICIENT_DATA' | 'PENDING' | 'FAILED';
export type ConfidenceSource = 'HISTORICAL' | 'HEURISTIC';
export type PredictionFactorCategory =
  | 'FED'
  | 'INFLATION'
  | 'EMPLOYMENT'
  | 'USD'
  | 'GEOPOLITICS'
  | 'GOLD'
  | 'ECONOMY'
  | 'OTHER';

export type PredictionProbabilities = {
  bullish: number;
  bearish: number;
  neutral: number;
};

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

export type PredictionContributionFactor = {
  analysisId: string;
  newsArticleId: string;
  category: PredictionFactorCategory;
  goldImpact: PredictionDirection;
  impactLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  confidence: number;
  weight: number;
  contribution: number;
  publishedAt: string;
  sourceName: string | null;
};

export type PublicMarketPrediction = {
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
    reason?: string;
    engineVersion?: string;
    lastReferenceDate?: string | null;
    lastGeneratedAt?: string | null;
  };
  sessions: PredictionStatusSession[];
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

export type GeneratePredictionsInput = {
  sessions?: PredictionSession[];
  referenceDate?: string;
};

export type GeneratePredictionsResult = {
  generatedAt: string;
  referenceDate: string;
  predictions: PublicMarketPrediction[];
};

export type PredictionsListQuery = {
  page?: number;
  limit?: number;
  session?: PredictionSession;
  status?: MarketPredictionStatus;
  direction?: PredictionDirection;
  from?: string;
  to?: string;
};

function withQuery(path: string, params: URLSearchParams): string {
  const suffix = params.toString();
  return `${path}${suffix ? `?${suffix}` : ''}`;
}

function authHeaders(accessToken: string): HeadersInit {
  const token = accessToken?.trim();
  if (!token) throw new ApiRequestError('Session requise. Veuillez vous reconnecter.', 401);
  return { Authorization: `Bearer ${token}` };
}

export function fetchLatestPredictions(accessToken: string, signal?: AbortSignal): Promise<LatestPredictionsResult> {
  return apiRequest<LatestPredictionsResult>('/api/predictions/latest', {
    signal,
    headers: authHeaders(accessToken),
  });
}

export function fetchLatestPredictionBySession(
  session: PredictionSession,
  accessToken: string,
  signal?: AbortSignal,
): Promise<PublicMarketPrediction> {
  return apiRequest<PublicMarketPrediction>(`/api/predictions/latest/${encodeURIComponent(session)}`, {
    signal,
    headers: authHeaders(accessToken),
  });
}

export function fetchPredictions(
  query: PredictionsListQuery = {},
  accessToken: string,
  signal?: AbortSignal,
): Promise<PredictionListResult> {
  const params = new URLSearchParams();
  if (query.page) params.set('page', String(query.page));
  if (query.limit) params.set('limit', String(query.limit));
  if (query.session) params.set('session', query.session);
  if (query.status) params.set('status', query.status);
  if (query.direction) params.set('direction', query.direction);
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  return apiRequest<PredictionListResult>(withQuery('/api/predictions', params), {
    signal,
    headers: authHeaders(accessToken),
  });
}

export function fetchPredictionsStatus(accessToken: string, signal?: AbortSignal): Promise<PredictionsStatus> {
  return apiRequest<PredictionsStatus>('/api/predictions/status', {
    signal,
    headers: authHeaders(accessToken),
  });
}

export function fetchPredictionById(id: string, accessToken: string, signal?: AbortSignal): Promise<PublicMarketPrediction> {
  return apiRequest<PublicMarketPrediction>(`/api/predictions/${encodeURIComponent(id)}`, {
    signal,
    headers: authHeaders(accessToken),
  });
}

export function fetchPredictionEvidence(id: string, accessToken: string, signal?: AbortSignal): Promise<PredictionEvidence> {
  return apiRequest<PredictionEvidence>(`/api/predictions/${encodeURIComponent(id)}/evidence`, {
    signal,
    headers: authHeaders(accessToken),
  });
}

export function generatePredictions(
  accessToken: string,
  input: GeneratePredictionsInput = {},
): Promise<GeneratePredictionsResult> {
  return apiRequest<GeneratePredictionsResult>('/api/predictions/generate', {
    method: 'POST',
    headers: authHeaders(accessToken),
    body: JSON.stringify(input),
  });
}
