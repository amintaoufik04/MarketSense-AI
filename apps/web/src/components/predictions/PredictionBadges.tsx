import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import type { MarketPredictionStatus, PredictionDirection } from '../../api/predictions';
import { PREDICTION_DIRECTION_LABELS, PREDICTION_STATUS_LABELS } from '../../constants/predictions';

export function PredictionDirectionBadge({ direction }: { direction: PredictionDirection | null | undefined }) {
  if (!direction || !PREDICTION_DIRECTION_LABELS[direction]) {
    return <span className="badge pred-badge pred-badge--unknown">Direction indisponible</span>;
  }
  const Icon = direction === 'BULLISH' ? ArrowUpRight : direction === 'BEARISH' ? ArrowDownRight : Minus;
  return (
    <span className={`badge pred-badge pred-direction pred-direction--${direction.toLowerCase()}`}>
      <Icon size={12} />
      {PREDICTION_DIRECTION_LABELS[direction]}
    </span>
  );
}

export function PredictionStatusBadge({ status }: { status: MarketPredictionStatus | null | undefined }) {
  if (!status || !PREDICTION_STATUS_LABELS[status]) {
    return <span className="badge pred-badge pred-badge--unknown">Statut indisponible</span>;
  }
  return (
    <span className={`badge pred-badge pred-status pred-status--${status.toLowerCase().replace('_', '-')}`}>
      {PREDICTION_STATUS_LABELS[status]}
    </span>
  );
}
