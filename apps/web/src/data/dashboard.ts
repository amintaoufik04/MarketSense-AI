export type DataStatus = 'REAL' | 'DEMO' | 'NOT_CONFIGURED' | 'ERROR';
export type Trend = 'BULLISH' | 'BEARISH' | 'NEUTRAL';
export type ImpactLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type SessionKey = 'ASIAN' | 'LONDON' | 'NEW_YORK';
export type DashboardPeriod = 'today' | '7d' | '30d';

export type SessionPrediction = {
  session: SessionKey;
  label: string;
  hoursUtc: string;
  trend: Trend;
  probabilities: { bullish: number; bearish: number; neutral: number };
  factors: string[];
  explanation: string;
  predictedAt: string;
  modelVersion: string;
  modelStatus: DataStatus;
  source: DataStatus;
};

export type EconomicEvent = {
  id: string;
  name: string;
  country: string;
  currency: string;
  date: string;
  timeUtc: string;
  impact: ImpactLevel;
  previous: string | null;
  forecast: string | null;
  actual: string | null;
  sourceType: DataStatus;
  dayOffset: number;
};

export type DashboardSnapshot = {
  period: DashboardPeriod;
  dataStatus: DataStatus;
  modelStatus: DataStatus;
  lastSyncAt: string;
  sentiment: {
    trend: Trend;
    breakdown: { positive: number; neutral: number; negative: number };
    newsAnalyzed: number;
  };
  newsAnalyzed: { count: number; change24h: number; sparkline: number[] };
  events: { count: number; nextEvent: string | null; nextEventImpact: ImpactLevel | null };
  sessions: SessionPrediction[];
  calendar: EconomicEvent[];
};

export const DASHBOARD_PERIODS: { value: DashboardPeriod; label: string }[] = [
  { value: 'today', label: "Aujourd'hui" },
  { value: '7d', label: '7 jours' },
  { value: '30d', label: '30 jours' },
];

export const SESSION_ORDER: SessionKey[] = ['ASIAN', 'LONDON', 'NEW_YORK'];

export const SESSION_META: Record<SessionKey, { label: string; hoursUtc: string }> = {
  ASIAN: { label: 'Asian', hoursUtc: '00:00 – 09:00 UTC' },
  LONDON: { label: 'London', hoursUtc: '08:00 – 17:00 UTC' },
  NEW_YORK: { label: 'New York', hoursUtc: '13:00 – 22:00 UTC' },
};

const MINUTE = 60_000;

function minutesAgo(minutes: number) {
  return new Date(Date.now() - minutes * MINUTE).toISOString();
}

function daysFromNow(days: number) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const PERIOD_META: Record<
  DashboardPeriod,
  {
    sentiment: DashboardSnapshot['sentiment'];
    newsAnalyzed: DashboardSnapshot['newsAnalyzed'];
    calendarLimit: number;
  }
> = {
  today: {
    sentiment: { trend: 'NEUTRAL', breakdown: { positive: 32, neutral: 36, negative: 32 }, newsAnalyzed: 24 },
    newsAnalyzed: { count: 24, change24h: 8, sparkline: [12, 18, 9, 21, 17, 26, 24] },
    calendarLimit: 3,
  },
  '7d': {
    sentiment: { trend: 'BULLISH', breakdown: { positive: 48, neutral: 30, negative: 22 }, newsAnalyzed: 146 },
    newsAnalyzed: { count: 146, change24h: 37, sparkline: [18, 22, 16, 28, 31, 27, 34] },
    calendarLimit: 5,
  },
  '30d': {
    sentiment: { trend: 'BULLISH', breakdown: { positive: 44, neutral: 34, negative: 22 }, newsAnalyzed: 612 },
    newsAnalyzed: { count: 612, change24h: 92, sparkline: [42, 55, 48, 61, 58, 70, 66] },
    calendarLimit: 5,
  },
};

const DEMO_CALENDAR: Omit<EconomicEvent, 'date'>[] = [
  {
    id: 'event-pce',
    name: 'Indice des prix PCE',
    country: 'États-Unis',
    currency: 'USD',
    timeUtc: '15:00',
    impact: 'HIGH',
    previous: '2,4 %',
    forecast: '2,6 %',
    actual: null,
    sourceType: 'DEMO',
    dayOffset: 0,
  },
  {
    id: 'event-crude',
    name: 'Stocks de pétrole brut',
    country: 'États-Unis',
    currency: 'USD',
    timeUtc: '16:30',
    impact: 'MEDIUM',
    previous: '-1,2 M',
    forecast: '-0,8 M',
    actual: null,
    sourceType: 'DEMO',
    dayOffset: 0,
  },
  {
    id: 'event-fomc',
    name: 'Minutes du FOMC',
    country: 'États-Unis',
    currency: 'USD',
    timeUtc: '19:00',
    impact: 'HIGH',
    previous: null,
    forecast: null,
    actual: null,
    sourceType: 'DEMO',
    dayOffset: 0,
  },
  {
    id: 'event-eu-cpi',
    name: 'Inflation IPC zone euro',
    country: 'Zone euro',
    currency: 'EUR',
    timeUtc: '10:00',
    impact: 'MEDIUM',
    previous: '2,1 %',
    forecast: '2,0 %',
    actual: null,
    sourceType: 'DEMO',
    dayOffset: 1,
  },
  {
    id: 'event-nfp',
    name: 'Rapport sur l’emploi non agricole (NFP)',
    country: 'États-Unis',
    currency: 'USD',
    timeUtc: '12:30',
    impact: 'HIGH',
    previous: '175 K',
    forecast: '160 K',
    actual: null,
    sourceType: 'DEMO',
    dayOffset: 2,
  },
];

const DEMO_SESSIONS: SessionPrediction[] = [
  {
    session: 'ASIAN',
    label: 'Asian',
    hoursUtc: '00:00 – 09:00 UTC',
    trend: 'BULLISH',
    probabilities: { bullish: 58, bearish: 18, neutral: 24 },
    factors: ['Demande asiatique soutenue', 'Dollar stable en ouverture', 'Flux refuge modérés'],
    explanation: "Biais haussier prudent porté par la demande physique et un dollar sans direction marquée.",
    predictedAt: minutesAgo(55),
    modelVersion: 'demo-0.0',
    modelStatus: 'DEMO',
    source: 'DEMO',
  },
  {
    session: 'LONDON',
    label: 'London',
    hoursUtc: '08:00 – 17:00 UTC',
    trend: 'NEUTRAL',
    probabilities: { bullish: 32, bearish: 27, neutral: 41 },
    factors: ['Attente des données américaines', 'Volatilité contenue', 'Liquidités en hausse'],
    explanation: "La session londonienne devrait rester équilibrée avant les publications macroéconomiques.",
    predictedAt: minutesAgo(30),
    modelVersion: 'demo-0.0',
    modelStatus: 'DEMO',
    source: 'DEMO',
  },
  {
    session: 'NEW_YORK',
    label: 'New York',
    hoursUtc: '13:00 – 22:00 UTC',
    trend: 'BEARISH',
    probabilities: { bullish: 22, bearish: 52, neutral: 26 },
    factors: ['Rendements US en hausse', 'Publication PCE', 'Prise de profits'],
    explanation: "Un biais baissier se dessine si les rendements américains poursuivent leur progression.",
    predictedAt: minutesAgo(12),
    modelVersion: 'demo-0.0',
    modelStatus: 'DEMO',
    source: 'DEMO',
  },
];

export function buildDemoSnapshot(period: DashboardPeriod): DashboardSnapshot {
  const meta = PERIOD_META[period];
  const calendar = DEMO_CALENDAR.slice(0, meta.calendarLimit).map((event) => ({
    ...event,
    date: daysFromNow(event.dayOffset),
  }));
  const nextEvent = calendar[0];

  return {
    period,
    dataStatus: 'DEMO',
    modelStatus: 'NOT_CONFIGURED',
    lastSyncAt: new Date().toISOString(),
    sentiment: meta.sentiment,
    newsAnalyzed: meta.newsAnalyzed,
    events: {
      count: calendar.length,
      nextEvent: nextEvent ? nextEvent.name : null,
      nextEventImpact: nextEvent ? nextEvent.impact : null,
    },
    sessions: DEMO_SESSIONS.map((session) => ({ ...session })),
    calendar,
  };
}
