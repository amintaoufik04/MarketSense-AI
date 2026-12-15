import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FundamentalAnalysisRepository } from '../fundamental-analysis/fundamental-analysis.repository';
import type {
  SuccessfulPredictionAnalysis,
} from '../fundamental-analysis/types/fundamental-analysis.types';
import { generateSessionPrediction } from './prediction-engine';
import {
  resolvePredictionEngineConfig,
  type PartialPredictionEngineConfig,
  type PredictionEngineConfig,
} from './prediction-engine.config';
import {
  SESSION_WINDOW_ORDER,
  resolveSessionWindow,
  type ResolvedSessionWindow,
} from './prediction-session';
import { MarketPredictionRepository } from './market-prediction.repository';
import { toPredictionEvidence, toPublicMarketPrediction } from './prediction.mapper';
import type { GeneratePredictionsDto } from './dto/generate-predictions.dto';
import type { PredictionsQueryDto } from './dto/predictions-query.dto';
import type {
  GeneratePredictionsResult,
  LatestPredictionsResult,
  PredictionEvidence,
  PredictionListResult,
  PredictionStatusSession,
  PredictionsStatus,
  PublicMarketPrediction,
} from './types/market-prediction-api.types';
import type {
  MarketPredictionRecord,
  MarketPredictionStatus,
} from './types/market-prediction.types';
import {
  PREDICTION_DIRECTIONS,
  PREDICTION_SESSIONS,
  type FundamentalPredictionInput,
  type PredictionDirection,
  type PredictionSession,
} from './types/prediction.types';

const MS_PER_HOUR = 3_600_000;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

export type PredictionsServiceOptions = {
  now?: () => Date;
  config?: PartialPredictionEngineConfig;
};

function startOfUtcDay(value: Date): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

function parseDateOnly(value: string): Date {
  const match = DATE_ONLY.exec(value);
  if (!match) {
    throw new BadRequestException('La date doit respecter le format YYYY-MM-DD.');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new BadRequestException('La date fournie est invalide.');
  }
  return parsed;
}

function parseReferenceDay(value: Date | string | undefined, now: Date): Date {
  let reference: Date;
  if (value === undefined) {
    reference = startOfUtcDay(now);
  } else if (value instanceof Date) {
    reference = value;
  } else {
    const text = String(value).trim();
    reference = DATE_ONLY.test(text) ? parseDateOnly(text) : new Date(text);
  }

  if (!Number.isFinite(reference.getTime())) {
    throw new BadRequestException('La date de référence est invalide.');
  }

  const day = startOfUtcDay(reference);
  if (day.getTime() > startOfUtcDay(now).getTime()) {
    throw new BadRequestException('La date de référence ne peut pas être future.');
  }
  return day;
}

function dateBoundary(value: string | undefined, endOfDay: boolean): Date | undefined {
  if (!value) return undefined;
  if (DATE_ONLY.test(value)) {
    const date = parseDateOnly(value);
    if (endOfDay) date.setUTCHours(23, 59, 59, 999);
    return date;
  }
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) {
    throw new BadRequestException('La date fournie est invalide.');
  }
  return parsed;
}

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function assertSession(session: PredictionSession): PredictionSession {
  if (!PREDICTION_SESSIONS.includes(session)) {
    throw new BadRequestException(
      `Session invalide. Valeurs autorisées: ${PREDICTION_SESSIONS.join(', ')}.`,
    );
  }
  return session;
}

function toEngineInput(row: SuccessfulPredictionAnalysis): FundamentalPredictionInput {
  return {
    analysisId: row.analysisId,
    newsArticleId: row.newsArticleId,
    analyzedAt: row.analyzedAt,
    publishedAt: row.publishedAt,
    category: row.category as FundamentalPredictionInput['category'],
    sentiment: row.sentiment,
    goldImpact: row.goldImpact,
    impactLevel: row.impactLevel,
    confidence: row.confidence,
    economicExplanation: row.economicExplanation,
    uncertainty: row.uncertainty,
    sourceName: row.sourceName,
    canonicalUrl: row.canonicalUrl,
    title: row.title,
  };
}

@Injectable()
export class PredictionsService {
  private readonly now: () => Date;
  private readonly config: PredictionEngineConfig;

  constructor(
    private readonly analyses: FundamentalAnalysisRepository,
    private readonly predictions: MarketPredictionRepository,
    options: PredictionsServiceOptions = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.config = resolvePredictionEngineConfig(options.config);
  }

  private requestedWindows(
    referenceDay: Date,
    now: Date,
    requested: PredictionSession[] | undefined,
  ): ResolvedSessionWindow[] {
    const explicit = Array.isArray(requested) && requested.length > 0;
    const sessions = explicit
      ? requested
      : SESSION_WINDOW_ORDER.filter((session) => {
          const window = resolveSessionWindow(
            session,
            referenceDay,
            this.config.sessionWindows[session],
          );
          return Date.parse(window.dataCutoffAt) <= now.getTime();
        });

    const seen = new Set<PredictionSession>();
    return sessions.map((session) => {
      const normalized = assertSession(session);
      if (seen.has(normalized)) {
        throw new BadRequestException('Les sessions demandées doivent être uniques.');
      }
      seen.add(normalized);
      const window = resolveSessionWindow(
        normalized,
        referenceDay,
        this.config.sessionWindows[normalized],
      );
      if (explicit && Date.parse(window.dataCutoffAt) > now.getTime()) {
        throw new BadRequestException(
          `La session ${normalized} n'a pas encore atteint son cutoff UTC.`,
        );
      }
      return window;
    });
  }

  private async loadAnalyses(
    windows: ResolvedSessionWindow[],
  ): Promise<FundamentalPredictionInput[]> {
    if (windows.length === 0) return [];
    const cutoffs = windows.map((window) => Date.parse(window.dataCutoffAt));
    const minCutoff = Math.min(...cutoffs);
    const maxCutoff = Math.max(...cutoffs);
    const from = new Date(
      minCutoff - Math.max(0, this.config.lookbackHours) * MS_PER_HOUR,
    ).toISOString();
    const to = new Date(maxCutoff).toISOString();
    const rows = await this.analyses.findSuccessfulPredictionAnalyses({
      from,
      to,
      limit: 1000,
    });
    return rows.map(toEngineInput);
  }

  async generate(input: GeneratePredictionsDto = {}): Promise<GeneratePredictionsResult> {
    const now = this.now();
    const referenceDay = parseReferenceDay(input.referenceDate, now);
    const windows = this.requestedWindows(referenceDay, now, input.sessions);
    const analyses = await this.loadAnalyses(windows);
    const configSnapshot = JSON.parse(JSON.stringify(this.config)) as Record<string, unknown>;

    const saved: MarketPredictionRecord[] = [];
    for (const window of windows) {
      const prediction = generateSessionPrediction(window.session, analyses, {
        referenceDate: referenceDay,
        config: this.config,
      });
      saved.push(
        await this.predictions.save({
          prediction,
          config: configSnapshot,
          generatedAt: now,
        }),
      );
    }

    return {
      generatedAt: now.toISOString(),
      referenceDate: referenceDay.toISOString(),
      predictions: saved.map(toPublicMarketPrediction),
    };
  }

  async getLatest(): Promise<LatestPredictionsResult> {
    const rows = await Promise.all(
      SESSION_WINDOW_ORDER.map((session) => this.predictions.findLatestBySession(session)),
    );
    const data: PublicMarketPrediction[] = [];
    for (const row of rows) {
      if (row) data.push(toPublicMarketPrediction(row));
    }
    return { generatedAt: this.now().toISOString(), data };
  }

  async getLatestBySession(session: PredictionSession): Promise<PublicMarketPrediction> {
    const normalized = assertSession(session);
    const row = await this.predictions.findLatestBySession(normalized);
    if (!row) throw new NotFoundException('Aucune prédiction disponible pour cette session.');
    return toPublicMarketPrediction(row);
  }

  async list(query: PredictionsQueryDto): Promise<PredictionListResult> {
    const from = dateBoundary(query.from, false);
    const to = dateBoundary(query.to, true);
    if (from && to && from.getTime() > to.getTime()) {
      throw new BadRequestException('La date de début doit précéder la date de fin.');
    }

    const session = query.session ? assertSession(query.session) : undefined;
    const status = query.status as MarketPredictionStatus | undefined;
    const direction = query.direction as PredictionDirection | undefined;
    if (direction && !PREDICTION_DIRECTIONS.includes(direction)) {
      throw new BadRequestException('Direction invalide.');
    }

    const page = clampInt(query.page, 1, 1, 100_000);
    const limit = clampInt(query.limit, 20, 1, 100);
    const result = await this.predictions.list({
      session,
      status,
      direction,
      from,
      to,
      page,
      limit,
    });
    const totalPages = Math.max(1, Math.ceil(result.total / limit));

    return {
      data: result.rows.map(toPublicMarketPrediction),
      pagination: {
        page,
        limit,
        total: result.total,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    };
  }

  async getById(id: string): Promise<PublicMarketPrediction> {
    const row = await this.predictions.findById(id);
    if (!row) throw new NotFoundException('Prédiction introuvable.');
    return toPublicMarketPrediction(row);
  }

  async getEvidence(id: string): Promise<PredictionEvidence> {
    const row = await this.predictions.findById(id);
    if (!row) throw new NotFoundException('Prédiction introuvable.');
    return toPredictionEvidence(row);
  }

  async getStatus(automaticGeneration?: PredictionsStatus['automaticGeneration']): Promise<PredictionsStatus> {
    const now = this.now();
    const referenceDay = startOfUtcDay(now);
    const sessions: PredictionStatusSession[] = [];

    for (const session of SESSION_WINDOW_ORDER) {
      const window = resolveSessionWindow(
        session,
        referenceDay,
        this.config.sessionWindows[session],
      );
      const latest = await this.predictions.findLatestBySession(session);
      sessions.push({
        session,
        windowStart: window.windowStart,
        windowEnd: window.windowEnd,
        dataCutoffAt: window.dataCutoffAt,
        cutoffReached: Date.parse(window.dataCutoffAt) <= now.getTime(),
        latestPrediction: latest ? toPublicMarketPrediction(latest) : null,
      });
    }

    return {
      generatedAt: now.toISOString(),
      engineVersion: this.config.version,
      automaticGeneration: automaticGeneration ?? {
        available: false,
        reason: 'Worker de prédictions désactivé ou configuration invalide.',
      },
      sessions,
    };
  }
}
