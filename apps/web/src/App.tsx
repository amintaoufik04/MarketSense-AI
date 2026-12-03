import React, { useEffect, useState } from 'react';
import { Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Bell, CalendarDays, ChevronDown, CircleHelp, Clock3, FileText, Globe2, LayoutDashboard, LogOut, Newspaper, Search, Settings2, ShieldCheck, Sparkles, TrendingUp, Users, Zap } from 'lucide-react';
import AuthScreen from './AuthScreen';
import type { AuthSession, AuthUser } from './authTypes';

const sessions = [
  { name: 'ASIAN', time: '00:00 – 09:00 UTC', direction: 'Haussière', icon: ArrowUpRight, color: 'green', probability: '—' },
  { name: 'LONDON', time: '08:00 – 17:00 UTC', direction: 'Neutre', icon: Activity, color: 'amber', probability: '—' },
  { name: 'NEW YORK', time: '13:00 – 22:00 UTC', direction: 'Baissière', icon: ArrowDownRight, color: 'red', probability: '—' },
];

const news = [
  { category: 'BANQUES CENTRALES', title: 'La Fed maintient ses taux directeurs, les marchés attendent de nouveaux signaux', source: 'Reuters', time: 'Il y a 12 min', sentiment: 'Neutre', tone: 'amber', impact: 'Élevé' },
  { category: 'GÉOPOLITIQUE', title: 'Les tensions régionales ravivent la demande pour les valeurs refuges', source: 'GDELT · Démonstration', time: 'Il y a 38 min', sentiment: 'Positif pour l’or', tone: 'green', impact: 'Modéré' },
  { category: 'INDICATEURS ÉCONOMIQUES', title: 'Les données d’inflation seront publiées au cours de la prochaine session', source: 'Calendrier économique', time: 'Il y a 1 h', sentiment: 'À surveiller', tone: 'blue', impact: 'Élevé' },
];

const AUTH_TOKEN_KEY = 'authToken';
const AUTH_USER_KEY = 'marketsense.user';
const LEGACY_SESSION_KEY = 'marketsense.session';

function isJwt(value: string) {
  return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value);
}

function clearStoredSession() {
  localStorage.removeItem(AUTH_TOKEN_KEY);
  localStorage.removeItem(AUTH_USER_KEY);
  sessionStorage.removeItem(LEGACY_SESSION_KEY);
  localStorage.removeItem(LEGACY_SESSION_KEY);
}

function storeSession(session: AuthSession) {
  localStorage.setItem(AUTH_TOKEN_KEY, session.accessToken);
  localStorage.setItem(AUTH_USER_KEY, JSON.stringify(session.user));
}

function readStoredSession(): AuthSession | null {
  try {
    const accessToken = localStorage.getItem(AUTH_TOKEN_KEY);
    const storedUser = localStorage.getItem(AUTH_USER_KEY);
    if (!accessToken || !storedUser || !isJwt(accessToken)) {
      if (accessToken || storedUser) clearStoredSession();
      return null;
    }
    return { accessToken, user: JSON.parse(storedUser) as AuthUser };
  } catch {
    clearStoredSession();
    return null;
  }
}

function Dashboard({ user, onLogout }: { user: AuthUser; onLogout: () => void }) {
  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Activity size={19}/></div><div><b>MarketSense</b><span>INTELLIGENCE PLATFORM</span></div></div>
      <div className="workspace"><span className="workspace-icon">M</span><div><b>MarketSense AI</b><small>Espace de travail</small></div><ChevronDown size={15}/></div>
      <div className="nav-label">ESPACE DE TRAVAIL</div>
      <nav>
        <a className="active"><LayoutDashboard size={17}/> Tableau de bord <span className="nav-current"/></a>
        <a><Newspaper size={17}/> Actualités <span className="nav-count">12</span></a>
        <a><TrendingUp size={17}/> Prédictions</a>
        <a><CalendarDays size={17}/> Calendrier économique</a>
      </nav>
      <div className="nav-label second">GESTION</div>
      <nav><a><Users size={17}/> Utilisateurs</a><a><Settings2 size={17}/> Paramètres</a></nav>
      <div className="sidebar-bottom"><div className="status-card"><div className="status-title"><span className="pulse"/> SYSTÈMES OPÉRATIONNELS</div><p>Sources de données en mode démonstration.</p><div className="status-link">Voir l’état des services <ArrowRight size={14}/></div></div><div className="profile"><div className="avatar">{user.fullName.split(' ').map(part => part[0]).slice(0, 2).join('').toUpperCase()}</div><div><b>{user.fullName}</b><small>{user.email}</small></div><ChevronDown size={15}/></div></div>
    </aside>

    <main className="main">
      <header className="topbar"><div className="crumb">Espace de travail <span>/</span> <b>Tableau de bord</b></div><div className="top-actions"><div className="utc"><span className="live-dot"/> MARCHÉ OUVERT <i/> <Clock3 size={14}/> UTC 14:32</div><button className="icon-button" aria-label="Notifications"><Bell size={18}/><span/></button><button className="help"><CircleHelp size={16}/> Aide</button><button className="logout-button" onClick={onLogout}><LogOut size={14}/> Déconnexion</button></div></header>
      <div className="content">
        <section className="welcome"><div><div className="eyebrow"><span/> MERCREDI 25 NOVEMBRE 2026</div><h1>Bonjour, {user.fullName.split(' ')[0]} <span>✦</span></h1><p>Voici le point fondamental sur l’or pour aujourd’hui.</p></div><button className="range-button"><CalendarDays size={16}/> Aujourd’hui <ChevronDown size={14}/></button></section>
        <div className="demo-banner"><Sparkles size={16}/><span><b>Mode démonstration</b> — Les contenus visibles sont des exemples. Connectez les sources et le service IA pour afficher des données réelles.</span><button aria-label="En savoir plus"><ArrowRight size={16}/></button></div>
        <section className="metric-grid">
          <article className="metric-card"><div className="metric-head">Sentiment global <span className="metric-icon green-bg"><Activity size={16}/></span></div><div className="metric-value">Neutre <span className="tag neutral">ÉQUILIBRÉ</span></div><div className="sentiment-bar"><i/><i/><i/></div><div className="metric-foot"><span className="green-text">32% positif</span><span>36% neutre</span><span className="red-text">32% négatif</span></div></article>
          <article className="metric-card"><div className="metric-head">Actualités analysées <span className="metric-icon blue-bg"><Newspaper size={16}/></span></div><div className="metric-value">24 <span className="metric-change">+8 aujourd’hui</span></div><div className="metric-foot muted-foot"><span>Sur les dernières 24 heures</span><span className="sparkline">▂▃▂▅▄▆▅▇</span></div></article>
          <article className="metric-card"><div className="metric-head">Événements importants <span className="metric-icon amber-bg"><CalendarDays size={16}/></span></div><div className="metric-value">03 <span className="tag high">À SURVEILLER</span></div><div className="metric-foot muted-foot"><span>Prochain événement dans 2 h 30</span><ArrowRight size={15}/></div></article>
          <article className="metric-card"><div className="metric-head">Confiance du modèle <span className="metric-icon purple-bg"><Zap size={16}/></span></div><div className="metric-value">— <span className="metric-change">Non calibrée</span></div><div className="metric-foot muted-foot"><span>Disponible après validation du modèle</span><ShieldCheck size={15}/></div></article>
        </section>

        <section className="panel prediction-panel"><div className="section-head"><div><div className="eyebrow small-eyebrow">ANALYSE FONDAMENTALE</div><h2>Perspectives par session</h2><p>Trois analyses séparées, fondées sur les informations disponibles.</p></div><button className="text-button">Voir les analyses <ArrowRight size={15}/></button></div><div className="session-grid">{sessions.map(s => <article className="session-card" key={s.name}><div className="session-top"><div className={`session-icon ${s.color}`}><s.icon size={18}/></div><span className="session-name">{s.name}</span><span className="independent">INDÉPENDANTE</span></div><div className={`trend ${s.color}`}>{s.direction}</div><div className="session-time"><Clock3 size={13}/> {s.time}</div><div className="prob-row"><span>Probabilité</span><b>{s.probability}</b></div><div className="prob-track"><i className={s.color}/></div></article>)}</div><div className="explain-note"><Sparkles size={15}/><span>Les tendances de démonstration illustrent l’interface et ne sont pas des signaux calculés par le modèle.</span><button>Comment lire ces analyses <ArrowRight size={14}/></button></div></section>

        <div className="lower-grid"><section className="panel news-panel"><div className="section-head compact"><div><div className="eyebrow small-eyebrow">VEILLE EN TEMPS RÉEL</div><h2>Actualités à retenir</h2></div><button className="text-button">Toutes les actualités <ArrowRight size={15}/></button></div><div className="news-list">{news.map((item, i) => <article className="news-item" key={item.title}><div className={`news-index ${item.tone}`}>0{i+1}</div><div className="news-body"><div className="news-category">{item.category}</div><h3>{item.title}</h3><div className="news-meta">{item.source}<i/> {item.time}</div></div><div className="news-tags"><span className={`sentiment ${item.tone}`}>{item.sentiment}</span><small>Impact <b>{item.impact}</b></small></div></article>)}</div><div className="news-search"><Search size={15}/><span>Rechercher parmi les actualités</span><kbd>⌘ K</kbd></div></section>
          <section className="panel calendar-panel"><div className="section-head compact"><div><div className="eyebrow small-eyebrow">AGENDA MACROÉCONOMIQUE</div><h2>À venir aujourd’hui</h2></div><button className="icon-button subtle"><ArrowRight size={16}/></button></div><div className="event-list"><article className="event-item"><div className="event-time">15:00<small>UTC</small></div><div className="event-mark high-mark"/><div className="event-info"><b>Indice des prix PCE</b><span>États-Unis · Inflation</span></div><span className="impact-dot high-impact"/></article><article className="event-item"><div className="event-time">16:30<small>UTC</small></div><div className="event-mark medium-mark"/><div className="event-info"><b>Stocks de pétrole brut</b><span>États-Unis · Énergie</span></div><span className="impact-dot medium-impact"/></article><article className="event-item"><div className="event-time">19:00<small>UTC</small></div><div className="event-mark high-mark"/><div className="event-info"><b>Minutes du FOMC</b><span>États-Unis · Banque centrale</span></div><span className="impact-dot high-impact"/></article></div><div className="calendar-legend"><span><i className="high-impact"/> Fort</span><span><i className="medium-impact"/> Modéré</span><span><i className="low-impact"/> Faible</span></div><button className="calendar-link">Ouvrir le calendrier complet <ArrowRight size={14}/></button></section></div>
        <footer><span><Globe2 size={14}/> Données horodatées en UTC</span><span>MarketSense AI <i/> Plateforme d’aide à la décision</span><a href="#top"><FileText size={13}/> Documentation</a></footer>
      </div>
    </main>
  </div>;
}

function App() {
  const [session, setSession] = useState<AuthSession | null>(readStoredSession);
  const [checkingSession, setCheckingSession] = useState(() => Boolean(readStoredSession()));

  useEffect(() => {
    if (!session) {
      setCheckingSession(false);
      return;
    }
    let active = true;
    fetch('/api/auth/me', { headers: { Authorization: `Bearer ${session.accessToken}` } })
      .then(async response => {
        if (!response.ok) throw new Error('Session invalide');
        return response.json();
      })
      .then(result => {
        if (!active) return;
        const updated = { ...session, user: result.user as AuthUser };
        storeSession(updated);
        setSession(updated);
      })
      .catch(() => {
        if (!active) return;
        clearStoredSession();
        setSession(null);
      })
      .finally(() => { if (active) setCheckingSession(false); });
    return () => { active = false; };
  }, []);

  function startSession(next: AuthSession) {
    storeSession(next);
    setSession(next);
  }

  function endSession() {
    clearStoredSession();
    setSession(null);
  }

  if (checkingSession) return <div className="auth-loading">Vérification de votre session…</div>;
  if (!session) return <AuthScreen onLogin={startSession} />;
  return <Dashboard user={session.user} onLogout={endSession} />;
}

export default App;
