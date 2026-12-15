import type {
  MarketPredictionStatus,
  PredictionDirection,
  PredictionFactorCategory,
  PredictionSession,
} from '../api/predictions';

export const PREDICTION_SESSION_ORDER: PredictionSession[] = ['ASIAN', 'LONDON', 'NEW_YORK'];

export const PREDICTION_SESSION_LABELS: Record<PredictionSession, string> = {
  ASIAN: 'Asian',
  LONDON: 'London',
  NEW_YORK: 'New York',
};

export const PREDICTION_SESSION_HOURS: Record<PredictionSession, string> = {
  ASIAN: '00:00 - 09:00 UTC',
  LONDON: '08:00 - 17:00 UTC',
  NEW_YORK: '13:00 - 22:00 UTC',
};

export const PREDICTION_DIRECTION_LABELS: Record<PredictionDirection, string> = {
  BULLISH: 'Haussier',
  BEARISH: 'Baissier',
  NEUTRAL: 'Neutre',
};

export const PREDICTION_STATUS_LABELS: Record<MarketPredictionStatus, string> = {
  GENERATED: 'Générée',
  INSUFFICIENT_DATA: 'Données insuffisantes',
  PENDING: 'En attente',
  FAILED: 'Échouée',
};

export const PREDICTION_CATEGORY_LABELS: Record<PredictionFactorCategory, string> = {
  FED: 'Fed',
  INFLATION: 'Inflation',
  EMPLOYMENT: 'Emploi',
  USD: 'USD',
  GEOPOLITICS: 'Géopolitique',
  GOLD: 'Or',
  ECONOMY: 'Économie',
  OTHER: 'Autre',
};

export const PREDICTION_SESSION_OPTIONS: { value: PredictionSession | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'Toutes les sessions' },
  { value: 'ASIAN', label: 'Asian' },
  { value: 'LONDON', label: 'London' },
  { value: 'NEW_YORK', label: 'New York' },
];

export const PREDICTION_STATUS_OPTIONS: { value: MarketPredictionStatus | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'Tous les statuts' },
  { value: 'GENERATED', label: 'Générée' },
  { value: 'INSUFFICIENT_DATA', label: 'Données insuffisantes' },
  { value: 'PENDING', label: 'En attente' },
  { value: 'FAILED', label: 'Échouée' },
];

export const PREDICTION_DIRECTION_OPTIONS: { value: PredictionDirection | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'Toutes les directions' },
  { value: 'BULLISH', label: 'Haussier' },
  { value: 'BEARISH', label: 'Baissier' },
  { value: 'NEUTRAL', label: 'Neutre' },
];
