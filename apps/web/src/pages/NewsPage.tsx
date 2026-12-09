import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Database,
  Newspaper,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type { AuthUser } from '../authTypes';
import {
  fetchNews,
  fetchNewsStats,
  fetchNewsSyncStatus,
  triggerNewsSync,
  type NewsCategory,
  type NewsPagePayload,
  type NewsSort,
  type NewsStats,
  type NewsSyncStatus,
} from '../api/news';
import { readAccessToken } from '../api/session';
import PanelState from '../components/dashboard/PanelState';
import NewsFeedItem from '../components/news/NewsFeedItem';
import { NEWS_CATEGORY_OPTIONS, NEWS_PROVIDER_LABELS, NEWS_SORT_OPTIONS } from '../constants/news';
import { formatUtcDateTime } from '../lib/format';

const PAGE_SIZE = 12;

const SYNC_STATUS_LABELS: Record<string, string> = {
  RUNNING: 'En cours',
  SUCCESS: 'Réussie',
  PARTIAL: 'Partielle',
  SKIPPED: 'Ignorée',
  FAILED: 'Échouée',
};

export default function NewsPage({ user }: { user: AuthUser }) {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<NewsCategory | 'ALL'>('ALL');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<NewsSort>('published_desc');
  const [page, setPage] = useState(1);
  const [payload, setPayload] = useState<NewsPagePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<NewsStats | null>(null);
  const [syncStatus, setSyncStatus] = useState<NewsSyncStatus | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const latestRequest = useRef(0);

  const isAdmin = user.role === 'ADMIN';
  const activeProviders = syncStatus?.providers.filter((provider) => provider.configured) ?? [];
  const hasFilters = Boolean(searchInput || search || category !== 'ALL' || from || to || sort !== 'published_desc');
  const pagination = payload?.pagination;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();
    const requestId = ++latestRequest.current;
    setLoading(true);
    setError(null);

    fetchNews(
      {
        page,
        pageSize: PAGE_SIZE,
        search: search || undefined,
        category: category === 'ALL' ? undefined : category,
        from: from || undefined,
        to: to || undefined,
        sort,
      },
      controller.signal,
    )
      .then((result) => {
        if (requestId === latestRequest.current) setPayload(result);
      })
      .catch((reason: Error) => {
        if (!controller.signal.aborted && requestId === latestRequest.current) {
          setError(reason.message);
          setPayload(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted && requestId === latestRequest.current) setLoading(false);
      });

    return () => controller.abort();
  }, [page, search, category, from, to, sort, refreshKey]);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([fetchNewsStats(controller.signal), fetchNewsSyncStatus(controller.signal)])
      .then(([nextStats, nextSyncStatus]) => {
        setStats(nextStats);
        setSyncStatus(nextSyncStatus);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [refreshKey]);

  async function handleSync() {
    if (syncing) return;
    const token = readAccessToken();
    if (!token) {
      setSyncError('Votre session a expiré. Reconnectez-vous pour lancer une synchronisation.');
      return;
    }

    setSyncing(true);
    setSyncError(null);
    setSyncNotice(null);
    try {
      const result = await triggerNewsSync(token);
      setSyncNotice(result.message);
      setRefreshKey((key) => key + 1);
    } catch (reason) {
      setSyncError(reason instanceof Error ? reason.message : 'Synchronisation impossible.');
    } finally {
      setSyncing(false);
    }
  }

  function resetFilters() {
    setSearchInput('');
    setSearch('');
    setCategory('ALL');
    setFrom('');
    setTo('');
    setSort('published_desc');
    setPage(1);
  }

  return (
    <>
      <section className="welcome">
        <div>
          <div className="eyebrow"><span /> VEILLE FONDAMENTALE · XAUUSD</div>
          <h1>Actualités</h1>
          <p>Flux externe horodaté, sans actualité de démonstration.</p>
        </div>
        <div className="newspage-actions">
          {isAdmin ? (
            <button className="newspage-sync-button" type="button" onClick={handleSync} disabled={syncing || syncStatus?.isRunning}>
              <RefreshCw size={14} className={syncing ? 'spin' : undefined} />
              {syncing ? 'Synchronisation…' : 'Synchroniser'}
            </button>
          ) : (
            <span className="newspage-admin-hint"><ShieldCheck size={13} /> Synchronisation réservée aux administrateurs</span>
          )}
        </div>
      </section>

      <section className="newspage-stats" aria-label="Résumé du flux d’actualités">
        <div>
          <span>Articles collectés</span>
          <b>{stats ? stats.total : '—'}</b>
        </div>
        <div>
          <span>Dernière publication</span>
          <b>{stats?.latestPublishedAt ? formatUtcDateTime(stats.latestPublishedAt) : '—'}</b>
        </div>
        <div>
          <span>Fournisseurs actifs</span>
          <b>{syncStatus ? `${activeProviders.length} / ${syncStatus.providers.length}` : '—'}</b>
        </div>
        <div>
          <span>Dernière synchronisation</span>
          <b>{syncStatus?.lastAttemptAt ? formatUtcDateTime(syncStatus.lastAttemptAt) : '—'}</b>
          {syncStatus?.lastStatus ? <small>{SYNC_STATUS_LABELS[syncStatus.lastStatus] ?? syncStatus.lastStatus}</small> : null}
        </div>
      </section>

      <section className="panel newspage-panel">
        <div className="newspage-sync-row">
          <div>
            <div className="eyebrow small-eyebrow">SOURCES EXTERNES</div>
            <p>
              {syncStatus
                ? `Synchronisation automatique : ${syncStatus.intervalMinutes > 0 ? `toutes les ${syncStatus.intervalMinutes} min` : 'désactivée'}.`
                : 'État du flux en cours de chargement…'}
            </p>
          </div>
          <div className="newspage-providers">
            {syncStatus?.providers.map((provider) => (
              <span
                key={provider.provider}
                className={`newspage-provider${provider.configured ? ' is-configured' : ''}`}
                title={provider.message}
              >
                <i />
                {NEWS_PROVIDER_LABELS[provider.provider]}
                <small>{provider.configured ? provider.lastStatus.toLowerCase() : 'non configuré'}</small>
              </span>
            ))}
          </div>
        </div>

        {syncStatus && activeProviders.length === 0 ? (
          <div className="newspage-alert newspage-alert--config" role="status">
            <Database size={15} />
            <span>
              Aucun fournisseur configuré. Renseignez <b>MARKETAUX_API_KEY</b> ou <b>FINNHUB_API_KEY</b> dans votre
              fichier <code>.env</code>, puis redémarrez l’API.
            </span>
          </div>
        ) : null}
        {syncError ? <div className="newspage-alert" role="alert">{syncError}</div> : null}
        {syncNotice ? <div className="newspage-alert newspage-alert--notice" role="status">{syncNotice}</div> : null}
        {activeProviders.length > 0 && syncStatus?.lastMessage && syncStatus.lastStatus !== 'SUCCESS' ? (
          <div className="newspage-alert newspage-alert--config" role="status">{syncStatus.lastMessage}</div>
        ) : null}

        <div className="newspage-filters">
          <label className="newspage-search">
            <Search size={14} />
            <input
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Rechercher un titre, une source…"
              aria-label="Rechercher dans les actualités"
            />
          </label>

          <label className="newspage-field">
            <span>Catégorie</span>
            <select
              value={category}
              onChange={(event) => {
                setCategory(event.target.value as NewsCategory | 'ALL');
                setPage(1);
              }}
            >
              {NEWS_CATEGORY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>

          <label className="newspage-field">
            <span><CalendarDays size={12} /> Du</span>
            <input
              type="date"
              value={from}
              max={to || undefined}
              onChange={(event) => {
                setFrom(event.target.value);
                setPage(1);
              }}
            />
          </label>

          <label className="newspage-field">
            <span><CalendarDays size={12} /> Au</span>
            <input
              type="date"
              value={to}
              min={from || undefined}
              onChange={(event) => {
                setTo(event.target.value);
                setPage(1);
              }}
            />
          </label>

          <label className="newspage-field">
            <span><Clock3 size={12} /> Tri</span>
            <select
              value={sort}
              onChange={(event) => {
                setSort(event.target.value as NewsSort);
                setPage(1);
              }}
            >
              {NEWS_SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>

          <button className="newspage-reset" type="button" onClick={resetFilters} disabled={!hasFilters}>
            <RotateCcw size={13} /> Réinitialiser
          </button>
        </div>

        <div className="newspage-result-head">
          <span>
            {pagination ? `${pagination.total} article${pagination.total > 1 ? 's' : ''}` : 'Chargement…'}
            {search ? ` pour « ${search} »` : ''}
          </span>
          {pagination && pagination.total > 0 ? (
            <span>Page {pagination.page} sur {pagination.totalPages}</span>
          ) : null}
        </div>

        <div className="newspage-list" aria-busy={loading}>
          {loading ? (
            <PanelState variant="loading" title="Chargement des actualités…" message="Récupération du flux externe." />
          ) : error ? (
            <div className="newspage-error">
              <PanelState variant="error" title="Flux d’actualités indisponible" message={error} />
              <button type="button" className="newspage-retry" onClick={() => setRefreshKey((key) => key + 1)}>
                <RefreshCw size={13} /> Réessayer
              </button>
            </div>
          ) : !payload || payload.data.length === 0 ? (
            <div className="newspage-empty">
              <PanelState
                variant="empty"
                icon={Newspaper}
                title="Aucune actualité"
                message={hasFilters ? 'Aucun article ne correspond à ces filtres.' : 'Aucun article n’a encore été collecté.'}
              />
              {hasFilters ? (
                <button type="button" className="newspage-retry" onClick={resetFilters}>
                  <RotateCcw size={13} /> Effacer les filtres
                </button>
              ) : null}
            </div>
          ) : (
            payload.data.map((article) => (
              <NewsFeedItem key={article.id} article={article} showAnalysis isAdmin={isAdmin} />
            ))
          )}
        </div>

        {pagination && pagination.total > 0 ? (
          <nav className="newspage-pagination" aria-label="Pagination des actualités">
            <button type="button" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={!pagination.hasPrev || loading}>
              <ChevronLeft size={14} /> Précédent
            </button>
            <span>Page {pagination.page} / {pagination.totalPages}</span>
            <button type="button" onClick={() => setPage((value) => value + 1)} disabled={!pagination.hasNext || loading}>
              Suivant <ChevronRight size={14} />
            </button>
          </nav>
        ) : null}
      </section>

      <footer>
        <span><ArrowLeft size={12} /> Sources originales conservées</span>
        <span>MarketSense AI <i /> Flux externe</span>
        <Link to="/system-health"><ArrowRight size={12} /> État des services</Link>
      </footer>
    </>
  );
}
