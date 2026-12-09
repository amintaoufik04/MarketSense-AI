import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FundamentalAnalysisPage from './FundamentalAnalysisPage';
import type {
  FundamentalAnalysisPipelineStatus,
  FundamentalAnalysisStats,
  LatestFundamentalAnalysesPage,
} from '../api/fundamentalAnalysis';

const apiMocks = vi.hoisted(() => ({
  stats: vi.fn(),
  status: vi.fn(),
  latest: vi.fn(),
}));

vi.mock('../api/fundamentalAnalysis', () => ({
  fetchFundamentalAnalysisStats: apiMocks.stats,
  fetchFundamentalAnalysisStatus: apiMocks.status,
  fetchLatestFundamentalAnalyses: apiMocks.latest,
}));

const statsFixture: FundamentalAnalysisStats = {
  generatedAt: '2026-12-09T12:00:00.000Z',
  filters: { from: null, to: null, model: null, promptVersion: null },
  articles: { eligible: 50, analyzed: 35, withSuccess: 30, notAnalyzed: 15 },
  analyses: {
    total: 42,
    pending: 2,
    running: 1,
    success: 30,
    failed: 8,
    skipped: 1,
    byStatus: { PENDING: 2, RUNNING: 1, SUCCESS: 30, FAILED: 8, SKIPPED: 1 },
  },
  rates: { successRate: 71.43, failureRate: 19.05, coverageRate: 70, denominator: 'TOTAL_ANALYSES' },
  activity: { today: 3, last7Days: 17, last30Days: 31 },
};

const pipelineFixture: FundamentalAnalysisPipelineStatus = {
  generatedAt: '2026-12-09T12:00:00.000Z',
  worker: {
    state: 'UNAVAILABLE',
    enabled: null,
    reason: "L'état d'exécution du worker n'est pas exposé de manière fiable par cette instance API.",
  },
  database: {
    counts: { ...statsFixture.analyses },
    pendingQueueSize: 2,
    retryEligibleFailures: 3,
    exhaustedFailures: 1,
    oldestPendingAt: '2026-12-09T11:40:00.000Z',
    latestSuccessAt: '2026-12-09T11:58:00.000Z',
    latestFailedAt: '2026-12-09T11:57:00.000Z',
  },
};

const latestFixture: LatestFundamentalAnalysesPage = {
  data: [
    {
      id: 'analysis-1',
      newsArticleId: 'news-1',
      status: 'SUCCESS',
      sentiment: 'POSITIVE',
      goldImpact: 'BULLISH',
      impactLevel: 'HIGH',
      confidence: 78,
      confidenceExplanation: 'Signal clair.',
      economicExplanation: 'Baisse des taux attendue.',
      uncertainty: null,
      keyFactors: ['Fed dovish', 'Dollar faible'],
      model: 'gemini-3.5-flash-lite',
      provider: 'gemini',
      promptVersion: 'fundamental-v1',
      latencyMs: 1240,
      analyzedAt: '2026-12-09T11:58:00.000Z',
      createdAt: '2026-12-09T11:57:50.000Z',
      updatedAt: '2026-12-09T11:58:00.000Z',
      summary: 'Baisse des taux attendue.',
      article: {
        id: 'news-1',
        title: 'Gold rises as yields fall',
        sourceName: 'Example News',
        sourceUrl: 'https://example.com/gold-rises',
        publishedAt: '2026-12-09T10:00:00.000Z',
        category: 'GOLD',
      },
    },
  ],
  pagination: { page: 1, limit: 15, total: 17, totalPages: 2, hasNext: true, hasPrev: false },
};

describe('FundamentalAnalysisPage', () => {
  beforeEach(() => {
    apiMocks.stats.mockReset().mockResolvedValue(statsFixture);
    apiMocks.status.mockReset().mockResolvedValue(pipelineFixture);
    apiMocks.latest.mockReset().mockResolvedValue(latestFixture);
  });

  it('renders backend statistics, pipeline state, and recent analyses', async () => {
    render(<FundamentalAnalysisPage />);

    expect(screen.getByRole('heading', { name: 'Analyses fondamentales' })).toBeInTheDocument();
    await screen.findByText('Gold rises as yields fall');

    const totalCard = screen.getByText('Analyses totales').closest('.fa-stat');
    expect(totalCard).toHaveTextContent('42');
    expect(screen.getByText('Worker : état non exposé')).toBeInTheDocument();
    expect(screen.getByText(/n'est pas exposé de manière fiable/i)).toBeInTheDocument();
    expect(within(screen.getByText('Statuts').closest('.fa-status-panel')!).getByText('30')).toBeInTheDocument();
    expect(screen.getByText(/Baisse des taux attendue/)).toBeInTheDocument();
  });

  it('applies latest-analysis filters and pagination', async () => {
    const user = userEvent.setup();
    render(<FundamentalAnalysisPage />);
    await screen.findByText('Gold rises as yields fall');

    await user.selectOptions(screen.getByLabelText('Statut'), 'SUCCESS');
    await waitFor(() => {
      const query = apiMocks.latest.mock.calls[apiMocks.latest.mock.calls.length - 1][0];
      expect(query).toMatchObject({ status: 'SUCCESS', page: 1 });
    });

    await user.selectOptions(screen.getByLabelText('Impact or'), 'BULLISH');
    await waitFor(() => {
      const query = apiMocks.latest.mock.calls[apiMocks.latest.mock.calls.length - 1][0];
      expect(query).toMatchObject({ goldImpact: 'BULLISH', status: 'SUCCESS', page: 1 });
    });

    await user.click(screen.getByRole('button', { name: /Suivant/i }));
    await waitFor(() => {
      const query = apiMocks.latest.mock.calls[apiMocks.latest.mock.calls.length - 1][0];
      expect(query).toMatchObject({ goldImpact: 'BULLISH', status: 'SUCCESS', page: 2 });
    });
  });

  it('shows a latest-analysis error and retries the request', async () => {
    const user = userEvent.setup();
    apiMocks.latest.mockRejectedValueOnce(new Error('Base indisponible.'));
    render(<FundamentalAnalysisPage />);

    await screen.findByText('Analyses indisponibles');
    expect(screen.getByText('Base indisponible.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Réessayer/i }));
    await screen.findByText('Gold rises as yields fall');
    expect(apiMocks.latest).toHaveBeenCalledTimes(2);
  });

  it('opens the safe analysis detail for a selected version', async () => {
    const user = userEvent.setup();
    render(<FundamentalAnalysisPage />);
    await screen.findByText('Gold rises as yields fall');

    await user.click(screen.getByRole('button', { name: /Gold rises as yields fall/ }));
    expect(screen.getByText('VERSION SÉLECTIONNÉE')).toBeInTheDocument();
    expect(screen.getByText('Justification de la confiance')).toBeInTheDocument();
    expect(screen.getByText('Baisse des taux attendue.')).toBeInTheDocument();
    expect(screen.getByText('Fed dovish')).toBeInTheDocument();
  });
});
