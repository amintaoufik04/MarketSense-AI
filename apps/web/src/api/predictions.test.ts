import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchLatestPredictionBySession,
  fetchLatestPredictions,
  fetchPredictionById,
  fetchPredictionEvidence,
  fetchPredictions,
  fetchPredictionsStatus,
  generatePredictions,
} from './predictions';
import { ApiRequestError } from './http';

const TOKEN = 'header.payload.signature';

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function headers(init: RequestInit): Record<string, string> {
  return init.headers as Record<string, string>;
}

describe('predictions API client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends bearer token on every GET endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ data: [], sessions: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await fetchPredictionsStatus(TOKEN);
    await fetchLatestPredictions(TOKEN);
    await fetchLatestPredictionBySession('ASIAN', TOKEN);
    await fetchPredictions({ page: 2, limit: 10, session: 'LONDON' }, TOKEN);
    await fetchPredictionById('prediction-id', TOKEN);
    await fetchPredictionEvidence('prediction-id', TOKEN);

    expect(fetchMock).toHaveBeenCalledTimes(6);
    for (const [, init] of fetchMock.mock.calls as [string, RequestInit][]) {
      expect(headers(init)).toMatchObject({
        'Content-Type': 'application/json',
        Authorization: `Bearer ${TOKEN}`,
      });
      expect(init.method).toBeUndefined();
    }
    expect((fetchMock.mock.calls[3][0] as string)).toBe('/api/predictions?page=2&limit=10&session=LONDON');
    expect((fetchMock.mock.calls[5][0] as string)).toBe('/api/predictions/prediction-id/evidence');
  });

  it('keeps POST generate authenticated and preserves its body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ predictions: [], referenceDate: '2026-12-15' }));
    vi.stubGlobal('fetch', fetchMock);

    await generatePredictions(TOKEN, { sessions: ['ASIAN'], referenceDate: '2026-12-15' });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/predictions/generate');
    expect(init.method).toBe('POST');
    expect(headers(init)).toMatchObject({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TOKEN}`,
    });
    expect(JSON.parse(init.body as string)).toEqual({ sessions: ['ASIAN'], referenceDate: '2026-12-15' });
  });

  it('does not send a request when token is missing', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    expect(() => fetchPredictionsStatus('')).toThrowError(ApiRequestError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('preserves 401 and 403 error status for page handling', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ message: 'Session expir\u00e9e.' }, 401))
      .mockResolvedValueOnce(response({ message: 'Acc\u00e8s refus\u00e9.' }, 403));
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchPredictionsStatus(TOKEN)).rejects.toMatchObject({ status: 401 });
    await expect(fetchPredictionsStatus(TOKEN)).rejects.toMatchObject({ status: 403 });
  });
});
