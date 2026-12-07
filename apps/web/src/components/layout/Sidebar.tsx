import { ChevronDown } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import type { AuthUser } from '../../authTypes';
import { brandIcon, manageItems, navItems } from './navConfig';

export default function Sidebar({ user, onNavigate }: { user: AuthUser; onNavigate?: () => void }) {
  const BrandIcon = brandIcon;
  const initials = user.fullName.split(' ').filter(Boolean).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
  const visibleManageItems = manageItems.filter((item) => !item.adminOnly || user.role === 'ADMIN');

  return (
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><BrandIcon size={19} /></div><div><b>MarketSense</b><span>INTELLIGENCE PLATFORM</span></div></div>
      <div className="workspace"><span className="workspace-icon">M</span><div><b>MarketSense AI</b><small>Espace de travail</small></div><ChevronDown size={15} /></div>
      <div className="nav-label">ESPACE DE TRAVAIL</div>
      <nav>
        {navItems.map((item) => (
          <NavLink key={item.path} to={item.path} end={item.end} className={({ isActive }) => (isActive ? 'active' : '')} onClick={onNavigate}>
            <item.icon size={17} /> {item.label}
            {item.badge ? <span className="nav-count">{item.badge}</span> : null}
            <span className="nav-current" />
          </NavLink>
        ))}
      </nav>
      <div className="nav-label second">GESTION</div>
      <nav>
        {visibleManageItems.map((item) => (
          <NavLink key={item.path} to={item.path} className={({ isActive }) => (isActive ? 'active' : '')} onClick={onNavigate}>
            <item.icon size={17} /> {item.label}
            <span className="nav-current" />
          </NavLink>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="status-card">
          <div className="status-title"><span className="pulse" /> SYSTÈMES OPÉRATIONNELS</div>
          <p>Sources de données en mode démonstration.</p>
          <NavLink className="status-link" to="/system-health" onClick={onNavigate}>Voir l'état des services <span aria-hidden="true">→</span></NavLink>
        </div>
        <div className="profile"><div className="avatar">{initials}</div><div><b>{user.fullName}</b><small>{user.email}</small></div><ChevronDown size={15} /></div>
      </div>
    </aside>
  );
}
