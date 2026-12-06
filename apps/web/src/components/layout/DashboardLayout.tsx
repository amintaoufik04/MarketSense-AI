import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import type { AuthUser } from '../../authTypes';
import Sidebar from './Sidebar';
import Topbar from './Topbar';

export default function DashboardLayout({ user, onLogout }: { user: AuthUser; onLogout: () => void }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  return (
    <div className={`shell ${mobileOpen ? 'menu-open' : ''}`}>
      <Sidebar user={user} onNavigate={() => setMobileOpen(false)} />
      {mobileOpen ? <button className="sidebar-overlay" aria-label="Fermer le menu" onClick={() => setMobileOpen(false)} /> : null}
      <main className="main">
        <Topbar onLogout={onLogout} onMenu={() => setMobileOpen((value) => !value)} />
        <div className="content">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
