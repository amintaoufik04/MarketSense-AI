import type {
  GoldImpact,
  ImpactLevel,
  NewsCategory,
  NewsProviderName,
  NewsSentiment,
  NewsSort,
} from '../api/news';

export const NEWS_CATEGORY_OPTIONS: { value: NewsCategory | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'Tout' },
  { value: 'FED', label: 'Fed' },
  { value: 'INFLATION', label: 'Inflation' },
  { value: 'EMPLOYMENT', label: 'Emploi' },
  { value: 'GEOPOLITICS', label: 'Géopolitique' },
  { value: 'USD', label: 'Dollar' },
  { value: 'GOLD', label: 'Or' },
  { value: 'ECONOMY', label: 'Économie' },
  { value: 'OTHER', label: 'Autres' },
];

const CATEGORY_LABELS: Record<NewsCategory, string> = {
  FED: 'Fed',
  INFLATION: 'Inflation',
  EMPLOYMENT: 'Emploi',
  GEOPOLITICS: 'Géopolitique',
  USD: 'Dollar',
  GOLD: 'Or',
  ECONOMY: 'Économie',
  OTHER: 'Autres',
};

export const NEWS_PROVIDER_LABELS: Record<NewsProviderName, string> = {
  marketaux: 'Marketaux',
  finnhub: 'Finnhub',
};

export const NEWS_SENTIMENT_LABELS: Record<NewsSentiment, string> = {
  POSITIVE: 'Positif',
  NEGATIVE: 'Négatif',
  NEUTRAL: 'Neutre',
  UNKNOWN: 'Non analysé',
};

export const NEWS_GOLD_IMPACT_LABELS: Record<GoldImpact, string> = {
  BULLISH: 'Haussier',
  BEARISH: 'Baissier',
  NEUTRAL: 'Neutre',
  UNKNOWN: 'Non évalué',
};

export const NEWS_IMPACT_LEVEL_LABELS: Record<ImpactLevel, string> = {
  LOW: 'Faible',
  MEDIUM: 'Modéré',
  HIGH: 'Élevé',
  UNKNOWN: 'Non évalué',
};

export const NEWS_SORT_OPTIONS: { value: NewsSort; label: string }[] = [
  { value: 'published_desc', label: 'Plus récentes' },
  { value: 'published_asc', label: 'Plus anciennes' },
];

export function newsCategoryLabel(category: NewsCategory): string {
  return CATEGORY_LABELS[category];
}
