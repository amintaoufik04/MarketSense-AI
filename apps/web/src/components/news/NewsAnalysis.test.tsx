import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import NewsAnalysis from './NewsAnalysis';
import { ApiRequestError } from '../../api/http';
import type { ArticleAnalysisStatus, PublicFundamentalAnalysis } from '../../api/fundamentalAnalysis';

const apiMocks = vi.hoisted(() => ({
  status: vi.fn(),
  trigger: vi.fn(),
}));

vi.mock('../../api/fundamentalAnalysis', () => ({
  fetchArticleAnalysisStatus: apiMocks.status,
  triggerArticleAnalysis: apiMocks.trigger,
}));

vi.mock('../../api/session', () => ({
  readAccessToken: () => 'jwt-token',
}));

const baseCounts = {
  total: 0,
  pending: 0,
  running: 0,
  success: 0,
  failed: 0,
  skipped: 0,
  byStatus: { PENDING: 0, RUNNING: 0, SUCCESS: 0, FAILED: 0, SKIPPED: 0 },
};

const analysis: PublicFundamentalAnalysis = {
  id: 'analysis-1',
  newsArticleId: 'news-1',
  status: 'SUCCESS',
  sentiment: 'POSITIVE',
  goldImpact: 'BULLISH',
  impactLevel: 'HIGH',
  confidence: 78,
  confidenceExplanation: 'Signal clair.',
  economicExplanation: 'Baisse des taux attendue.',
  uncertainty: 'Révision possible des données.',
  keyFactors: ['Fed dovish'],
  model: 'gemini-3.5-flash-lite',
  provider: 'gemini',
  promptVersion: 'fundamental-v1',
  latencyMs: 1240,
  analyzedAt: '2026-12-09T11:58:00.000Z',
  createdAt: '2026-12-09T11:57:50.000Z',
  updatedAt: '2026-12-09T11:58:00.000Z',
};

function statusFixture(overrides: Partial<ArticleAnalysisStatus>): ArticleAnalysisStatus {
  return {
    newsArticleId: 'news-1',
    status: 'NOT_ANALYZED',
    hasAnalysis: false,
    hasSuccessfulAnalysis: false,
    counts: baseCounts,
    latestAnalysis: null,
    ...overrides,
  };
}

describe('NewsAnalysis', () => {
  beforeEach(() => {
    apiMocks.status.mockReset().mockResolvedValue(statusFixture({}));
    apiMocks.trigger.mockReset().mockResolvedValue(analysis);
  });

  it('allows an administrator to analyze a missing article analysis once while a request is in flight', async () => {
    const user = userEvent.setup();
    let resolveTrigger: (value: PublicFundamentalAnalysis) => void = () => undefined;
    apiMocks.trigger.mockReturnValueOnce(new Promise((resolve) => {
      resolveTrigger = resolve;
    }));

    render(<NewsAnalysis articleId="news-1" isAdmin />);

    await screen.findByText('Non analysée');
    const button = screen.getByRole('button', { name: /Analyser/i });
    await user.dblClick(button);

    expect(apiMocks.trigger).toHaveBeenCalledTimes(1);
    expect(apiMocks.trigger).toHaveBeenCalledWith('news-1', 'jwt-token');

    apiMocks.status.mockResolvedValue(statusFixture({
      status: 'SUCCESS',
      hasAnalysis: true,
      hasSuccessfulAnalysis: true,
      latestAnalysis: analysis,
      counts: { ...baseCounts, total: 1, success: 1, byStatus: { ...baseCounts.byStatus, SUCCESS: 1 } },
    }));
    await act(async () => {
      resolveTrigger(analysis);
    });
    await waitFor(() => expect(apiMocks.status.mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(await screen.findByText('Justification de la confiance')).toBeInTheDocument();
  });

  it('shows successful analysis details and hides the admin action for regular users', async () => {
    const user = userEvent.setup();
    apiMocks.status.mockResolvedValue(statusFixture({
      status: 'SUCCESS',
      hasAnalysis: true,
      hasSuccessfulAnalysis: true,
      latestAnalysis: analysis,
      counts: { ...baseCounts, total: 1, success: 1, byStatus: { ...baseCounts.byStatus, SUCCESS: 1 } },
    }));

    render(<NewsAnalysis articleId="news-1" isAdmin={false} />);
    await screen.findByText('Réussie');
    expect(screen.queryByRole('button', { name: /Analyser/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Détails/i }));
    expect(screen.getByText('Justification de la confiance')).toBeInTheDocument();
    expect(screen.getByText('Fed dovish')).toBeInTheDocument();
  });

  it('disables the action while an analysis is running', async () => {
    apiMocks.status.mockResolvedValue(statusFixture({
      status: 'RUNNING',
      hasAnalysis: true,
      counts: { ...baseCounts, total: 1, running: 1, byStatus: { ...baseCounts.byStatus, RUNNING: 1 } },
      latestAnalysis: { ...analysis, status: 'RUNNING', analyzedAt: null },
    }));

    render(<NewsAnalysis articleId="news-1" isAdmin />);
    const button = await screen.findByRole('button', { name: /En cours/i });
    expect(button).toBeDisabled();
    expect(screen.getByText(/Une analyse est en cours pour cet article/i)).toBeInTheDocument();
  });

  it('surfaces conflict errors and refreshes the article status', async () => {
    const user = userEvent.setup();
    apiMocks.trigger.mockRejectedValueOnce(new ApiRequestError(
      'Une analyse est déjà en cours pour cet article.',
      409,
      'ANALYSIS_ALREADY_RUNNING',
    ));

    render(<NewsAnalysis articleId="news-1" isAdmin />);
    await screen.findByText('Non analysée');
    await user.click(screen.getByRole('button', { name: /Analyser/i }));

    expect(await screen.findByText('Une analyse est déjà en cours pour cet article.')).toBeInTheDocument();
    await waitFor(() => expect(apiMocks.status.mock.calls.length).toBeGreaterThanOrEqual(2));
  });
});
