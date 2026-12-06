import { useEffect, useRef, useState } from 'react';
import { Activity, ArrowRight, CalendarDays, FileText, Globe2, Newspaper, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AuthUser } from '../authTypes';
import {
  DASHBOARD_PERIODS,
  NEWS_CATEGORIES,
  SESSION_META,
  SESSION_ORDER,
  buildDemoSnapshot,
  type DashboardPeriod,
  type DashboardSnapshot,
  type NewsCategory,
  type Trend,
} from '../data/dashboard';
import DataStatusBanner from '../components/dashboard/DataStatusBanner';
import MetricCard from '../components/dashboard/MetricCard';
import SessionPredictionCard from '../components/dashboard/SessionPredictionCard';
import NewsItem from '../components/dashboard/NewsItem';
import EconomicEventItem from '../components/dashboard/EconomicEventItem';
import PanelState from '../components/dashboard/PanelState';
import { DataStatusBadge, ImpactBadge, TrendBadge } from '../components/dashboard/Badges';
import { formatLongDate } from '../lib/format';

const SENTIMENT_LABELS: Record<Trend, string> = {
  BULLISH: 'Bullish',
  BEARISH: 'Bearish',
  NEUTRAL: 'Neutral',
};

function sparkHeights(values: number[]) {
  const max = Math.max(...values, 1);
  return values.map((value) => Math.max(12, Math.round((value / max) * 100)));
}

export default function DashboardPage({ user }: { user: AuthUser }) {
  const [period, setPeriod] = useState<DashboardPeriod>('today');
  const [snapshot, setSnapshot] = useState<DashboardSnapshot>(() => buildDemoSnapshot('today'));
  const [loading, setLoading] = useState(false);
  const [newsCategory, setNewsCategory] = useState<NewsCategory>('ALL');
  const loadedPeriod = useRef<DashboardPeriod>('today');

  useEffect(() => {
    if (loadedPeriod.current === period) return;
    setLoading(true);
    setNewsCategory('ALL');
    const id = window.setTimeout(() => {
      loadedPeriod.current = period;
      setSnapshot(buildDemoSnapshot(period));
      setLoading(false);
    }, 320);
    return () => window.clearTimeout(id);
  }, [period]);

  const firstname = user.fullName.split(' ').filter(Boolean)[0] ?? user.fullName;
  const trend = snapshot.sentiment.trend;
  const { positive, neutral, negative } = snapshot.sentiment.breakdown;
  const sparkline = sparkHeights(snapshot.newsAnalyzed.sparkline);
  const nextImpact = snapshot.events.nextEventImpact;
  const filteredNews = snapshot.news.filter((article) => newsCategory === 'ALL' || article.category === newsCategory);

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

      <DataStatusBanner status={snapshot.dataStatus} modelStatus={snapshot.modelStatus} lastSyncAt={snapshot.lastSyncAt} />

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
          label="Actualités analysées"
          icon={Newspaper}
          tone="blue"
          footer={<><span>Évolution sur 24 h</span><span className="green-text">+{snapshot.newsAnalyzed.change24h}</span><DataStatusBadge status="DEMO" /></>}
        >
          <div className="metric-value dash-metric-value">
            {snapshot.newsAnalyzed.count}
            <span className="metric-change">+{snapshot.newsAnalyzed.change24h} aujourd’hui</span>
          </div>
          <div className="dash-spark" aria-hidden="true">
            {sparkline.map((height, index) => <i key={index} style={{ height: `${height}%` }} />)}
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
          label="Statut du modèle IA"
          icon={Zap}
          tone="purple"
          footer={<><ShieldCheck size={13} /> Aucune confiance affichée sans modèle validé</>}
        >
          <div className="metric-value dash-metric-value dash-model-value">
            <DataStatusBadge status={snapshot.modelStatus} />
          </div>
          <div className="dash-model-lines">
            <span>Version : <b>—</b></span>
            <span>Dernière validation : <b>—</b></span>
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
          <Link className="text-button" to="/predictions">Voir toutes les prédictions <ArrowRight size={15} /></Link>
        </div>
        <div className="session-grid">
          {SESSION_ORDER.map((session) => {
            const meta = SESSION_META[session];
            const prediction = snapshot.sessions.find((item) => item.session === session) ?? null;
            return (
              <SessionPredictionCard
                key={session}
                session={session}
                label={meta.label}
                hoursUtc={meta.hoursUtc}
                prediction={prediction}
                modelStatus={snapshot.modelStatus}
              />
            );
          })}
        </div>
        <div className="explain-note">
          <Sparkles size={15} />
          <span>Données de démonstration : aucune prédiction n’est issue d’un modèle validé.</span>
          <DataStatusBadge status="DEMO" />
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
            {NEWS_CATEGORIES.map((category) => (
              <button
                key={category}
                type="button"
                className={newsCategory === category ? 'active' : ''}
                aria-pressed={newsCategory === category}
                onClick={() => setNewsCategory(category)}
              >
                {category === 'ALL' ? 'Tout' : category}
              </button>
            ))}
          </div>

          {loading ? (
            <PanelState variant="loading" title="Chargement des actualités…" />
          ) : filteredNews.length === 0 ? (
            <PanelState variant="empty" icon={Newspaper} title="Aucune actualité" message="Aucune actualité ne correspond à cette catégorie sur la période sélectionnée." />
          ) : (
            <div className="news-list">
              {filteredNews.map((article, index) => <NewsItem key={article.id} article={article} index={index} />)}
            </div>
          )}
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
