import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PredictionsPage from './PredictionsPage';
import type { AuthUser } from '../authTypes';
import { ApiRequestError } from '../api/http';
import type {
  PredictionEvidence,
  PredictionListResult,
  PredictionsStatus,
  PublicMarketPrediction,
} from '../api/predictions';

const apiMocks = vi.hoisted(() => ({
  status: vi.fn(),
  list: vi.fn(),
  evidence: vi.fn(),
  generate: vi.fn(),
  readAccessToken: vi.fn(),
}));

vi.mock('../api/predictions', () => ({
  fetchPredictionsStatus: apiMocks.status,
  fetchPredictions: apiMocks.list,
  fetchPredictionEvidence: apiMocks.evidence,
  generatePredictions: apiMocks.generate,
}));

vi.mock('../api/session', () => ({
  readAccessToken: apiMocks.readAccessToken,
}));

const adminUser: AuthUser = {
  id: 'u-admin',
  email: 'admin@example.com',
  fullName: 'Admin User',
  role: 'ADMIN',
  createdAt: '2026-01-01T00:00:00.000Z',
  isActive: true,
};

const traderUser: AuthUser = { ...adminUser, id: 'u-trader', role: 'TRADER', email: 'trader@example.com' };

function makePrediction(overrides: Partial<PublicMarketPrediction> = {}): PublicMarketPrediction {
  return {
    id: 'pred-asian',
    session: 'ASIAN',
    direction: 'BULLISH',
    status: 'GENERATED',
    referenceDate: '2026-12-14T00:00:00.000Z',
    dataCutoffAt: '2026-12-14T00:00:00.000Z',
    windowStart: '2026-12-14T00:00:00.000Z',
    windowEnd: '2026-12-14T09:00:00.000Z',
    evidenceCount: 2,
    metrics: {
      bullishWeight: 1.2,
      bearishWeight: 0.3,
      neutralWeight: 0.1,
      totalWeight: 1.6,
      netScore: 0.9,
      normalizedScore: 0.56,
      agreement: 0.7,
      freshness: 0.8,
      diversity: 0.6,
    },
    confidence: 72,
    probabilities: { bullish: 62, bearish: 18, neutral: 20 },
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
        publishedAt: '2026-12-13T20:00:00.000Z',
        sourceName: 'Reuters',
      },
    ],
    explanation: 'Biais haussier soutenu par un ton Fed dovish.',
    insufficientReasons: [],
    engineVersion: 'fundamental-v1',
    generatedAt: '2026-12-14T00:05:00.000Z',
    ...overrides,
  };
}

const asian = makePrediction();
const londonInsufficient = makePrediction({
  id: 'pred-london',
  session: 'LONDON',
  direction: null,
  status: 'INSUFFICIENT_DATA',
  confidence: 22,
  probabilities: null,
  factors: [],
  evidenceCount: 0,
  explanation: 'Données insuffisantes pour une direction fiable.',
  insufficientReasons: ['Aucune analyse fondamentale exploitable dans la fenêtre.'],
});
const newYork = makePrediction({
  id: 'pred-ny',
  session: 'NEW_YORK',
  direction: 'BEARISH',
  probabilities: { bullish: 20, bearish: 55, neutral: 25 },
  explanation: 'Pression baissière avant NFP.',
});

const statusFixture: PredictionsStatus = {
  generatedAt: '2026-12-14T01:00:00.000Z',
  engineVersion: 'fundamental-v1',
  automaticGeneration: {
    available: true,
    engineVersion: 'fundamental-v1',
    lastReferenceDate: '2026-12-14T00:00:00.000Z',
    lastGeneratedAt: '2026-12-14T00:05:00.000Z',
  },
  sessions: [
    { session: 'ASIAN', windowStart: '2026-12-14T00:00:00.000Z', windowEnd: '2026-12-14T09:00:00.000Z', dataCutoffAt: '2026-12-14T00:00:00.000Z', cutoffReached: true, latestPrediction: asian },
    { session: 'LONDON', windowStart: '2026-12-14T08:00:00.000Z', windowEnd: '2026-12-14T17:00:00.000Z', dataCutoffAt: '2026-12-14T08:00:00.000Z', cutoffReached: true, latestPrediction: londonInsufficient },
    { session: 'NEW_YORK', windowStart: '2026-12-14T13:00:00.000Z', windowEnd: '2026-12-14T22:00:00.000Z', dataCutoffAt: '2026-12-14T13:00:00.000Z', cutoffReached: false, latestPrediction: newYork },
  ],
};

const historyFixture: PredictionListResult = {
  data: [asian, londonInsufficient],
  pagination: { page: 1, limit: 10, total: 12, totalPages: 2, hasNext: true, hasPrev: false },
};

const evidenceFixture: PredictionEvidence = {
  predictionId: asian.id,
  engineVersion: asian.engineVersion,
  session: asian.session,
  status: asian.status,
  direction: asian.direction,
  referenceDate: asian.referenceDate,
  dataCutoffAt: asian.dataCutoffAt,
  windowStart: asian.windowStart,
  windowEnd: asian.windowEnd,
  evidenceCount: asian.evidenceCount,
  metrics: asian.metrics,
  confidence: asian.confidence,
  probabilities: asian.probabilities,
  factors: asian.factors,
  explanation: asian.explanation,
  insufficientReasons: asian.insufficientReasons,
  generatedAt: asian.generatedAt,
};

describe('PredictionsPage', () => {
  beforeEach(() => {
    apiMocks.readAccessToken.mockReset().mockReturnValue('header.payload.signature');
    apiMocks.status.mockReset().mockResolvedValue(statusFixture);
    apiMocks.list.mockReset().mockResolvedValue(historyFixture);
    apiMocks.evidence.mockReset().mockResolvedValue(evidenceFixture);
    apiMocks.generate.mockReset().mockResolvedValue({
      generatedAt: '2026-12-14T01:10:00.000Z',
      referenceDate: '2026-12-14T00:00:00.000Z',
      predictions: [asian],
    });
  });

  it('renders latest sessions, direction mapping, and insufficient-data state', async () => {
    render(<PredictionsPage user={traderUser} />);

    await screen.findAllByText('Biais haussier soutenu par un ton Fed dovish.');
    expect(screen.getAllByText('Haussier').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Baissier').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Données insuffisantes').length).toBeGreaterThan(0);
    expect(screen.getByText('Probabilités indisponibles (Données insuffisantes).')).toBeInTheDocument();
    expect(screen.getByText("Aucune analyse fondamentale exploitable dans la fenêtre.")).toBeInTheDocument();
    expect(screen.getAllByText('Reuters').length).toBeGreaterThan(0);
  });

  it('renders backend-shaped factors without invented fields', async () => {
    const backendShaped = makePrediction({
      id: 'pred-backend',
      factors: [
        {
          analysisId: 'a-backend',
          newsArticleId: 'n-backend',
          category: 'FED',
          goldImpact: 'BEARISH',
          impactLevel: 'HIGH',
          confidence: 85,
          weight: 0.619,
          contribution: -0.619,
          publishedAt: '2026-12-12T05:56:52.000Z',
          sourceName: 'economictimes.indiatimes.com',
        },
      ],
    });
    apiMocks.status.mockResolvedValue({
      ...statusFixture,
      sessions: statusFixture.sessions.map((item, index) => index === 0 ? { ...item, latestPrediction: backendShaped } : item),
    });
    apiMocks.list.mockResolvedValue({ ...historyFixture, data: [backendShaped] });

    render(<PredictionsPage user={traderUser} />);

    expect((await screen.findAllByText('economictimes.indiatimes.com')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Baissier').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Fed').length).toBeGreaterThan(0);
  });

  it('renders malformed optional factor fields without a blank page', async () => {
    const malformedFactor = {
      analysisId: 'a-malformed',
      newsArticleId: 'n-malformed',
    } as unknown as PublicMarketPrediction['factors'][number];
    const malformed = makePrediction({ id: 'pred-malformed', factors: [malformedFactor] });
    apiMocks.status.mockResolvedValue({
      ...statusFixture,
      sessions: statusFixture.sessions.map((item, index) => index === 0 ? { ...item, latestPrediction: malformed } : item),
    });
    apiMocks.list.mockResolvedValue({ ...historyFixture, data: [malformed] });

    render(<PredictionsPage user={traderUser} />);

    expect(await screen.findAllByText('Date indisponible')).not.toHaveLength(0);
    expect(screen.getAllByText('Impact indisponible').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Catégorie indisponible').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/—/).length).toBeGreaterThan(0);
  });

  it('shows history pagination and applies filters', async () => {
    const user = userEvent.setup();
    render(<PredictionsPage user={traderUser} />);
    await screen.findAllByText('Biais haussier soutenu par un ton Fed dovish.');

    const historyHeading = screen.getByRole('heading', { name: 'Historique des prédictions' });
    const historyPanel = historyHeading.closest('section');
    expect(historyPanel).not.toBeNull();

    await user.selectOptions(within(historyPanel as HTMLElement).getByLabelText('Session'), 'ASIAN');
    await waitFor(() => {
      const last = apiMocks.list.mock.calls[apiMocks.list.mock.calls.length - 1][0];
      expect(last).toMatchObject({ session: 'ASIAN', page: 1 });
      expect(apiMocks.list.mock.calls[apiMocks.list.mock.calls.length - 1][1]).toBe('header.payload.signature');
    });

    await user.click(within(historyPanel as HTMLElement).getByRole('button', { name: /Suivant/i }));
    await waitFor(() => {
      const last = apiMocks.list.mock.calls[apiMocks.list.mock.calls.length - 1][0];
      expect(last).toMatchObject({ session: 'ASIAN', page: 2 });
      expect(apiMocks.list.mock.calls[apiMocks.list.mock.calls.length - 1][1]).toBe('header.payload.signature');
    });
  });

  it('loads evidence for a selected prediction', async () => {
    const user = userEvent.setup();
    render(<PredictionsPage user={traderUser} />);
    await screen.findAllByText('Biais haussier soutenu par un ton Fed dovish.');

    await user.click(screen.getAllByRole('button', { name: "Voir l'evidence" })[0]);
    await screen.findByText('DÉTAIL / EVIDENCE');
    await waitFor(() => expect(apiMocks.evidence).toHaveBeenCalledWith('pred-asian', 'header.payload.signature'));
    expect(screen.getByText('Evidence (facteurs contributifs)')).toBeInTheDocument();
  });

  it('hides generate action for TRADER and allows ADMIN to generate', async () => {
    const { rerender } = render(<PredictionsPage user={traderUser} />);
    await screen.findAllByText('Biais haussier soutenu par un ton Fed dovish.');
    expect(screen.queryByRole('button', { name: /^Générer$/i })).not.toBeInTheDocument();
    expect(screen.getByText(/réservée aux administrateurs/i)).toBeInTheDocument();

    rerender(<PredictionsPage user={adminUser} />);
    const generateButton = await screen.findByRole('button', { name: /^Générer$/i });
    await userEvent.click(generateButton);

    await waitFor(() => expect(apiMocks.generate).toHaveBeenCalled());
    expect(apiMocks.generate.mock.calls[0][0]).toBe('header.payload.signature');
    expect(apiMocks.generate.mock.calls[0][1]).toEqual({ sessions: ['ASIAN', 'LONDON', 'NEW_YORK'] });
  });

  it('shows error state when history fails', async () => {
    apiMocks.list.mockRejectedValueOnce(new Error('Backend indisponible'));
    render(<PredictionsPage user={traderUser} />);

    await screen.findByText('Historique indisponible');
    expect(screen.getByText('Backend indisponible')).toBeInTheDocument();
  });

  it('shows loading states while status and history are pending', () => {
    apiMocks.status.mockReturnValue(new Promise(() => undefined));
    apiMocks.list.mockReturnValue(new Promise(() => undefined));
    render(<PredictionsPage user={traderUser} />);

    expect(screen.getByText('Chargement du statut...')).toBeInTheDocument();
    expect(screen.getByText('Chargement des prédictions...')).toBeInTheDocument();
    expect(screen.getByText("Chargement de l'historique...")).toBeInTheDocument();
  });

  it('shows empty states when no prediction exists', async () => {
    apiMocks.status.mockResolvedValue({
      ...statusFixture,
      sessions: statusFixture.sessions.map((session) => ({ ...session, latestPrediction: null })),
    });
    apiMocks.list.mockResolvedValue({
      data: [],
      pagination: { page: 1, limit: 10, total: 0, totalPages: 0, hasNext: false, hasPrev: false },
    });
    render(<PredictionsPage user={traderUser} />);

    expect(await screen.findByText('Aucune prédiction disponible')).toBeInTheDocument();
    expect(await screen.findByText('Aucune prédiction')).toBeInTheDocument();
    expect(screen.getByText("L'historique est vide pour le moment.")).toBeInTheDocument();
  });

  it('passes the access token to status, history and evidence reads', async () => {
    render(<PredictionsPage user={traderUser} />);
    await screen.findAllByText('Biais haussier soutenu par un ton Fed dovish.');
    expect(apiMocks.status.mock.calls[0][0]).toBe('header.payload.signature');
    expect(apiMocks.list.mock.calls[0][1]).toBe('header.payload.signature');

    await userEvent.click(screen.getAllByRole('button', { name: "Voir l'evidence" })[0]);
    await waitFor(() => expect(apiMocks.evidence).toHaveBeenCalledWith('pred-asian', 'header.payload.signature'));
  });

  it('does not send unauthenticated reads when the token is missing', async () => {
    apiMocks.readAccessToken.mockReturnValue(null);
    render(<PredictionsPage user={traderUser} />);

    expect((await screen.findAllByText('Votre session a expir\u00e9. Reconnectez-vous.')).length).toBeGreaterThan(0);
    expect(apiMocks.status).not.toHaveBeenCalled();
    expect(apiMocks.list).not.toHaveBeenCalled();
    expect(apiMocks.evidence).not.toHaveBeenCalled();
  });

  it('maps 401 responses from reads to explicit user messages', async () => {
    apiMocks.status.mockRejectedValueOnce(new ApiRequestError('Session expir\u00e9e.', 401));
    render(<PredictionsPage user={traderUser} />);
    expect((await screen.findAllByText('Votre session a expir\u00e9. Reconnectez-vous.')).length).toBeGreaterThan(0);
  });

  it('maps 403 responses from history reads to explicit user messages', async () => {
    apiMocks.list.mockReset().mockRejectedValue(new ApiRequestError('Acc\u00e8s refus\u00e9.', 403));
    render(<PredictionsPage user={traderUser} />);
    expect((await screen.findAllByText(/permissions n\u00e9cessaires/)).length).toBeGreaterThan(0);
  });

});
