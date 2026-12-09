import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchArticleAnalysisStatus,
  fetchFundamentalAnalysisStats,
  fetchLatestFundamentalAnalyses,
  triggerArticleAnalysis,
} from './fundamentalAnalysis';
import { ApiRequestError } from './http';

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('fundamentalAnalysis API client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('encodes stats filters and rejects invalid responses through the shared error type', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    await fetchFundamentalAnalysisStats({
      from: '2026-12-01',
      to: '2026-12-09',
      model: 'gemini flash',
      promptVersion: 'fundamental-v1',
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const parsed = new URL(url, 'http://localhost');
    expect(parsed.pathname).toBe('/api/fundamental-analysis/stats');
    expect(parsed.searchParams.get('from')).toBe('2026-12-01');
    expect(parsed.searchParams.get('to')).toBe('2026-12-09');
    expect(parsed.searchParams.get('model')).toBe('gemini flash');
    expect(parsed.searchParams.get('promptVersion')).toBe('fundamental-v1');
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json' });

    fetchMock.mockResolvedValueOnce(response({
      message: ['Le statut est invalide.', 'Vérifiez le filtre.'],
      errorCode: 'INVALID_STATUS',
    }, 400));

    await expect(fetchLatestFundamentalAnalyses()).rejects.toMatchObject({
      name: 'ApiRequestError',
      status: 400,
      code: 'INVALID_STATUS',
      message: 'Le statut est invalide. Vérifiez le filtre.',
    } satisfies Partial<ApiRequestError>);
  });

  it('sends every latest-analysis filter and pagination parameter', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ data: [], pagination: {} }));
    vi.stubGlobal('fetch', fetchMock);

    await fetchLatestFundamentalAnalyses({
      page: 2,
      limit: 25,
      from: '2026-12-01',
      to: '2026-12-09',
      model: 'gemini-3.5-flash-lite',
      promptVersion: 'fundamental-v1',
      status: 'SUCCESS',
      sentiment: 'POSITIVE',
      goldImpact: 'BULLISH',
      impactLevel: 'HIGH',
    });

    const [url] = fetchMock.mock.calls[0] as [string];
    const parsed = new URL(url, 'http://localhost');
    expect(parsed.pathname).toBe('/api/fundamental-analysis/latest');
    expect(Object.fromEntries(parsed.searchParams)).toEqual({
      page: '2',
      limit: '25',
      from: '2026-12-01',
      to: '2026-12-09',
      model: 'gemini-3.5-flash-lite',
      promptVersion: 'fundamental-v1',
      status: 'SUCCESS',
      sentiment: 'POSITIVE',
      goldImpact: 'BULLISH',
      impactLevel: 'HIGH',
    });
  });

  it('encodes article ids and sends the bearer token only for manual analysis', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ status: 'NOT_ANALYZED' }));
    vi.stubGlobal('fetch', fetchMock);

    await fetchArticleAnalysisStatus('article/with spaces');
    const [statusUrl] = fetchMock.mock.calls[0] as [string];
    expect(statusUrl).toBe('/api/news/article%2Fwith%20spaces/analysis/status');

    await triggerArticleAnalysis('article-id', 'jwt-token');
    const [analyzeUrl, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(analyzeUrl).toBe('/api/news/article-id/analyze');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer jwt-token' });
  });
});
