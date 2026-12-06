export const AUTH_TOKEN_KEY = 'authToken';
export const AUTH_USER_KEY = 'marketsense.user';
const LEGACY_SESSION_KEY = 'marketsense.session';

export function isJwt(value: string) {
  return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value);
}

export function readAccessToken(): string | null {
  const token = localStorage.getItem(AUTH_TOKEN_KEY);
  return token && isJwt(token) ? token : null;
}

export function clearStoredSession() {
  localStorage.removeItem(AUTH_TOKEN_KEY);
  localStorage.removeItem(AUTH_USER_KEY);
  sessionStorage.removeItem(LEGACY_SESSION_KEY);
  localStorage.removeItem(LEGACY_SESSION_KEY);
}
