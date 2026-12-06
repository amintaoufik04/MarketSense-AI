import { Clock3, PlugZap, Sun, Sunrise, Sunset, type LucideIcon } from 'lucide-react';
import type { DataStatus, SessionKey, SessionPrediction } from '../../data/dashboard';
import { formatUtcDateTime, formatRelativeMinutes } from '../../lib/format';
import { DataStatusBadge, TrendBadge } from './Badges';

type SessionPredictionCardProps = {
  session: SessionKey;
  label: string;
  hoursUtc: string;
  prediction: SessionPrediction | null;
  modelStatus: DataStatus;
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
  { key: 'bullish', label: 'Bullish', tone: 'green' },
  { key: 'bearish', label: 'Bearish', tone: 'red' },
  { key: 'neutral', label: 'Neutral', tone: 'amber' },
];

export default function SessionPredictionCard({ session, label, hoursUtc, prediction, modelStatus }: SessionPredictionCardProps) {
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

      {prediction ? (
        <>
          <div className="dash-session-trend">
            <TrendBadge trend={prediction.trend} />
            <DataStatusBadge status={prediction.source} />
          </div>

          <div className="dash-session-probs">
            {PROBABILITY_ROWS.map((row) => (
              <div key={row.key} className="dash-prob">
                <div className="prob-row">
                  <span>{row.label}</span>
                  <b>{prediction.probabilities[row.key]}%</b>
                </div>
                <div className="prob-track">
                  <i className={row.tone} style={{ width: `${prediction.probabilities[row.key]}%` }} />
                </div>
              </div>
            ))}
          </div>

          <ul className="dash-session-factors">
            {prediction.factors.map((factor) => <li key={factor}>{factor}</li>)}
          </ul>

          <p className="dash-session-explanation">{prediction.explanation}</p>

          <div className="dash-session-footer">
            <span title={formatUtcDateTime(prediction.predictedAt)}>{formatRelativeMinutes(prediction.predictedAt)}</span>
            <span className="dash-session-model">
              Modèle {prediction.modelVersion}
              <DataStatusBadge status={prediction.modelStatus} />
            </span>
          </div>
        </>
      ) : (
        <div className="dash-session-unavailable">
          <PlugZap size={20} />
          <b>Prédiction non disponible</b>
          <span>
            {modelStatus === 'NOT_CONFIGURED'
              ? 'Le modèle IA n’est pas encore configuré pour cette session.'
              : 'Aucune prédiction n’a été retournée pour cette session.'}
          </span>
        </div>
      )}
    </article>
  );
}
