import { useEffect, useState } from 'react';
import { Bell, CircleHelp, Clock3, LogOut, Menu } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { pageTitles } from './navConfig';

function formatUtcClock(date: Date) {
  return new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  }).format(date);
}

export default function Topbar({ onLogout, onMenu }: { onLogout: () => void; onMenu: () => void }) {
  const location = useLocation();
  const [now, setNow] = useState(() => new Date());
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const page = pageTitles[location.pathname] ?? 'MarketSense AI';

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setNotificationsOpen(false);
  }, [location.pathname]);

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button className="mobile-menu-button" onClick={onMenu} aria-label="Ouvrir le menu"><Menu size={18} /></button>
        <div className="crumb">Espace de travail <span>/</span> <b>{page}</b></div>
      </div>
      <div className="top-actions">
        <div className="utc"><span className="live-dot" /> HEURE UTC <i /> <Clock3 size={14} /> UTC {formatUtcClock(now)}</div>
        <div className="notif-wrap">
          <button
            className="icon-button"
            type="button"
            aria-label="Notifications"
            aria-expanded={notificationsOpen}
            onClick={() => setNotificationsOpen((value) => !value)}
          >
            <Bell size={18} />
          </button>
          {notificationsOpen ? (
            <div className="notif-panel" role="dialog" aria-label="Notifications">
              <div className="notif-head">
                <b>Notifications</b>
                <span>0</span>
              </div>
              <div className="notif-empty">
                <Bell size={16} />
                <span>Aucune notification pour le moment.</span>
              </div>
              <Link className="notif-link" to="/settings">Gérer les alertes</Link>
            </div>
          ) : null}
        </div>
        <a className="help" href="mailto:support@marketsense.ai"><CircleHelp size={16} /> Aide</a>
        <button className="logout-button" onClick={onLogout}><LogOut size={14} /> Déconnexion</button>
      </div>
    </header>
  );
}
