import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DashboardPage from './DashboardPage';
import type { AuthUser } from '../authTypes';

const apiMocks = vi.hoisted(() => ({
  fetchNews: vi.fn(),
  fetchNewsStats: vi.fn(),
  fetchLatestPredictions: vi.fn(),
  readAccessToken: vi.fn(),
}));

vi.mock('../api/news', () => ({
  fetchNews: apiMocks.fetchNews,
  fetchNewsStats: apiMocks.fetchNewsStats,
}));
vi.mock('../api/predictions', () => ({ fetchLatestPredictions: apiMocks.fetchLatestPredictions }));
vi.mock('../api/session', () => ({ readAccessToken: apiMocks.readAccessToken }));

const user: AuthUser = {
  id: 'u-trader',
  email: 'trader@example.com',
  fullName: 'Trader User',
  role: 'TRADER',
  createdAt: '2026-01-01T00:00:00.000Z',
  isActive: true,
};

const prediction = {
  id: 'pred-asian',
  session: 'ASIAN',
  direction: 'BULLISH',
  status: 'GENERATED',
  referenceDate: '2026-12-15T00:00:00.000Z',
  dataCutoffAt: '2026-12-15T00:00:00.000Z',
  windowStart: '2026-12-15T00:00:00.000Z',
  windowEnd: '2026-12-15T09:00:00.000Z',
  evidenceCount: 4,
  metrics: {
    bullishWeight: 1,
    bearishWeight: 0.2,
    neutralWeight: 0.1,
    totalWeight: 1.3,
    netScore: 0.8,
    normalizedScore: 0.6,
    agreement: 0.7,
    freshness: 0.8,
    diversity: 0.6,
  },
  confidence: 70,
  probabilities: { bullish: 60, bearish: 20, neutral: 20 },
  factors: [
    {
      analysisId: 'a1',
      newsArticleId: 'n1',
      category: 'FED',
      goldImpact: 'BULLISH',
      impactLevel: 'HIGH',
      confidence: 80,
      weight: 0.72,
      contribution: 0.72,
      publishedAt: '2026-12-15T00:30:00.000Z',
      sourceName: 'Reuters',
    },
  ],
  explanation: 'Test prediction',
  insufficientReasons: [],
  engineVersion: 'test-v1',
  generatedAt: '2026-12-15T01:00:00.000Z',
};

describe('DashboardPage predictions', () => {
  beforeEach(() => {
    apiMocks.readAccessToken.mockReset().mockReturnValue('header.payload.signature');
    apiMocks.fetchNews.mockReset().mockResolvedValue({ data: [], pagination: { total: 0 } });
    apiMocks.fetchNewsStats.mockReset().mockResolvedValue({ total: 0, byProvider: {} });
    apiMocks.fetchLatestPredictions.mockReset().mockResolvedValue({ generatedAt: '2026-12-15T01:00:00.000Z', data: [prediction] });
  });

  it('fetches latest predictions with the authenticated session token', async () => {
    render(<MemoryRouter><DashboardPage user={user} /></MemoryRouter>);

    await waitFor(() => expect(apiMocks.fetchLatestPredictions).toHaveBeenCalledWith('header.payload.signature', expect.any(AbortSignal)));
    expect(await screen.findByText('Test prediction')).toBeInTheDocument();
    expect(screen.getByText('Fed · Reuters · Haussier')).toBeInTheDocument();
  });

  it('does not fetch latest predictions without a token', async () => {
    apiMocks.readAccessToken.mockReturnValue(null);
    render(<MemoryRouter><DashboardPage user={user} /></MemoryRouter>);

    await waitFor(() => expect(screen.getAllByText(/expir\u00e9/).length).toBeGreaterThan(0));
    expect(apiMocks.fetchLatestPredictions).not.toHaveBeenCalled();
  });
});
