import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { clearStoredSession, isJwt } from './api/session';
import { getCurrentUser, login, register, readStoredSession, storeSession } from './api/auth';
import AuthScreen from './AuthScreen';
import type { AuthSession } from './authTypes';
import AppRouter from './routes/AppRouter';

function App() {
  const [session, setSession] = useState<AuthSession | null>(readStoredSession);
  const [checkingSession, setCheckingSession] = useState(() => Boolean(readStoredSession()));
  const location = useLocation();

  useEffect(() => {
    if (!session) {
      setCheckingSession(false);
      return;
    }
    let active = true;
    getCurrentUser(session.accessToken)
      .then((user) => {
        if (!active) return;
        const updated = { ...session, user };
        storeSession(updated);
        setSession(updated);
      })
      .catch(() => {
        if (!active) return;
        clearStoredSession();
        setSession(null);
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function startSession(next: AuthSession) {
    storeSession(next);
    setSession(next);
  }

  function endSession() {
    clearStoredSession();
    setSession(null);
  }

  function updateUser(user: AuthSession['user']) {
    setSession((current) => {
      if (!current) return current;
      const updated = { ...current, user };
      storeSession(updated);
      return updated;
    });
  }

  if (checkingSession) return <div className="auth-loading">Vérification de votre session…</div>;
  if (!session) {
    return (
      <Routes>
        <Route path="/login" element={<AuthScreen onLogin={startSession} login={login} register={register} />} />
        <Route path="*" element={<Navigate to="/login" replace state={{ from: location.pathname }} />} />
      </Routes>
    );
  }

  if (location.pathname === '/login') return <Navigate to="/" replace />;
  if (!isJwt(session.accessToken)) {
    clearStoredSession();
    return <Navigate to="/login" replace />;
  }

  return <AppRouter user={session.user} onLogout={endSession} onUserUpdate={updateUser} />;
}

export default App;
