import type {
  ArticleAnalysisStatusValue,
  FundamentalAnalysisStatus,
  FundamentalGoldImpact,
  FundamentalImpactLevel,
  FundamentalSentiment,
} from '../api/fundamentalAnalysis';

export const FUNDAMENTAL_STATUS_LABELS: Record<ArticleAnalysisStatusValue, string> = {
  NOT_ANALYZED: 'Non analysée',
  PENDING: 'En attente',
  RUNNING: 'En cours',
  SUCCESS: 'Réussie',
  FAILED: 'Échouée',
  SKIPPED: 'Ignorée',
};

export const FUNDAMENTAL_SENTIMENT_LABELS: Record<FundamentalSentiment, string> = {
  POSITIVE: 'Positif',
  NEGATIVE: 'Négatif',
  NEUTRAL: 'Neutre',
};

export const FUNDAMENTAL_GOLD_IMPACT_LABELS: Record<FundamentalGoldImpact, string> = {
  BULLISH: 'Haussier',
  BEARISH: 'Baissier',
  NEUTRAL: 'Neutre',
};

export const FUNDAMENTAL_IMPACT_LEVEL_LABELS: Record<FundamentalImpactLevel, string> = {
  LOW: 'Faible',
  MEDIUM: 'Modéré',
  HIGH: 'Élevé',
};

export const FUNDAMENTAL_STATUS_OPTIONS: { value: FundamentalAnalysisStatus | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'Tous les statuts' },
  { value: 'PENDING', label: 'En attente' },
  { value: 'RUNNING', label: 'En cours' },
  { value: 'SUCCESS', label: 'Réussie' },
  { value: 'FAILED', label: 'Échouée' },
  { value: 'SKIPPED', label: 'Ignorée' },
];

export const FUNDAMENTAL_SENTIMENT_OPTIONS: { value: FundamentalSentiment | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'Tous les sentiments' },
  { value: 'POSITIVE', label: 'Positif' },
  { value: 'NEGATIVE', label: 'Négatif' },
  { value: 'NEUTRAL', label: 'Neutre' },
];

export const FUNDAMENTAL_GOLD_IMPACT_OPTIONS: { value: FundamentalGoldImpact | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'Tous les impacts or' },
  { value: 'BULLISH', label: 'Haussier' },
  { value: 'BEARISH', label: 'Baissier' },
  { value: 'NEUTRAL', label: 'Neutre' },
];

export const FUNDAMENTAL_IMPACT_LEVEL_OPTIONS: { value: FundamentalImpactLevel | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'Tous les niveaux' },
  { value: 'LOW', label: 'Faible' },
  { value: 'MEDIUM', label: 'Modéré' },
  { value: 'HIGH', label: 'Élevé' },
];
