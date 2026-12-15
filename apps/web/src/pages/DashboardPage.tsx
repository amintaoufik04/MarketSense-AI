import { useEffect, useRef, useState } from 'react';
import { Activity, ArrowRight, CalendarDays, FileText, Globe2, Newspaper, RefreshCw, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AuthUser } from '../authTypes';
import {
  DASHBOARD_PERIODS,
  buildDemoSnapshot,
  type DashboardPeriod,
  type DashboardSnapshot,
  type Trend,
} from '../data/dashboard';
import {
  fetchNews,
  fetchNewsStats,
  type NewsArticle,
  type NewsCategory,
  type NewsStats,
} from '../api/news';
import { fetchLatestPredictions, type PublicMarketPrediction } from '../api/predictions';
import { readAccessToken } from '../api/session';
import DataStatusBanner from '../components/dashboard/DataStatusBanner';
import MetricCard from '../components/dashboard/MetricCard';
import SessionPredictionCard from '../components/dashboard/SessionPredictionCard';
import NewsFeedItem from '../components/news/NewsFeedItem';
import EconomicEventItem from '../components/dashboard/EconomicEventItem';
import PanelState from '../components/dashboard/PanelState';
import { DataStatusBadge, ImpactBadge, TrendBadge } from '../components/dashboard/Badges';
import { NEWS_CATEGORY_OPTIONS } from '../constants/news';
import { PREDICTION_SESSION_HOURS, PREDICTION_SESSION_LABELS, PREDICTION_SESSION_ORDER } from '../constants/predictions';
import { formatLongDate, formatUtcDateTime } from '../lib/format';

const SENTIMENT_LABELS: Record<Trend, string> = {
  BULLISH: 'Bullish',
  BEARISH: 'Bearish',
  NEUTRAL: 'Neutral',
};

export default function DashboardPage({ user }: { user: AuthUser }) {
  const [period, setPeriod] = useState<DashboardPeriod>('today');
  const [snapshot, setSnapshot] = useState<DashboardSnapshot>(() => buildDemoSnapshot('today'));
  const [loading, setLoading] = useState(false);
  const [newsCategory, setNewsCategory] = useState<NewsCategory | 'ALL'>('ALL');
  const [newsArticles, setNewsArticles] = useState<NewsArticle[]>([]);
  const [newsStats, setNewsStats] = useState<NewsStats | null>(null);
  const [newsLoading, setNewsLoading] = useState(true);
  const [newsError, setNewsError] = useState<string | null>(null);
  const [newsRefreshKey, setNewsRefreshKey] = useState(0);
  const [predictions, setPredictions] = useState<PublicMarketPrediction[]>([]);
  const [predictionsLoading, setPredictionsLoading] = useState(true);
  const [predictionsError, setPredictionsError] = useState<string | null>(null);
  const [predictionsRefreshKey, setPredictionsRefreshKey] = useState(0);
  const loadedPeriod = useRef<DashboardPeriod>('today');

  useEffect(() => {
    if (loadedPeriod.current === period) return;
    setLoading(true);
    const id = window.setTimeout(() => {
      loadedPeriod.current = period;
      setSnapshot(buildDemoSnapshot(period));
      setLoading(false);
    }, 320);
    return () => window.clearTimeout(id);
  }, [period]);

  useEffect(() => {
    const controller = new AbortController();
    setNewsLoading(true);
    setNewsError(null);
    fetchNews(
      {
        page: 1,
        pageSize: 5,
        category: newsCategory === 'ALL' ? undefined : newsCategory,
        sort: 'published_desc',
      },
      controller.signal,
    )
      .then((result) => setNewsArticles(result.data))
      .catch((reason: Error) => {
        if (!controller.signal.aborted) setNewsError(reason.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setNewsLoading(false);
      });
    return () => controller.abort();
  }, [newsCategory, newsRefreshKey]);

  useEffect(() => {
    const controller = new AbortController();
    fetchNewsStats(controller.signal).then(setNewsStats).catch(() => undefined);
    return () => controller.abort();
  }, [newsRefreshKey]);

  useEffect(() => {
    const controller = new AbortController();
    const token = readAccessToken();
    if (!token) {
      setPredictionsError('Votre session a expiré. Reconnectez-vous.');
      setPredictions([]);
      setPredictionsLoading(false);
      return () => controller.abort();
    }
    setPredictionsLoading(true);
    setPredictionsError(null);
    fetchLatestPredictions(token, controller.signal)
      .then((result) => setPredictions(result.data))
      .catch((reason: Error) => {
        if (!controller.signal.aborted) setPredictionsError(reason.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setPredictionsLoading(false);
      });
    return () => controller.abort();
  }, [predictionsRefreshKey]);

  const firstname = user.fullName.split(' ').filter(Boolean)[0] ?? user.fullName;
  const trend = snapshot.sentiment.trend;
  const { positive, neutral, negative } = snapshot.sentiment.breakdown;
  const nextImpact = snapshot.events.nextEventImpact;
  const predictionBySession = new Map(predictions.map((item) => [item.session, item]));
  const latestPredictionGeneratedAt = predictions.reduce<string | null>((latest, prediction) => {
    const generatedAt = prediction.generatedAt;
    if (!generatedAt) return latest;
    if (!latest || Date.parse(generatedAt) > Date.parse(latest)) return generatedAt;
    return latest;
  }, null);
  const predictionsStatus = predictionsError ? 'ERROR' : predictions.length > 0 ? 'REAL' : 'NOT_CONFIGURED';
  const predictionsModelStatus = predictionsError ? 'ERROR' : predictions.length > 0 ? 'REAL' : 'NOT_CONFIGURED';

  return (
    <>
      <section className="welcome dash-header">
        <div>
          <div className="eyebrow"><span /> {formatLongDate(new Date()).toUpperCase()} · XAUUSD</div>
          <h1>Bonjour, {firstname} <span aria-hidden="true">👋</span></h1>
          <p>Voici le point fondamental sur l’or aujourd’hui.</p>
        </div>
        <div className="dash-header-actions">
          <div className="dash-period" role="group" aria-label="Période d’analyse">
            {DASHBOARD_PERIODS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={period === option.value ? 'active' : ''}
                aria-pressed={period === option.value}
                onClick={() => setPeriod(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <DataStatusBanner status={predictionsStatus} modelStatus={predictionsModelStatus} lastGeneratedAt={latestPredictionGeneratedAt} />

      <section className="metric-grid" aria-busy={loading}>
        <MetricCard
          label="Sentiment global"
          icon={Activity}
          tone="green"
          footer={<><span>{snapshot.sentiment.newsAnalyzed} actualités prises en compte</span><DataStatusBadge status="DEMO" /></>}
        >
          <div className="metric-value dash-metric-value">
            {SENTIMENT_LABELS[trend]}
            <TrendBadge trend={trend} />
          </div>
          <div className="dash-sentiment-track" aria-hidden="true">
            <i className="dash-sentiment-positive" style={{ width: `${positive}%` }} />
            <i className="dash-sentiment-neutral" style={{ width: `${neutral}%` }} />
            <i className="dash-sentiment-negative" style={{ width: `${negative}%` }} />
          </div>
          <div className="dash-sentiment-legend">
            <span className="green-text">{positive}% positif</span>
            <span>{neutral}% neutre</span>
            <span className="red-text">{negative}% négatif</span>
          </div>
        </MetricCard>

        <MetricCard
          label="Actualités disponibles"
          icon={Newspaper}
          tone="blue"
          footer={<><span>{newsStats ? `${newsStats.byProvider.marketaux ?? 0} Marketaux · ${newsStats.byProvider.finnhub ?? 0} Finnhub` : 'Flux externe'}</span><DataStatusBadge status={newsStats ? 'REAL' : 'ERROR'} /></>}
        >
          <div className="metric-value dash-metric-value">
            {newsStats ? newsStats.total : '—'}
            <span className="metric-change">Flux externe</span>
          </div>
          <div className="dash-metric-line">
            Dernière publication : {newsStats?.latestPublishedAt ? formatUtcDateTime(newsStats.latestPublishedAt) : '—'}
          </div>
        </MetricCard>

        <MetricCard
          label="Événements importants"
          icon={CalendarDays}
          tone="amber"
          footer={<>Niveau d’impact {nextImpact ? <ImpactBadge impact={nextImpact} /> : '—'}<DataStatusBadge status="DEMO" /></>}
        >
          <div className="metric-value dash-metric-value">
            {String(snapshot.events.count).padStart(2, '0')}
            <span className="tag high">À SURVEILLER</span>
          </div>
          <div className="dash-metric-line">{snapshot.events.nextEvent ?? 'Aucun événement à venir'}</div>
        </MetricCard>

        <MetricCard
          label="Statut des prédictions"
          icon={Zap}
          tone="purple"
          footer={<><ShieldCheck size={13} /> Données issues de l'API prédictions</>}
        >
          <div className="metric-value dash-metric-value dash-model-value">
            <DataStatusBadge status={predictionsModelStatus} />
          </div>
          <div className="dash-model-lines">
            <span>Sessions : <b>{predictions.length} / {PREDICTION_SESSION_ORDER.length}</b></span>
            <span>Source : <b>{predictionsError ? 'Erreur' : predictionsLoading ? 'Chargement' : 'Backend'}</b></span>
          </div>
        </MetricCard>
      </section>

      <section className="panel prediction-panel">
        <div className="section-head">
          <div>
            <div className="eyebrow small-eyebrow">ANALYSE FONDAMENTALE</div>
            <h2>Perspectives par session</h2>
            <p>Trois analyses indépendantes, fondées sur les informations disponibles.</p>
          </div>
          <div className="dash-header-actions">
            {predictionsError ? (
              <button type="button" className="text-button" onClick={() => setPredictionsRefreshKey((key) => key + 1)}>
                <RefreshCw size={13} /> Réessayer
              </button>
            ) : null}
            <Link className="text-button" to="/predictions">Voir toutes les prédictions <ArrowRight size={15} /></Link>
          </div>
        </div>
        <div className="session-grid">
          {PREDICTION_SESSION_ORDER.map((session) => (
            <SessionPredictionCard
              key={session}
              session={session}
              label={PREDICTION_SESSION_LABELS[session]}
              hoursUtc={PREDICTION_SESSION_HOURS[session]}
              prediction={predictionBySession.get(session) ?? null}
              loading={predictionsLoading}
              error={predictionsError}
            />
          ))}
        </div>
        <div className="explain-note">
          <Sparkles size={15} />
          <span>
            {predictionsError
              ? "Les prédictions n'ont pas pu être chargées depuis l'API."
              : predictionsLoading
                ? 'Chargement des prédictions réelles.'
                : predictions.length > 0
                  ? 'Prédictions réelles issues du moteur fondamental.'
                  : "Aucune prédiction réelle disponible pour l'instant."}
          </span>
          <DataStatusBadge status={predictionsStatus} />
        </div>
      </section>

      <div className="lower-grid">
        <section className="panel news-panel">
          <div className="section-head compact">
            <div>
              <div className="eyebrow small-eyebrow">VEILLE FONDAMENTALE</div>
              <h2>Actualités à impact sur l’or</h2>
            </div>
            <Link className="text-button" to="/news">Toutes les actualités <ArrowRight size={15} /></Link>
          </div>

          <div className="dash-news-filter" role="group" aria-label="Filtrer les actualités par catégorie">
            {NEWS_CATEGORY_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={newsCategory === option.value ? 'active' : ''}
                aria-pressed={newsCategory === option.value}
                onClick={() => setNewsCategory(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>

          <div aria-busy={newsLoading}>
            {newsLoading ? (
              <PanelState variant="loading" title="Chargement des actualités…" message="Récupération du flux externe." />
            ) : newsError ? (
              <div className="newspage-error">
                <PanelState variant="error" title="Flux d’actualités indisponible" message={newsError} />
                <button type="button" className="newspage-retry" onClick={() => setNewsRefreshKey((key) => key + 1)}>
                  <RefreshCw size={13} /> Réessayer
                </button>
              </div>
            ) : newsArticles.length === 0 ? (
              <PanelState
                variant="empty"
                icon={Newspaper}
                title="Aucune actualité"
                message={newsCategory === 'ALL' ? 'Aucun article n’a encore été collecté.' : 'Aucune actualité ne correspond à cette catégorie.'}
              />
            ) : (
              <div className="news-list">
                {newsArticles.map((article) => <NewsFeedItem key={article.id} article={article} compact />)}
              </div>
            )}
          </div>
        </section>

        <section className="panel calendar-panel">
          <div className="section-head compact">
            <div>
              <div className="eyebrow small-eyebrow">AGENDA MACROÉCONOMIQUE</div>
              <h2>Agenda macroéconomique</h2>
            </div>
            <Link className="icon-button subtle" to="/calendar" aria-label="Ouvrir le calendrier"><ArrowRight size={16} /></Link>
          </div>

          {loading ? (
            <PanelState variant="loading" title="Chargement du calendrier…" />
          ) : snapshot.calendar.length === 0 ? (
            <PanelState variant="empty" icon={CalendarDays} title="Aucun événement" message="Aucun événement macroéconomique n’est planifié sur cette période." />
          ) : (
            <div className="dash-event-list">
              {snapshot.calendar.map((event) => <EconomicEventItem key={event.id} event={event} />)}
            </div>
          )}

          <div className="calendar-legend">
            <span><i className="high-impact" /> Fort</span>
            <span><i className="medium-impact" /> Modéré</span>
            <span><i className="low-impact" /> Faible</span>
          </div>
          <Link className="calendar-link" to="/calendar">Ouvrir le calendrier <ArrowRight size={14} /></Link>
        </section>
      </div>

      <footer>
        <span><Globe2 size={14} /> Données horodatées en UTC</span>
        <span>MarketSense AI <i /> Plateforme d’aide à la décision</span>
        <Link to="/system-health"><FileText size={13} /> État des services</Link>
      </footer>
    </>
  );
}
