import { useEffect, useRef, useState } from 'react';
import { BrainCircuit, ChevronDown, ChevronUp, RefreshCw, Sparkles } from 'lucide-react';
import {
  fetchArticleAnalysisStatus,
  triggerArticleAnalysis,
  type ArticleAnalysisStatus,
} from '../../api/fundamentalAnalysis';
import { ApiRequestError } from '../../api/http';
import { readAccessToken } from '../../api/session';
import {
  FundamentalGoldImpactBadge,
  FundamentalImpactBadge,
  FundamentalSentimentBadge,
  FundamentalStatusBadge,
} from '../fundamental-analysis/FundamentalBadges';
import AnalysisDetails from '../fundamental-analysis/AnalysisDetails';

export default function NewsAnalysis({
  articleId,
  isAdmin,
}: {
  articleId: string;
  isAdmin: boolean;
}) {
  const [status, setStatus] = useState<ArticleAnalysisStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const analysisInFlight = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetchArticleAnalysisStatus(articleId, controller.signal)
      .then((result) => setStatus(result))
      .catch((reason: Error) => {
        if (!controller.signal.aborted) setError(reason.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [articleId, reloadKey]);

  async function handleAnalyze() {
    if (analysisInFlight.current) return;
    const token = readAccessToken();
    if (!token) {
      setActionError('Votre session a expiré. Reconnectez-vous pour lancer une analyse.');
      return;
    }

    analysisInFlight.current = true;
    setAnalyzing(true);
    setActionError(null);
    try {
      const analysis = await triggerArticleAnalysis(articleId, token);
      setStatus((current) => current ? {
        ...current,
        status: analysis.status,
        hasAnalysis: true,
        hasSuccessfulAnalysis: current.hasSuccessfulAnalysis || analysis.status === 'SUCCESS',
        latestAnalysis: analysis,
      } : current);
      setExpanded(true);
      setReloadKey((key) => key + 1);
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : 'Analyse impossible.');
      if (reason instanceof ApiRequestError && reason.status === 409) {
        setReloadKey((key) => key + 1);
      }
    } finally {
      analysisInFlight.current = false;
      setAnalyzing(false);
    }
  }

  const latest = status?.latestAnalysis ?? null;
  const running = status?.status === 'RUNNING' || status?.status === 'PENDING';
  const quickExplanation = latest?.economicExplanation || latest?.confidenceExplanation;

  return (
    <div className="newsfeed-analysis">
      <div className="newsfeed-analysis-head">
        <span className="newsfeed-analysis-title"><BrainCircuit size={13} /> Analyse fondamentale</span>
        {status ? <FundamentalStatusBadge status={status.status} /> : null}
        {status && status.counts.total > 0 ? (
          <span className="newsfeed-analysis-count">
            {status.counts.total} version{status.counts.total > 1 ? 's' : ''}
          </span>
        ) : null}
        <div className="newsfeed-analysis-actions">
          {latest ? (
            <button type="button" className="newsfeed-analysis-link" onClick={() => setExpanded((value) => !value)}>
              {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              {expanded ? 'Masquer' : 'Détails'}
            </button>
          ) : null}
          {isAdmin ? (
            <button
              type="button"
              className="newsfeed-analysis-button"
              onClick={handleAnalyze}
              disabled={analyzing || running}
            >
              {analyzing ? <RefreshCw size={12} className="spin" /> : <Sparkles size={12} />}
              {analyzing ? 'Analyse…' : running ? 'En cours' : status?.status === 'FAILED' ? 'Réessayer' : 'Analyser'}
            </button>
          ) : null}
        </div>
      </div>

      {loading && !status ? <p className="newsfeed-analysis-note">Chargement du statut d’analyse…</p> : null}
      {error ? <p className="newsfeed-analysis-error" role="alert">{error}</p> : null}
      {actionError ? <p className="newsfeed-analysis-error" role="alert">{actionError}</p> : null}

      {latest ? (
        <>
          <div className="newsfeed-analysis-tags">
            <FundamentalSentimentBadge sentiment={latest.sentiment} />
            <FundamentalGoldImpactBadge impact={latest.goldImpact} />
            <FundamentalImpactBadge level={latest.impactLevel} />
            {latest.confidence == null ? null : (
              <span className="newsfeed-analysis-confidence">Confiance {latest.confidence} %</span>
            )}
          </div>
          {quickExplanation ? <p className="newsfeed-analysis-summary">{quickExplanation}</p> : null}
          {expanded ? <AnalysisDetails analysis={latest} compact /> : null}
        </>
      ) : null}

      {status?.status === 'NOT_ANALYZED' ? (
        <p className="newsfeed-analysis-note">Aucune analyse fondamentale enregistrée pour cet article.</p>
      ) : null}
      {status?.status === 'FAILED' ? (
        <p className="newsfeed-analysis-note">La dernière analyse a échoué. Les détails internes ne sont pas exposés.</p>
      ) : null}
      {status?.status === 'SKIPPED' ? (
        <p className="newsfeed-analysis-note">La dernière analyse a été ignorée.</p>
      ) : null}
      {running ? (
        <p className="newsfeed-analysis-note">Une analyse est en cours pour cet article.</p>
      ) : null}
    </div>
  );
}
