import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BrainCircuit,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleSlash2,
  Database,
  Gauge,
  History,
  RefreshCw,
  RotateCcw,
  SearchX,
  Timer,
  X,
} from 'lucide-react';
import {
  fetchFundamentalAnalysisStats,
  fetchFundamentalAnalysisStatus,
  fetchLatestFundamentalAnalyses,
  type FundamentalAnalysisPipelineStatus,
  type FundamentalAnalysisStats,
  type FundamentalAnalysisStatus,
  type FundamentalGoldImpact,
  type FundamentalImpactLevel,
  type FundamentalSentiment,
  type LatestFundamentalAnalysesPage,
  type LatestFundamentalAnalysis,
} from '../api/fundamentalAnalysis';
import {
  FUNDAMENTAL_GOLD_IMPACT_OPTIONS,
  FUNDAMENTAL_IMPACT_LEVEL_OPTIONS,
  FUNDAMENTAL_SENTIMENT_OPTIONS,
  FUNDAMENTAL_STATUS_OPTIONS,
} from '../constants/fundamentalAnalysis';
import AnalysisDetails from '../components/fundamental-analysis/AnalysisDetails';
import {
  FundamentalGoldImpactBadge,
  FundamentalImpactBadge,
  FundamentalSentimentBadge,
  FundamentalStatusBadge,
} from '../components/fundamental-analysis/FundamentalBadges';
import PanelState from '../components/dashboard/PanelState';
import { formatUtcDateTime } from '../lib/format';
import { newsCategoryLabel } from '../constants/news';
import type { NewsCategory } from '../api/news';

const PAGE_SIZE = 15;

function formatInteger(value: number | undefined) {
  return value == null ? '—' : new Intl.NumberFormat('fr-FR').format(value);
}

function formatRate(value: number | undefined) {
  return value == null ? '—' : `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(value)} %`;
}

export default function FundamentalAnalysisPage() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [modelInput, setModelInput] = useState('');
  const [promptVersionInput, setPromptVersionInput] = useState('');
  const [model, setModel] = useState('');
  const [promptVersion, setPromptVersion] = useState('');
  const [status, setStatus] = useState<FundamentalAnalysisStatus | 'ALL'>('ALL');
  const [sentiment, setSentiment] = useState<FundamentalSentiment | 'ALL'>('ALL');
  const [goldImpact, setGoldImpact] = useState<FundamentalGoldImpact | 'ALL'>('ALL');
  const [impactLevel, setImpactLevel] = useState<FundamentalImpactLevel | 'ALL'>('ALL');
  const [page, setPage] = useState(1);
  const [stats, setStats] = useState<FundamentalAnalysisStats | null>(null);
  const [pipeline, setPipeline] = useState<FundamentalAnalysisPipelineStatus | null>(null);
  const [latest, setLatest] = useState<LatestFundamentalAnalysesPage | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [pipelineLoading, setPipelineLoading] = useState(true);
  const [latestLoading, setLatestLoading] = useState(true);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [pipelineError, setPipelineError] = useState<string | null>(null);
  const [latestError, setLatestError] = useState<string | null>(null);
  const [selected, setSelected] = useState<LatestFundamentalAnalysis | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const latestRequest = useRef(0);

  const hasFilters = Boolean(
    from || to || modelInput || promptVersionInput || status !== 'ALL' || sentiment !== 'ALL' ||
    goldImpact !== 'ALL' || impactLevel !== 'ALL',
  );
  const refreshing = statsLoading || pipelineLoading || latestLoading;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setModel(modelInput.trim());
      setPromptVersion(promptVersionInput.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [modelInput, promptVersionInput]);

  useEffect(() => {
    const controller = new AbortController();
    setStatsLoading(true);
    setStatsError(null);
    fetchFundamentalAnalysisStats(
      {
        from: from || undefined,
        to: to || undefined,
        model: model || undefined,
        promptVersion: promptVersion || undefined,
      },
      controller.signal,
    )
      .then((result) => setStats(result))
      .catch((reason: Error) => {
        if (!controller.signal.aborted) {
          setStatsError(reason.message);
          setStats(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setStatsLoading(false);
      });
    return () => controller.abort();
  }, [from, to, model, promptVersion, refreshKey]);

  useEffect(() => {
    const controller = new AbortController();
    setPipelineLoading(true);
    setPipelineError(null);
    fetchFundamentalAnalysisStatus(controller.signal)
      .then((result) => setPipeline(result))
      .catch((reason: Error) => {
        if (!controller.signal.aborted) {
          setPipelineError(reason.message);
          setPipeline(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setPipelineLoading(false);
      });
    return () => controller.abort();
  }, [refreshKey]);

  useEffect(() => {
    const controller = new AbortController();
    const requestId = ++latestRequest.current;
    setLatestLoading(true);
    setLatestError(null);

    fetchLatestFundamentalAnalyses(
      {
        page,
        limit: PAGE_SIZE,
        from: from || undefined,
        to: to || undefined,
        model: model || undefined,
        promptVersion: promptVersion || undefined,
        status: status === 'ALL' ? undefined : status,
        sentiment: sentiment === 'ALL' ? undefined : sentiment,
        goldImpact: goldImpact === 'ALL' ? undefined : goldImpact,
        impactLevel: impactLevel === 'ALL' ? undefined : impactLevel,
      },
      controller.signal,
    )
      .then((result) => {
        if (requestId === latestRequest.current) setLatest(result);
      })
      .catch((reason: Error) => {
        if (!controller.signal.aborted && requestId === latestRequest.current) {
          setLatestError(reason.message);
          setLatest(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted && requestId === latestRequest.current) setLatestLoading(false);
      });

    return () => controller.abort();
  }, [page, from, to, model, promptVersion, status, sentiment, goldImpact, impactLevel, refreshKey]);

  function resetFilters() {
    setFrom('');
    setTo('');
    setModelInput('');
    setPromptVersionInput('');
    setModel('');
    setPromptVersion('');
    setStatus('ALL');
    setSentiment('ALL');
    setGoldImpact('ALL');
    setImpactLevel('ALL');
    setPage(1);
    setSelected(null);
  }

  function resetPageAndSelection() {
    setPage(1);
    setSelected(null);
  }

  const pagination = latest?.pagination;

  return (
    <>
      <section className="welcome fa-welcome">
        <div>
          <div className="eyebrow"><span /> ANALYSE FONDAMENTALE · XAUUSD</div>
          <h1>Analyses fondamentales</h1>
          <p>Couverture, file de traitement et versions d’analyse issues de la base.</p>
        </div>
        <div className="fa-actions">
          {stats?.generatedAt ? (
            <span className="fa-generated">Généré le {formatUtcDateTime(stats.generatedAt)}</span>
          ) : null}
          <button
            type="button"
            className="newspage-sync-button"
            onClick={() => setRefreshKey((key) => key + 1)}
            disabled={refreshing}
          >
            <RefreshCw size={14} className={refreshing ? 'spin' : undefined} />
            {refreshing ? 'Actualisation…' : 'Actualiser'}
          </button>
        </div>
      </section>

      {statsError ? (
        <div className="newspage-alert" role="alert">{statsError}</div>
      ) : null}

      <section className="fa-stats" aria-label="Couverture des analyses fondamentales">
        <div className="fa-stat">
          <span><Database size={13} /> Analyses totales</span>
          <b>{formatInteger(stats?.analyses.total)}</b>
          <small>{formatInteger(stats?.articles.eligible)} articles éligibles</small>
        </div>
        <div className="fa-stat">
          <span><CheckCircle2 size={13} /> Analyses réussies</span>
          <b>{formatInteger(stats?.analyses.success)}</b>
          <small>{formatRate(stats?.rates.successRate)} de succès</small>
        </div>
        <div className="fa-stat">
          <span><AlertTriangle size={13} /> Échecs</span>
          <b>{formatInteger(stats?.analyses.failed)}</b>
          <small>{formatRate(stats?.rates.failureRate)} d’échec</small>
        </div>
        <div className="fa-stat">
          <span><Timer size={13} /> En attente / en cours</span>
          <b>{stats ? formatInteger(stats.analyses.pending + stats.analyses.running) : '—'}</b>
          <small>{formatInteger(stats?.analyses.pending)} en attente</small>
        </div>
        <div className="fa-stat">
          <span><Gauge size={13} /> Couverture</span>
          <b>{formatRate(stats?.rates.coverageRate)}</b>
          <small>{formatInteger(stats?.articles.analyzed)} articles analysés</small>
        </div>
        <div className="fa-stat">
          <span><History size={13} /> Activité 7 jours</span>
          <b>{formatInteger(stats?.activity.last7Days)}</b>
          <small>{formatInteger(stats?.activity.today)} aujourd’hui</small>
        </div>
      </section>

      <div className="fa-overview-grid">
        <section className="panel fa-pipeline">
          <div className="fa-panel-head">
            <div>
              <div className="eyebrow small-eyebrow">FILE DE TRAITEMENT</div>
              <h2>Pipeline</h2>
            </div>
            <Activity size={17} />
          </div>

          {pipelineLoading && !pipeline ? (
            <PanelState variant="loading" title="Chargement du pipeline…" message="Lecture des compteurs en base." />
          ) : pipelineError ? (
            <div>
              <PanelState variant="error" title="Pipeline indisponible" message={pipelineError} />
              <button type="button" className="newspage-retry" onClick={() => setRefreshKey((key) => key + 1)}>
                <RefreshCw size={13} /> Réessayer
              </button>
            </div>
          ) : pipeline ? (
            <>
              <div className={`fa-worker-note fa-worker-note--${pipeline.worker.state.toLowerCase()}`}>
                <AlertTriangle size={15} />
                <div>
                  <b>Worker : {pipeline.worker.state === 'UNAVAILABLE' ? 'état non exposé' : pipeline.worker.enabled ? 'activé' : 'désactivé'}</b>
                  <span>
                    {pipeline.worker.state === 'UNAVAILABLE'
                      ? pipeline.worker.reason
                      : 'État transmis par l’instance API.'}
                  </span>
                </div>
              </div>

              <div className="fa-pipeline-metrics">
                <div>
                  <span>En attente dues</span>
                  <b>{formatInteger(pipeline.database.pendingQueueSize)}</b>
                </div>
                <div>
                  <span>Reprises éligibles</span>
                  <b>{formatInteger(pipeline.database.retryEligibleFailures)}</b>
                </div>
                <div>
                  <span>Échecs épuisés</span>
                  <b>{formatInteger(pipeline.database.exhaustedFailures)}</b>
                </div>
                <div>
                  <span>En cours</span>
                  <b>{formatInteger(pipeline.database.counts.running)}</b>
                </div>
              </div>

              <dl className="fa-pipeline-dates">
                <div><dt>Plus ancienne attente</dt><dd>{pipeline.database.oldestPendingAt ? formatUtcDateTime(pipeline.database.oldestPendingAt) : '—'}</dd></div>
                <div><dt>Dernier succès</dt><dd>{pipeline.database.latestSuccessAt ? formatUtcDateTime(pipeline.database.latestSuccessAt) : '—'}</dd></div>
                <div><dt>Dernier échec</dt><dd>{pipeline.database.latestFailedAt ? formatUtcDateTime(pipeline.database.latestFailedAt) : '—'}</dd></div>
              </dl>
            </>
          ) : null}
        </section>

        <section className="panel fa-status-panel">
          <div className="fa-panel-head">
            <div>
              <div className="eyebrow small-eyebrow">RÉPARTITION</div>
              <h2>Statuts</h2>
            </div>
            <CircleSlash2 size={17} />
          </div>
          {stats ? (
            <div className="fa-status-list">
              {FUNDAMENTAL_STATUS_OPTIONS.filter((option) => option.value !== 'ALL').map((option) => {
                const value = option.value as FundamentalAnalysisStatus;
                return (
                  <div key={value}>
                    <FundamentalStatusBadge status={value} />
                    <b>{formatInteger(stats.analyses.byStatus[value])}</b>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="fa-status-empty">Statistiques en cours de chargement.</p>
          )}
          {stats ? (
            <div className="fa-activity-grid">
              <div><span>Aujourd’hui</span><b>{formatInteger(stats.activity.today)}</b></div>
              <div><span>7 jours</span><b>{formatInteger(stats.activity.last7Days)}</b></div>
              <div><span>30 jours</span><b>{formatInteger(stats.activity.last30Days)}</b></div>
            </div>
          ) : null}
        </section>
      </div>

      <section className="panel fa-latest-panel">
        <div className="fa-panel-head fa-latest-head">
          <div>
            <div className="eyebrow small-eyebrow">DERNIÈRES VERSIONS</div>
            <h2>Analyses récentes</h2>
            <p>Tri serveur par dernière mise à jour, sans données internes.</p>
          </div>
          <BrainCircuit size={18} />
        </div>

        <div className="fa-filters">
          <label className="fa-search">
            <BrainCircuit size={14} />
            <input
              type="text"
              value={modelInput}
              maxLength={64}
              onChange={(event) => setModelInput(event.target.value)}
              placeholder="Modèle (ex. gemini-3.5-flash-lite)"
              aria-label="Filtrer par modèle"
            />
          </label>

          <label className="fa-field">
            <span>Version du prompt</span>
            <input
              type="text"
              value={promptVersionInput}
              maxLength={32}
              onChange={(event) => setPromptVersionInput(event.target.value)}
              placeholder="fundamental-v1"
            />
          </label>

          <label className="fa-field">
            <span><CalendarDays size={12} /> Du</span>
            <input
              type="date"
              value={from}
              max={to || undefined}
              onChange={(event) => {
                setFrom(event.target.value);
                resetPageAndSelection();
              }}
            />
          </label>

          <label className="fa-field">
            <span><CalendarDays size={12} /> Au</span>
            <input
              type="date"
              value={to}
              min={from || undefined}
              onChange={(event) => {
                setTo(event.target.value);
                resetPageAndSelection();
              }}
            />
          </label>

          <label className="fa-field">
            <span>Statut</span>
            <select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as FundamentalAnalysisStatus | 'ALL');
                resetPageAndSelection();
              }}
            >
              {FUNDAMENTAL_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>

          <label className="fa-field">
            <span>Sentiment</span>
            <select
              value={sentiment}
              onChange={(event) => {
                setSentiment(event.target.value as FundamentalSentiment | 'ALL');
                resetPageAndSelection();
              }}
            >
              {FUNDAMENTAL_SENTIMENT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>

          <label className="fa-field">
            <span>Impact or</span>
            <select
              value={goldImpact}
              onChange={(event) => {
                setGoldImpact(event.target.value as FundamentalGoldImpact | 'ALL');
                resetPageAndSelection();
              }}
            >
              {FUNDAMENTAL_GOLD_IMPACT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>

          <label className="fa-field">
            <span>Niveau</span>
            <select
              value={impactLevel}
              onChange={(event) => {
                setImpactLevel(event.target.value as FundamentalImpactLevel | 'ALL');
                resetPageAndSelection();
              }}
            >
              {FUNDAMENTAL_IMPACT_LEVEL_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>

          <button className="fa-reset" type="button" onClick={resetFilters} disabled={!hasFilters}>
            <RotateCcw size={13} /> Réinitialiser
          </button>
        </div>

        <div className="fa-result-head">
          <span>
            {pagination
              ? `${formatInteger(pagination.total)} analyse${pagination.total > 1 ? 's' : ''}`
              : 'Chargement…'}
          </span>
          {pagination && pagination.total > 0 ? (
            <span>Page {pagination.page} sur {pagination.totalPages}</span>
          ) : null}
        </div>

        <div className="fa-analysis-list" aria-busy={latestLoading}>
          {latestLoading ? (
            <PanelState variant="loading" title="Chargement des analyses…" message="Lecture des dernières versions." />
          ) : latestError ? (
            <div className="newspage-error">
              <PanelState variant="error" title="Analyses indisponibles" message={latestError} />
              <button type="button" className="newspage-retry" onClick={() => setRefreshKey((key) => key + 1)}>
                <RefreshCw size={13} /> Réessayer
              </button>
            </div>
          ) : !latest || latest.data.length === 0 ? (
            <div className="newspage-empty">
              <PanelState
                variant="empty"
                icon={SearchX}
                title="Aucune analyse"
                message={hasFilters ? 'Aucune analyse ne correspond à ces filtres.' : 'Aucune analyse fondamentale n’est encore enregistrée.'}
              />
              {hasFilters ? (
                <button type="button" className="newspage-retry" onClick={resetFilters}>
                  <RotateCcw size={13} /> Effacer les filtres
                </button>
              ) : null}
            </div>
          ) : (
            latest.data.map((analysis) => (
              <button
                key={analysis.id}
                type="button"
                className={`fa-analysis-row${selected?.id === analysis.id ? ' is-selected' : ''}`}
                onClick={() => setSelected((current) => current?.id === analysis.id ? null : analysis)}
                aria-pressed={selected?.id === analysis.id}
              >
                <span className="fa-analysis-row-main">
                  <span className="fa-analysis-row-meta">
                    <FundamentalStatusBadge status={analysis.status} />
                    <span>{formatUtcDateTime(analysis.analyzedAt ?? analysis.updatedAt)}</span>
                    <span>{newsCategoryLabel(analysis.article.category as NewsCategory)}</span>
                  </span>
                  <b>{analysis.article.title}</b>
                  <span className="fa-analysis-row-source">
                    {analysis.article.sourceName ?? 'Source externe'}
                    {analysis.summary ? ` · ${analysis.summary}` : ''}
                  </span>
                </span>
                <span className="fa-analysis-row-side">
                  <span className="fa-analysis-row-tags">
                    <FundamentalSentimentBadge sentiment={analysis.sentiment} />
                    <FundamentalGoldImpactBadge impact={analysis.goldImpact} />
                    <FundamentalImpactBadge level={analysis.impactLevel} />
                  </span>
                  <span className="fa-analysis-row-foot">
                    {analysis.confidence == null ? 'Confiance —' : `Confiance ${analysis.confidence} %`}
                    <i />
                    {analysis.model}
                    <i />
                    {analysis.promptVersion}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>

        {pagination && pagination.total > 0 ? (
          <nav className="newspage-pagination" aria-label="Pagination des analyses fondamentales">
            <button type="button" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={!pagination.hasPrev || latestLoading}>
              <ChevronLeft size={14} /> Précédent
            </button>
            <span>Page {pagination.page} / {pagination.totalPages}</span>
            <button type="button" onClick={() => setPage((value) => value + 1)} disabled={!pagination.hasNext || latestLoading}>
              Suivant <ChevronRight size={14} />
            </button>
          </nav>
        ) : null}
      </section>

      {selected ? (
        <section className="panel fa-detail-panel">
          <div className="fa-panel-head">
            <div>
              <div className="eyebrow small-eyebrow">VERSION SÉLECTIONNÉE</div>
              <h2>{selected.article.title}</h2>
              <p>
                {selected.article.sourceName ?? 'Source externe'}
                {selected.article.sourceUrl ? (
                  <>
                    {' · '}
                    <a href={selected.article.sourceUrl} target="_blank" rel="noopener noreferrer">
                      Ouvrir la source <ArrowUpRight size={11} />
                    </a>
                  </>
                ) : null}
              </p>
            </div>
            <button type="button" className="fa-detail-close" onClick={() => setSelected(null)} aria-label="Fermer le détail">
              <X size={15} />
            </button>
          </div>

          <div className="fa-detail-tags">
            <FundamentalStatusBadge status={selected.status} />
            <FundamentalSentimentBadge sentiment={selected.sentiment} />
            <FundamentalGoldImpactBadge impact={selected.goldImpact} />
            <FundamentalImpactBadge level={selected.impactLevel} />
          </div>
          <AnalysisDetails analysis={selected} />
        </section>
      ) : null}
    </>
  );
}
