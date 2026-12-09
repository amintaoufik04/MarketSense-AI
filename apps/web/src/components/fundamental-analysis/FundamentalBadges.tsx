import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import type {
  ArticleAnalysisStatusValue,
  FundamentalGoldImpact,
  FundamentalImpactLevel,
  FundamentalSentiment,
} from '../../api/fundamentalAnalysis';
import {
  FUNDAMENTAL_GOLD_IMPACT_LABELS,
  FUNDAMENTAL_IMPACT_LEVEL_LABELS,
  FUNDAMENTAL_SENTIMENT_LABELS,
  FUNDAMENTAL_STATUS_LABELS,
} from '../../constants/fundamentalAnalysis';

export function FundamentalStatusBadge({ status }: { status: ArticleAnalysisStatusValue }) {
  return (
    <span className={`fa-status fa-status--${status.toLowerCase().replace('_', '-')}`}>
      <i />
      {FUNDAMENTAL_STATUS_LABELS[status]}
    </span>
  );
}

export function FundamentalSentimentBadge({ sentiment }: { sentiment: FundamentalSentiment | null }) {
  if (!sentiment) return null;
  const Icon = sentiment === 'POSITIVE' ? ArrowUpRight : sentiment === 'NEGATIVE' ? ArrowDownRight : Minus;
  return (
    <span className={`fa-badge fa-sentiment fa-sentiment--${sentiment.toLowerCase()}`}>
      <Icon size={11} />
      {FUNDAMENTAL_SENTIMENT_LABELS[sentiment]}
    </span>
  );
}

export function FundamentalGoldImpactBadge({ impact }: { impact: FundamentalGoldImpact | null }) {
  if (!impact) return null;
  const Icon = impact === 'BULLISH' ? ArrowUpRight : impact === 'BEARISH' ? ArrowDownRight : Minus;
  return (
    <span className={`fa-badge fa-gold-impact fa-gold-impact--${impact.toLowerCase()}`}>
      <Icon size={11} />
      {FUNDAMENTAL_GOLD_IMPACT_LABELS[impact]}
    </span>
  );
}

export function FundamentalImpactBadge({ level }: { level: FundamentalImpactLevel | null }) {
  if (!level) return null;
  return (
    <span className={`fa-badge fa-impact fa-impact--${level.toLowerCase()}`}>
      <i />
      {FUNDAMENTAL_IMPACT_LEVEL_LABELS[level]}
    </span>
  );
}
