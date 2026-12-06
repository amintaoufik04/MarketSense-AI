import type { FetchLike } from './news-provider.interface';

export type JsonFetchResult = {
  status: number;
  ok: boolean;
  data: unknown;
  error?: 'TIMEOUT' | 'NETWORK' | 'INVALID_JSON';
};

export async function fetchJson(
  url: string,
  options: { timeoutMs: number; fetchImpl: FetchLike },
): Promise<JsonFetchResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);

  try {
    const response = await options.fetchImpl(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    const text = await response.text();

    if (!response.ok) {
      return { status: response.status, ok: false, data: null };
    }

    try {
      return { status: response.status, ok: true, data: text ? JSON.parse(text) : null };
    } catch {
      return { status: response.status, ok: false, data: null, error: 'INVALID_JSON' };
    }
  } catch (error) {
    if ((error as { name?: string }).name === 'AbortError' || controller.signal.aborted) {
      return { status: 0, ok: false, data: null, error: 'TIMEOUT' };
    }
    return { status: 0, ok: false, data: null, error: 'NETWORK' };
  } finally {
    clearTimeout(timer);
  }
}

export function defaultFetch(): FetchLike {
  return (url, init) => globalThis.fetch(url, init as RequestInit) as unknown as ReturnType<FetchLike>;
}
