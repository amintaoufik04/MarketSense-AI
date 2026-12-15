import type { PredictionContributionFactor } from '../../api/predictions';
import { PREDICTION_CATEGORY_LABELS, PREDICTION_DIRECTION_LABELS } from '../../constants/predictions';
import { formatUtcDateTime } from '../../lib/format';

type Props = {
  factors: PredictionContributionFactor[];
  limit?: number;
  compact?: boolean;
};

type FactorDirection = PredictionContributionFactor['goldImpact'];

function directionLabel(direction: FactorDirection | null | undefined): string {
  return direction ? PREDICTION_DIRECTION_LABELS[direction] ?? 'Impact indisponible' : 'Impact indisponible';
}

function directionTone(direction: FactorDirection | null | undefined): string {
  return direction && PREDICTION_DIRECTION_LABELS[direction] ? direction.toLowerCase() : 'unknown';
}

function categoryLabel(category: PredictionContributionFactor['category'] | null | undefined): string {
  return category ? PREDICTION_CATEGORY_LABELS[category] ?? category : 'Catégorie indisponible';
}

function metric(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(3) : '—';
}

function publishedLabel(value: string | null | undefined): string {
  if (!value) return 'Date indisponible';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date indisponible' : formatUtcDateTime(date);
}

export default function PredictionFactorList({ factors, limit, compact = false }: Props) {
  const list = Array.isArray(factors) ? factors : [];
  const visible = typeof limit === 'number' ? list.slice(0, limit) : list;
  if (visible.length === 0) {
    return <p className="pred-factors-empty">Aucun facteur contributif.</p>;
  }

  return (
    <ul className={`pred-factors${compact ? ' pred-factors--compact' : ''}`}>
      {visible.map((factor, index) => {
        const publishedAt = publishedLabel(factor.publishedAt);
        const impact = directionLabel(factor.goldImpact);

        return (
          <li key={`${factor.analysisId ?? 'factor'}-${index}`} className="pred-factor">
            <div className="pred-factor-head">
              <span className="pred-factor-rank">#{index + 1}</span>
              <b className="pred-factor-title">{factor.sourceName ?? 'Source externe'}</b>
              <span className={`pred-factor-impact pred-factor-impact--${directionTone(factor.goldImpact)}`}>
                {impact}
              </span>
            </div>
            <div className="pred-factor-meta">
              <span>{factor.sourceName ?? 'Source externe'}</span>
              <i />
              <span>{categoryLabel(factor.category)}</span>
              <i />
              <span title={publishedAt}>{publishedAt}</span>
            </div>
            {!compact ? (
              <p className="pred-factor-explain">{categoryLabel(factor.category)} · Contribution signée {metric(factor.contribution)}.</p>
            ) : null}
            <div className="pred-factor-metrics">
              <span>Confiance {typeof factor.confidence === 'number' ? `${factor.confidence}%` : '—'}</span>
              <span>Poids {metric(factor.weight)}</span>
              <span>Contribution {metric(factor.contribution)}</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
