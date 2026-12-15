import { Clock3, PlugZap, Sun, Sunrise, Sunset, type LucideIcon } from 'lucide-react';
import type { PublicMarketPrediction } from '../../api/predictions';
import { formatUtcDateTime, formatRelativeMinutes } from '../../lib/format';
import {
  PREDICTION_CATEGORY_LABELS,
  PREDICTION_DIRECTION_LABELS,
  PREDICTION_STATUS_LABELS,
} from '../../constants/predictions';
import { PredictionDirectionBadge, PredictionStatusBadge } from '../predictions/PredictionBadges';

type SessionKey = 'ASIAN' | 'LONDON' | 'NEW_YORK';

type SessionPredictionCardProps = {
  session: SessionKey;
  label: string;
  hoursUtc: string;
  prediction: PublicMarketPrediction | null;
  loading?: boolean;
  error?: string | null;
};

const SESSION_ICONS: Record<SessionKey, LucideIcon> = {
  ASIAN: Sunrise,
  LONDON: Sun,
  NEW_YORK: Sunset,
};

const SESSION_TONES: Record<SessionKey, string> = {
  ASIAN: 'green',
  LONDON: 'amber',
  NEW_YORK: 'blue',
};

const PROBABILITY_ROWS: { key: 'bullish' | 'bearish' | 'neutral'; label: string; tone: string }[] = [
  { key: 'bullish', label: 'Haussier', tone: 'green' },
  { key: 'bearish', label: 'Baissier', tone: 'red' },
  { key: 'neutral', label: 'Neutre', tone: 'amber' },
];

function factorLabel(factor: PublicMarketPrediction['factors'][number]): string {
  const category = factor.category ? PREDICTION_CATEGORY_LABELS[factor.category] ?? factor.category : 'Catégorie indisponible';
  const impact = factor.goldImpact ? PREDICTION_DIRECTION_LABELS[factor.goldImpact] ?? 'Impact indisponible' : 'Impact indisponible';
  return `${category} · ${factor.sourceName ?? 'Source externe'} · ${impact}`;
}

export default function SessionPredictionCard({ session, label, hoursUtc, prediction, loading = false, error = null }: SessionPredictionCardProps) {
  const Icon = SESSION_ICONS[session];
  const tone = SESSION_TONES[session];

  return (
    <article className={`session-card dash-session ${prediction ? '' : 'dash-session--empty'}`}>
      <div className="session-top">
        <div className={`session-icon ${tone}`}><Icon size={18} /></div>
        <span className="session-name">{label}</span>
        <span className="independent">INDÉPENDANTE</span>
      </div>
      <div className="dash-session-hours">
        <Clock3 size={13} /> {hoursUtc}
      </div>

      {loading ? (
        <div className="dash-session-unavailable">
          <b>Chargement...</b>
          <span>Récupération de la prédiction.</span>
        </div>
      ) : error ? (
        <div className="dash-session-unavailable">
          <PlugZap size={20} />
          <b>Prédiction indisponible</b>
          <span>{error}</span>
        </div>
      ) : prediction ? (
        <>
          <div className="dash-session-trend">
            <PredictionDirectionBadge direction={prediction.direction} />
            <PredictionStatusBadge status={prediction.status} />
          </div>

          {prediction.probabilities ? (
            <div className="dash-session-probs">
              {PROBABILITY_ROWS.map((row) => (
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

          {prediction.factors.length > 0 ? (
            <ul className="dash-session-factors">
              {prediction.factors.slice(0, 3).map((factor, index) => <li key={`${factor.analysisId ?? 'factor'}-${index}`}>{factorLabel(factor)}</li>)}
            </ul>
          ) : null}

          <p className="dash-session-explanation">{prediction.explanation}</p>

          {prediction.status === 'INSUFFICIENT_DATA' && prediction.insufficientReasons.length > 0 ? (
            <ul className="dash-session-factors">
              {prediction.insufficientReasons.slice(0, 2).map((reason) => <li key={reason}>{reason}</li>)}
            </ul>
          ) : null}

          <div className="dash-session-footer">
            <span title={formatUtcDateTime(prediction.generatedAt)}>{formatRelativeMinutes(prediction.generatedAt)}</span>
            <span className="dash-session-model">
              Confiance {prediction.confidence}% · {PREDICTION_DIRECTION_LABELS[prediction.direction ?? 'NEUTRAL'] ?? '—'}
            </span>
          </div>
        </>
      ) : (
        <div className="dash-session-unavailable">
          <PlugZap size={20} />
          <b>Prédiction non disponible</b>
          <span>Aucune prédiction n'a encore été générée pour cette session.</span>
        </div>
      )}
    </article>
  );
}

