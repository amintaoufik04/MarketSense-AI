import type { AuthSession, AuthUser } from '../authTypes';
import { AUTH_TOKEN_KEY, AUTH_USER_KEY, clearStoredSession, isJwt } from './session';

export async function login(payload: { email: string; password: string }): Promise<AuthSession> {
  return request<AuthSession>('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) });
}

export async function register(payload: { fullName: string; email: string; password: string }): Promise<AuthSession> {
  return request<AuthSession>('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) });
}

export async function getCurrentUser(accessToken: string): Promise<AuthUser> {
  const result = await request<{ user: AuthUser }>('/api/auth/me', { headers: { Authorization: `Bearer ${accessToken}` } });
  return result.user;
}

export async function fetchTraders(accessToken: string): Promise<AuthUser[]> {
  const result = await request<{ users: AuthUser[] }>('/api/auth/users', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return result.users;
}

export async function deleteTrader(accessToken: string, id: string): Promise<void> {
  await request<{ ok: boolean }>(`/api/auth/users/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export async function updateProfile(
  accessToken: string,
  payload: { email?: string; currentPassword?: string; newPassword?: string },
): Promise<AuthUser> {
  const result = await request<{ user: AuthUser }>('/api/auth/me', {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(payload),
  });
  return result.user;
}

export function storeSession(session: AuthSession) {
  localStorage.setItem(AUTH_TOKEN_KEY, session.accessToken);
  localStorage.setItem(AUTH_USER_KEY, JSON.stringify(session.user));
}

export function readStoredSession(): AuthSession | null {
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

async function request<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const reason = Array.isArray((result as { message?: unknown }).message)
      ? ((result as { message: string[] }).message.join(' '))
      : (result as { message?: string }).message;
    throw new Error(reason || 'La connexion au service a échoué. Réessayez.');
  }
  return result as T;
}
