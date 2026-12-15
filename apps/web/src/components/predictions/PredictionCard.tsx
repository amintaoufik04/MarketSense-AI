import { Clock3, Info } from 'lucide-react';
import type { PublicMarketPrediction } from '../../api/predictions';
import { formatRelativeMinutes, formatUtcDateTime } from '../../lib/format';
import { PREDICTION_SESSION_HOURS, PREDICTION_SESSION_LABELS, PREDICTION_STATUS_LABELS } from '../../constants/predictions';
import { PredictionDirectionBadge, PredictionStatusBadge } from './PredictionBadges';
import PredictionFactorList from './PredictionFactorList';

const PROB_ROWS: { key: 'bullish' | 'bearish' | 'neutral'; label: string; tone: string }[] = [
  { key: 'bullish', label: 'Haussier', tone: 'green' },
  { key: 'bearish', label: 'Baissier', tone: 'red' },
  { key: 'neutral', label: 'Neutre', tone: 'amber' },
];

export default function PredictionCard({
  prediction,
  onShowEvidence,
  evidenceLoading = false,
}: {
  prediction: PublicMarketPrediction;
  onShowEvidence?: (id: string) => void;
  evidenceLoading?: boolean;
}) {
  const insufficient = prediction.status === 'INSUFFICIENT_DATA';

  return (
    <article className={`pred-card${insufficient ? ' pred-card--insufficient' : ''}`}>
      <div className="pred-card-top">
        <div>
          <div className="pred-session-label">{PREDICTION_SESSION_LABELS[prediction.session]}</div>
          <div className="pred-session-hours">
            <Clock3 size={12} /> {PREDICTION_SESSION_HOURS[prediction.session]}
          </div>
        </div>
        <div className="pred-card-badges">
          <PredictionStatusBadge status={prediction.status} />
          <PredictionDirectionBadge direction={prediction.direction} />
        </div>
      </div>

      <div className="pred-card-metrics">
        <div><span>Confiance</span><b>{prediction.confidence}%</b></div>
        <div><span>Preuves</span><b>{prediction.evidenceCount}</b></div>
        <div><span>Générée</span><b title={formatUtcDateTime(prediction.generatedAt)}>{formatRelativeMinutes(prediction.generatedAt)}</b></div>
      </div>

      {prediction.probabilities ? (
        <div className="pred-probs">
          {PROB_ROWS.map((row) => (
            <div key={row.key} className="dash-prob">
              <div className="prob-row">
                <span>{row.label}</span>
                <b>{prediction.probabilities![row.key]}%</b>
              </div>
              <div className="prob-track">
                <i className={row.tone} style={{ width: `${prediction.probabilities![row.key]}%` }} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="pred-probs-empty">Probabilités indisponibles ({PREDICTION_STATUS_LABELS[prediction.status]}).</div>
      )}

      <p className="pred-explanation">{prediction.explanation}</p>

      {insufficient && prediction.insufficientReasons.length > 0 ? (
        <div className="pred-insufficient">
          <div className="pred-insufficient-title"><Info size={13} /> Raisons d'insuffisance</div>
          <ul>
            {prediction.insufficientReasons.map((reason) => <li key={reason}>{reason}</li>)}
          </ul>
        </div>
      ) : null}

      <div className="pred-card-section">
        <div className="pred-card-section-title">Facteurs clés</div>
        <PredictionFactorList factors={prediction.factors} limit={3} compact />
      </div>

      <div className="pred-card-footer">
        <span>Cutoff {formatUtcDateTime(prediction.dataCutoffAt)}</span>
        {onShowEvidence ? (
          <button type="button" className="text-button" onClick={() => onShowEvidence(prediction.id)} disabled={evidenceLoading}>
            {evidenceLoading ? 'Chargement...' : "Voir l'evidence"}
          </button>
        ) : null}
      </div>
    </article>
  );
}
