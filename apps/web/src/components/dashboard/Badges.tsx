import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import type { DataStatus, ImpactLevel, Trend } from '../../data/dashboard';

const TREND_LABELS: Record<Trend, string> = {
  BULLISH: 'Bullish',
  BEARISH: 'Bearish',
  NEUTRAL: 'Neutral',
};

const IMPACT_LABELS: Record<ImpactLevel, string> = {
  LOW: 'Faible',
  MEDIUM: 'Modéré',
  HIGH: 'Élevé',
};

const STATUS_LABELS: Record<DataStatus, string> = {
  REAL: 'Real data',
  DEMO: 'Demo',
  NOT_CONFIGURED: 'Non configuré',
  ERROR: 'Erreur',
};

export function TrendBadge({ trend }: { trend: Trend }) {
  const Icon = trend === 'BULLISH' ? ArrowUpRight : trend === 'BEARISH' ? ArrowDownRight : Minus;
  return (
    <span className={`badge trend-badge trend-${trend.toLowerCase()}`}>
      <Icon size={12} />
      {TREND_LABELS[trend]}
    </span>
  );
}

export function ImpactBadge({ impact }: { impact: ImpactLevel }) {
  return (
    <span className={`badge impact-badge impact-${impact.toLowerCase()}`}>
      <i />
      {IMPACT_LABELS[impact]}
    </span>
  );
}

export function DataStatusBadge({ status }: { status: DataStatus }) {
  return <span className={`badge status-badge status-${status.toLowerCase().replace('_', '-')}`}>{STATUS_LABELS[status]}</span>;
}
