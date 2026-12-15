import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw, RotateCcw, Sparkles, X } from 'lucide-react';
import type { AuthUser } from '../authTypes';
import { ApiRequestError } from '../api/http';
import { readAccessToken } from '../api/session';
import {
  fetchPredictionEvidence,
  fetchPredictions,
  fetchPredictionsStatus,
  generatePredictions,
  type GeneratePredictionsInput,
  type MarketPredictionStatus,
  type PredictionDirection,
  type PredictionEvidence,
  type PredictionListResult,
  type PredictionSession,
  type PredictionsStatus,
  type PublicMarketPrediction,
} from '../api/predictions';
import PanelState from '../components/dashboard/PanelState';
import PredictionCard from '../components/predictions/PredictionCard';
import PredictionFactorList from '../components/predictions/PredictionFactorList';
import { PredictionDirectionBadge, PredictionStatusBadge } from '../components/predictions/PredictionBadges';
import {
  PREDICTION_DIRECTION_OPTIONS,
  PREDICTION_SESSION_OPTIONS,
  PREDICTION_SESSION_ORDER,
  PREDICTION_STATUS_OPTIONS,
} from '../constants/predictions';
import { formatUtcDateTime } from '../lib/format';

const PAGE_SIZE = 10;
const SESSION_SET = new Set(PREDICTION_SESSION_ORDER);

type Props = { user: AuthUser };

function toUserMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError) {
    if (error.status === 401) return 'Votre session a expiré. Reconnectez-vous.';
    if (error.status === 403) return "Vous n'avez pas les permissions nécessaires pour cette action.";
    return error.message || fallback;
  }
  return error instanceof Error && error.message ? error.message : fallback;
}

function normalizeLatest(status: PredictionsStatus | null): PublicMarketPrediction[] {
  const bySession = new Map<PredictionSession, PublicMarketPrediction>();
  for (const item of status?.sessions ?? []) {
    if (item.latestPrediction) bySession.set(item.session, item.latestPrediction);
  }
  return PREDICTION_SESSION_ORDER.map((session) => bySession.get(session)).filter(
    (item): item is PublicMarketPrediction => Boolean(item),
  );
}

export default function PredictionsPage({ user }: Props) {
  const [status, setStatus] = useState<PredictionsStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [history, setHistory] = useState<PredictionListResult | null>(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [sessionFilter, setSessionFilter] = useState<PredictionSession | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<MarketPredictionStatus | 'ALL'>('ALL');
  const [directionFilter, setDirectionFilter] = useState<PredictionDirection | 'ALL'>('ALL');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);

  const [selected, setSelected] = useState<PublicMarketPrediction | null>(null);
  const [evidence, setEvidence] = useState<PredictionEvidence | null>(null);
  const [evidenceLoadingId, setEvidenceLoadingId] = useState<string | null>(null);
  const [evidenceError, setEvidenceError] = useState<string | null>(null);

  const [generateSessions, setGenerateSessions] = useState<PredictionSession[]>([...PREDICTION_SESSION_ORDER]);
  const [generateReferenceDate, setGenerateReferenceDate] = useState('');
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [generateNotice, setGenerateNotice] = useState<string | null>(null);

  const historyRequest = useRef(0);
  const isAdmin = user.role === 'ADMIN';
  const latestPredictions = normalizeLatest(status);
  const hasFilters = sessionFilter !== 'ALL' || statusFilter !== 'ALL' || directionFilter !== 'ALL' || Boolean(from || to);
  const pagination = history?.pagination;

  const loadStatus = useCallback((signal?: AbortSignal) => {
    const token = readAccessToken();
    if (!token) {
      setStatusError('Votre session a expir\u00e9. Reconnectez-vous.');
      setStatus(null);
      setStatusLoading(false);
      return Promise.resolve();
    }
    setStatusLoading(true);
    setStatusError(null);
    return fetchPredictionsStatus(token, signal)
      .then((result) => {
        if (!signal?.aborted) setStatus(result);
      })
      .catch((reason: unknown) => {
        if (!signal?.aborted) {
          setStatusError(toUserMessage(reason, 'Impossible de charger le statut des pr\u00e9dictions.'));
          setStatus(null);
        }
      })
      .finally(() => {
        if (!signal?.aborted) setStatusLoading(false);
      });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadStatus(controller.signal);
    return () => controller.abort();
  }, [loadStatus, refreshKey]);

  useEffect(() => {
    const controller = new AbortController();
    const requestId = ++historyRequest.current;
    const token = readAccessToken();
    if (!token) {
      setHistoryError('Votre session a expir\u00e9. Reconnectez-vous.');
      setHistory(null);
      setHistoryLoading(false);
      return () => controller.abort();
    }
    setHistoryLoading(true);
    setHistoryError(null);
    fetchPredictions(
      {
        page,
        limit: PAGE_SIZE,
        session: sessionFilter === 'ALL' ? undefined : sessionFilter,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        direction: directionFilter === 'ALL' ? undefined : directionFilter,
        from: from || undefined,
        to: to || undefined,
      },
      token,
      controller.signal,
    )
      .then((result) => {
        if (requestId === historyRequest.current) setHistory(result);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted && requestId === historyRequest.current) {
          setHistoryError(toUserMessage(reason, "Impossible de charger l'historique des pr\u00e9dictions."));
          setHistory(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted && requestId === historyRequest.current) setHistoryLoading(false);
      });
    return () => controller.abort();
  }, [page, sessionFilter, statusFilter, directionFilter, from, to, refreshKey]);

  function resetFilters() {
    setSessionFilter('ALL');
    setStatusFilter('ALL');
    setDirectionFilter('ALL');
    setFrom('');
    setTo('');
    setPage(1);
  }

  async function handleShowEvidence(prediction: PublicMarketPrediction) {
    setSelected(prediction);
    setEvidence(null);
    setEvidenceError(null);
    const token = readAccessToken();
    if (!token) {
      setEvidenceError('Votre session a expir\u00e9. Reconnectez-vous.');
      return;
    }
    setEvidenceLoadingId(prediction.id);
    try {
      const result = await fetchPredictionEvidence(prediction.id, token);
      setEvidence(result);
    } catch (reason) {
      setEvidenceError(toUserMessage(reason, "Impossible de charger l'evidence."));
    } finally {
      setEvidenceLoadingId(null);
    }
  }

  function toggleGenerateSession(session: PredictionSession) {
    setGenerateSessions((current) =>
      current.includes(session) ? current.filter((value) => value !== session) : [...current, session].filter((value) => SESSION_SET.has(value)).sort((a, b) => PREDICTION_SESSION_ORDER.indexOf(a) - PREDICTION_SESSION_ORDER.indexOf(b)),
    );
  }

  async function handleGenerate() {
    if (generating) return;
    const token = readAccessToken();
    if (!token) {
      setGenerateError('Votre session a expiré. Reconnectez-vous.');
      return;
    }
    if (generateSessions.length === 0) {
      setGenerateError('Sélectionnez au moins une session.');
      return;
    }
    const payload: GeneratePredictionsInput = { sessions: generateSessions };
    if (generateReferenceDate) payload.referenceDate = generateReferenceDate;

    setGenerating(true);
    setGenerateError(null);
    setGenerateNotice(null);
    try {
      const result = await generatePredictions(token, payload);
      setGenerateNotice(`${result.predictions.length} prédiction(s) générée(s) pour ${result.referenceDate.slice(0, 10)}.`);
      setRefreshKey((key) => key + 1);
    } catch (reason) {
      setGenerateError(toUserMessage(reason, 'Génération impossible.'));
    } finally {
      setGenerating(false);
    }
  }

  return (
    <>
      <section className="welcome pred-header">
        <div>
          <div className="eyebrow"><span /> PREDICTIONS XAUUSD</div>
          <h1>Prédictions</h1>
          <p>Prédictions de session issues du moteur fondamental, avec preuves et historique.</p>
        </div>
        <div className="pred-header-actions">
          <button type="button" className="newspage-sync-button" onClick={() => setRefreshKey((key) => key + 1)} disabled={statusLoading || historyLoading}>
            <RefreshCw size={14} className={statusLoading || historyLoading ? 'spin' : undefined} />
            Actualiser
          </button>
        </div>
      </section>

      <section className="panel pred-status-panel">
        <div className="fa-panel-head">
          <div>
            <div className="eyebrow small-eyebrow">MOTEUR & WORKER</div>
            <h2>Statut de génération</h2>
          </div>
          <Sparkles size={17} />
        </div>
        {statusLoading && !status ? (
          <PanelState variant="loading" title="Chargement du statut..." message="Lecture du statut des prédictions." />
        ) : statusError ? (
          <div className="newspage-error">
            <PanelState variant="error" title="Statut indisponible" message={statusError} />
            <button type="button" className="newspage-retry" onClick={() => setRefreshKey((key) => key + 1)}><RefreshCw size={13} /> Réessayer</button>
          </div>
        ) : status ? (
          <div className="pred-status-grid">
            <div className="pred-status-item"><span>Moteur</span><b>{status.engineVersion}</b></div>
            <div className="pred-status-item">
              <span>Génération automatique</span>
              <b>{status.automaticGeneration.available ? 'Disponible' : 'Indisponible'}</b>
              {!status.automaticGeneration.available && status.automaticGeneration.reason ? (
                <small>{status.automaticGeneration.reason}</small>
              ) : null}
            </div>
            <div className="pred-status-item"><span>Dernière génération</span><b>{status.automaticGeneration.lastGeneratedAt ? formatUtcDateTime(status.automaticGeneration.lastGeneratedAt) : '—'}</b></div>
            <div className="pred-status-item"><span>Statut généré le</span><b>{formatUtcDateTime(status.generatedAt)}</b></div>
          </div>
        ) : null}

        {isAdmin ? (
          <div className="pred-generate">
            <div className="pred-generate-head">
              <div>
                <b>Génération manuelle (ADMIN)</b>
                <p>Déclenche la génération pour les sessions sélectionnées. Aucune écriture en double (idempotent).</p>
              </div>
            </div>
            <div className="pred-generate-controls">
              <div className="pred-session-pills" aria-label="Sessions à générer">
                {PREDICTION_SESSION_ORDER.map((session) => (
                  <label key={session} className={`pred-pill${generateSessions.includes(session) ? ' is-active' : ''}`}>
                    <input type="checkbox" checked={generateSessions.includes(session)} onChange={() => toggleGenerateSession(session)} />
                    {session}
                  </label>
                ))}
              </div>
              <label className="fa-field pred-generate-date">
                <span><CalendarDays size={12} /> Date de référence (UTC)</span>
                <input type="date" value={generateReferenceDate} onChange={(event) => setGenerateReferenceDate(event.target.value)} />
              </label>
              <button type="button" className="newspage-sync-button" onClick={handleGenerate} disabled={generating || generateSessions.length === 0}>
                <Sparkles size={14} className={generating ? 'spin' : undefined} />
                {generating ? 'Génération...' : 'Générer'}
              </button>
            </div>
            {generateError ? <div className="newspage-alert" role="alert">{generateError}</div> : null}
            {generateNotice ? <div className="newspage-alert newspage-alert--notice" role="status">{generateNotice}</div> : null}
          </div>
        ) : (
          <p className="pred-readonly-note">Mode lecture seule. La génération est réservée aux administrateurs.</p>
        )}
      </section>

      <section className="panel">
        <div className="fa-panel-head">
          <div>
            <div className="eyebrow small-eyebrow">DERNIÈRES PRÉDICTIONS</div>
            <h2>Sessions ASIAN / LONDON / NEW_YORK</h2>
          </div>
        </div>

        {statusLoading && !status ? (
          <PanelState variant="loading" title="Chargement des prédictions..." />
        ) : statusError ? null : latestPredictions.length === 0 ? (
          <PanelState variant="empty" title="Aucune prédiction disponible" message="Aucune prédiction n'a encore été générée pour les sessions suivies." />
        ) : (
          <div className="pred-latest-grid">
            {latestPredictions.map((prediction) => (
              <PredictionCard
                key={prediction.id}
                prediction={prediction}
                onShowEvidence={(id) => {
                  const found = latestPredictions.find((item) => item.id === id);
                  if (found) void handleShowEvidence(found);
                }}
                evidenceLoading={evidenceLoadingId === prediction.id}
              />
            ))}
          </div>
        )}

        {status?.sessions ? (
          <div className="pred-session-windows">
            {status.sessions.map((session) => (
              <div key={session.session} className="pred-window-row">
                <b>{session.session}</b>
                <span>Fenêtre {formatUtcDateTime(session.windowStart)} → {formatUtcDateTime(session.windowEnd)}</span>
                <span>Cutoff {formatUtcDateTime(session.dataCutoffAt)}</span>
                <span className={session.cutoffReached ? 'pred-window-ok' : 'pred-window-wait'}>
                  {session.cutoffReached ? 'Cutoff atteint' : 'En attente du cutoff'}
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <section className="panel">
        <div className="fa-panel-head">
          <div>
            <div className="eyebrow small-eyebrow">HISTORIQUE</div>
            <h2>Historique des prédictions</h2>
          </div>
        </div>

        <div className="fa-filters pred-filters">
          <label className="fa-field">
            <span>Session</span>
            <select value={sessionFilter} onChange={(event) => { setSessionFilter(event.target.value as PredictionSession | 'ALL'); setPage(1); }}>
              {PREDICTION_SESSION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label className="fa-field">
            <span>Statut</span>
            <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value as MarketPredictionStatus | 'ALL'); setPage(1); }}>
              {PREDICTION_STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label className="fa-field">
            <span>Direction</span>
            <select value={directionFilter} onChange={(event) => { setDirectionFilter(event.target.value as PredictionDirection | 'ALL'); setPage(1); }}>
              {PREDICTION_DIRECTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label className="fa-field">
            <span><CalendarDays size={12} /> Du</span>
            <input type="date" value={from} max={to || undefined} onChange={(event) => { setFrom(event.target.value); setPage(1); }} />
          </label>
          <label className="fa-field">
            <span><CalendarDays size={12} /> Au</span>
            <input type="date" value={to} min={from || undefined} onChange={(event) => { setTo(event.target.value); setPage(1); }} />
          </label>
          <button className="fa-reset" type="button" onClick={resetFilters} disabled={!hasFilters}>
            <RotateCcw size={13} /> Réinitialiser
          </button>
        </div>

        <div className="fa-result-head">
          <span>{pagination ? `${pagination.total} prédiction${pagination.total > 1 ? 's' : ''}` : 'Chargement...'}</span>
          {pagination && pagination.total > 0 ? <span>Page {pagination.page} sur {pagination.totalPages}</span> : null}
        </div>

        <div aria-busy={historyLoading}>
          {historyLoading ? (
            <PanelState variant="loading" title="Chargement de l'historique..." />
          ) : historyError ? (
            <div className="newspage-error">
              <PanelState variant="error" title="Historique indisponible" message={historyError} />
              <button type="button" className="newspage-retry" onClick={() => setRefreshKey((key) => key + 1)}><RefreshCw size={13} /> Réessayer</button>
            </div>
          ) : !history || history.data.length === 0 ? (
            <div className="newspage-empty">
              <PanelState variant="empty" title="Aucune prédiction" message={hasFilters ? 'Aucune prédiction ne correspond à ces filtres.' : "L'historique est vide pour le moment."} />
            </div>
          ) : (
            <div className="pred-history-list">
              {history.data.map((prediction) => (
                <button
                  key={prediction.id}
                  type="button"
                  className={`pred-history-row${selected?.id === prediction.id ? ' is-selected' : ''}`}
                  onClick={() => { void handleShowEvidence(prediction); }}
                >
                  <span className="pred-history-main">
                    <span className="pred-history-meta">
                      <PredictionStatusBadge status={prediction.status} />
                      <PredictionDirectionBadge direction={prediction.direction} />
                      <span>{prediction.session}</span>
                      <span>{formatUtcDateTime(prediction.generatedAt)}</span>
                    </span>
                    <b>{prediction.explanation}</b>
                    <span className="pred-history-sub">Confiance {prediction.confidence}% · Preuves {prediction.evidenceCount} · Moteur {prediction.engineVersion}</span>
                  </span>
                  <span className="pred-history-probs">
                    {prediction.probabilities
                      ? `H ${prediction.probabilities.bullish}% / B ${prediction.probabilities.bearish}% / N ${prediction.probabilities.neutral}%`
                      : 'Probabilités —'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {pagination && pagination.total > 0 ? (
          <nav className="newspage-pagination" aria-label="Pagination des prédictions">
            <button type="button" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={!pagination.hasPrev || historyLoading}>
              <ChevronLeft size={14} /> Précédent
            </button>
            <span>Page {pagination.page} / {pagination.totalPages}</span>
            <button type="button" onClick={() => setPage((value) => value + 1)} disabled={!pagination.hasNext || historyLoading}>
              Suivant <ChevronRight size={14} />
            </button>
          </nav>
        ) : null}
      </section>

      {selected ? (
        <section className="panel pred-detail-panel">
          <div className="fa-panel-head">
            <div>
              <div className="eyebrow small-eyebrow">DÉTAIL / EVIDENCE</div>
              <h2>Prédiction {selected.session}</h2>
              <p>{formatUtcDateTime(selected.generatedAt)} · {selected.engineVersion}</p>
            </div>
            <button type="button" className="fa-detail-close" onClick={() => { setSelected(null); setEvidence(null); setEvidenceError(null); }} aria-label="Fermer le détail">
              <X size={15} />
            </button>
          </div>

          <div className="pred-detail-badges">
            <PredictionStatusBadge status={selected.status} />
            <PredictionDirectionBadge direction={selected.direction} />
          </div>

          <div className="pred-detail-grid">
            <div><span>Référence</span><b>{selected.referenceDate.slice(0, 10)}</b></div>
            <div><span>Cutoff données</span><b>{formatUtcDateTime(selected.dataCutoffAt)}</b></div>
            <div><span>Fenêtre</span><b>{formatUtcDateTime(selected.windowStart)} → {formatUtcDateTime(selected.windowEnd)}</b></div>
            <div><span>Confiance</span><b>{selected.confidence}%</b></div>
            <div><span>Preuves</span><b>{selected.evidenceCount}</b></div>
            <div><span>Probabilités</span><b>{selected.probabilities ? `H ${selected.probabilities.bullish}% / B ${selected.probabilities.bearish}% / N ${selected.probabilities.neutral}%` : '—'}</b></div>
          </div>

          <p className="pred-explanation">{selected.explanation}</p>
          {selected.insufficientReasons.length > 0 ? (
            <div className="pred-insufficient">
              <div className="pred-insufficient-title"><span>Raisons d'insuffisance</span></div>
              <ul>{selected.insufficientReasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
            </div>
          ) : null}

          <div className="pred-card-section">
            <div className="pred-card-section-title">Evidence (facteurs contributifs)</div>
            {evidenceLoadingId === selected.id ? (
              <PanelState variant="loading" title="Chargement de l'evidence..." />
            ) : evidenceError ? (
              <div className="newspage-error">
                <PanelState variant="error" title="Evidence indisponible" message={evidenceError} />
                <button type="button" className="newspage-retry" onClick={() => { void handleShowEvidence(selected); }}><RefreshCw size={13} /> Réessayer</button>
              </div>
            ) : (
              <PredictionFactorList factors={(evidence?.predictionId === selected.id ? evidence.factors : selected.factors)} />
            )}
          </div>
        </section>
      ) : null}
    </>
  );
}
