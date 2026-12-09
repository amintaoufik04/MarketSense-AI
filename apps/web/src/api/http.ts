type ApiErrorPayload = {
  message?: string | string[];
  errorCode?: string;
};

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const payload = result as ApiErrorPayload;
    const reason = Array.isArray(payload.message) ? payload.message.join(' ') : payload.message;
    throw new ApiRequestError(
      reason || 'Le service est indisponible. Réessayez.',
      response.status,
      payload.errorCode,
    );
  }
  return result as T;
}
