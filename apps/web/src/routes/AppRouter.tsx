import { Navigate, Route, Routes } from 'react-router-dom';
import type { AuthUser } from '../authTypes';
import DashboardLayout from '../components/layout/DashboardLayout';
import CalendarPage from '../pages/CalendarPage';
import DashboardPage from '../pages/DashboardPage';
import FundamentalAnalysisPage from '../pages/FundamentalAnalysisPage';
import NewsPage from '../pages/NewsPage';
import PredictionsPage from '../pages/PredictionsPage';
import SettingsPage from '../pages/SettingsPage';
import SystemHealthPage from '../pages/SystemHealthPage';
import UsersPage from '../pages/UsersPage';

export default function AppRouter({
  user,
  onLogout,
  onUserUpdate,
}: {
  user: AuthUser;
  onLogout: () => void;
  onUserUpdate: (user: AuthUser) => void;
}) {
  return (
    <Routes>
      <Route element={<DashboardLayout user={user} onLogout={onLogout} />}>
        <Route path="/" element={<DashboardPage user={user} />} />
        <Route path="/news" element={<NewsPage user={user} />} />
        <Route path="/fundamental-analysis" element={<FundamentalAnalysisPage />} />
        <Route path="/predictions" element={<PredictionsPage user={user} />} />
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/users" element={user.role === 'ADMIN' ? <UsersPage /> : <Navigate to="/" replace />} />
        <Route path="/settings" element={<SettingsPage user={user} onUserUpdate={onUserUpdate} />} />
        <Route path="/system-health" element={<SystemHealthPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
