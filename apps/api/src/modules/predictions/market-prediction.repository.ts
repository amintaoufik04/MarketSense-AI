import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../database/migration.service';
import {
  PREDICTION_DIRECTIONS,
  PREDICTION_SESSIONS,
  type FundamentalPrediction,
  type PredictionContributionFactor,
  type PredictionDirection,
  type PredictionMetrics,
  type PredictionProbabilities,
  type PredictionSession,
} from './types/prediction.types';
import {
  MARKET_PREDICTION_STATUSES,
  type MarketPredictionListOptions,
  type MarketPredictionPage,
  type MarketPredictionRecord,
  type MarketPredictionStatus,
  type SaveMarketPredictionInput,
} from './types/market-prediction.types';

export type Queryable = Pick<Pool, 'query'>;

const PREDICTION_COLUMNS = `
  id,
  session,
  direction,
  status,
  reference_date AS "referenceDate",
  data_cutoff_at AS "dataCutoffAt",
  window_start AS "windowStart",
  window_end AS "windowEnd",
  evidence_count AS "evidenceCount",
  bullish_weight AS "bullishWeight",
  bearish_weight AS "bearishWeight",
  neutral_weight AS "neutralWeight",
  total_weight AS "totalWeight",
  net_score AS "netScore",
  normalized_score AS "normalizedScore",
  agreement,
  freshness,
  diversity,
  confidence,
  probabilities,
  factors,
  explanation,
  insufficient_reasons AS "insufficientReasons",
  engine_version AS "engineVersion",
  config,
  idempotency_key AS "idempotencyKey",
  generated_at AS "generatedAt",
  created_at AS "createdAt",
  updated_at AS "updatedAt"
`;

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return new Date(String(value)).toISOString();
}

function finiteNumber(value: unknown, field: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new TypeError(`${field} doit être un nombre fini.`);
  }
  return parsed;
}

function nonNegativeNumber(value: unknown, field: string): number {
  const parsed = finiteNumber(value, field);
  if (parsed < 0) {
    throw new RangeError(`${field} doit être positif ou nul.`);
  }
  return parsed;
}

function numberWithin(value: unknown, min: number, max: number, field: string): number {
  const parsed = finiteNumber(value, field);
  if (parsed < min || parsed > max) {
    throw new RangeError(`${field} doit être compris entre ${min} et ${max}.`);
  }
  return parsed;
}

function integerWithin(value: unknown, min: number, max: number, field: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) {
    throw new TypeError(`${field} doit être un entier.`);
  }
  if (parsed < min || parsed > max) {
    throw new RangeError(`${field} doit être compris entre ${min} et ${max}.`);
  }
  return parsed;
}

function requiredText(value: unknown, field: string): string {
  const text = String(value ?? '').trim();
  if (!text) throw new TypeError(`${field} est obligatoire.`);
  return text;
}

function assertMaxLength(value: string, max: number, field: string): string {
  if (value.length > max) {
    throw new RangeError(`${field} ne doit pas dépasser ${max} caractères.`);
  }
  return value;
}

function assertEnum<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (!allowed.includes(value as T)) {
    throw new RangeError(`${field} invalide: ${String(value)}.`);
  }
  return value as T;
}

function toIso(value: unknown, field: string): string {
  const millis = value instanceof Date ? value.getTime() : Date.parse(String(value ?? ''));
  if (!Number.isFinite(millis)) {
    throw new TypeError(`${field} doit être une date valide.`);
  }
  return new Date(millis).toISOString();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeProbabilities(
  value: PredictionProbabilities | null | undefined,
): PredictionProbabilities | null {
  if (value == null) return null;
  if (!isPlainObject(value)) {
    throw new TypeError('probabilities doit être un objet ou null.');
  }
  const bullish = integerWithin(value.bullish, 0, 100, 'probabilities.bullish');
  const bearish = integerWithin(value.bearish, 0, 100, 'probabilities.bearish');
  const neutral = integerWithin(value.neutral, 0, 100, 'probabilities.neutral');
  if (bullish + bearish + neutral !== 100) {
    throw new RangeError('probabilities doit totaliser 100.');
  }
  return { bullish, bearish, neutral };
}

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function mapPrediction(row: Record<string, unknown>): MarketPredictionRecord {
  const metrics: PredictionMetrics = {
    bullishWeight: Number(row.bullishWeight ?? 0),
    bearishWeight: Number(row.bearishWeight ?? 0),
    neutralWeight: Number(row.neutralWeight ?? 0),
    totalWeight: Number(row.totalWeight ?? 0),
    netScore: Number(row.netScore ?? 0),
    normalizedScore: Number(row.normalizedScore ?? 0),
    agreement: Number(row.agreement ?? 0),
    freshness: Number(row.freshness ?? 0),
    diversity: Number(row.diversity ?? 0),
  };

  return {
    id: String(row.id),
    session: row.session as PredictionSession,
    direction: (row.direction as PredictionDirection | null) ?? null,
    status: row.status as MarketPredictionStatus,
    referenceDate: iso(row.referenceDate),
    dataCutoffAt: iso(row.dataCutoffAt),
    windowStart: iso(row.windowStart),
    windowEnd: iso(row.windowEnd),
    evidenceCount: Number(row.evidenceCount ?? 0),
    metrics,
    confidence: Number(row.confidence ?? 0),
    probabilities: isPlainObject(row.probabilities)
      ? (row.probabilities as PredictionProbabilities)
      : null,
    factors: Array.isArray(row.factors)
      ? (row.factors as PredictionContributionFactor[])
      : [],
    explanation: String(row.explanation ?? ''),
    insufficientReasons: Array.isArray(row.insufficientReasons)
      ? (row.insufficientReasons as string[])
      : [],
    engineVersion: String(row.engineVersion),
    config: isPlainObject(row.config) ? row.config : {},
    idempotencyKey: String(row.idempotencyKey),
    generatedAt: iso(row.generatedAt),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

/**
 * Deterministic default idempotency key: one prediction per engine version,
 * session and reference instant. Callers may override it explicitly.
 */
export function buildPredictionIdempotencyKey(input: {
  engineVersion: string;
  session: PredictionSession;
  referenceDate: string | Date;
}): string {
  return `${input.engineVersion}:${input.session}:${toIso(input.referenceDate, 'referenceDate')}`;
}

@Injectable()
export class MarketPredictionRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  private db(executor?: Queryable): Queryable {
    return executor ?? this.pool;
  }

  async save(
    input: SaveMarketPredictionInput,
    executor?: Queryable,
  ): Promise<MarketPredictionRecord> {
    if (!input || !input.prediction) {
      throw new TypeError('prediction est obligatoire.');
    }
    const prediction: FundamentalPrediction = input.prediction;

    const session = assertEnum(prediction.session, PREDICTION_SESSIONS, 'session');
    const status = assertEnum(prediction.status, MARKET_PREDICTION_STATUSES, 'status');
    const direction =
      prediction.direction == null
        ? null
        : assertEnum(prediction.direction, PREDICTION_DIRECTIONS, 'direction');

    if (status === 'GENERATED' && direction === null) {
      throw new RangeError('Une prédiction GENERATED doit avoir une direction.');
    }
    if (status === 'INSUFFICIENT_DATA' && direction !== null) {
      throw new RangeError('Une prédiction INSUFFICIENT_DATA ne doit pas avoir de direction.');
    }

    const referenceDate = toIso(prediction.referenceDate, 'referenceDate');
    const dataCutoffAt = toIso(prediction.dataCutoffAt, 'dataCutoffAt');
    const windowStart = toIso(prediction.windowStart, 'windowStart');
    const windowEnd = toIso(prediction.windowEnd, 'windowEnd');
    if (windowEnd < windowStart) {
      throw new RangeError('windowEnd doit être postérieur ou égal à windowStart.');
    }

    if (!prediction.metrics) {
      throw new TypeError('metrics est obligatoire.');
    }
    const metrics = prediction.metrics;
    const bullishWeight = nonNegativeNumber(metrics.bullishWeight, 'metrics.bullishWeight');
    const bearishWeight = nonNegativeNumber(metrics.bearishWeight, 'metrics.bearishWeight');
    const neutralWeight = nonNegativeNumber(metrics.neutralWeight, 'metrics.neutralWeight');
    const totalWeight = nonNegativeNumber(metrics.totalWeight, 'metrics.totalWeight');
    const netScore = finiteNumber(metrics.netScore, 'metrics.netScore');
    const normalizedScore = numberWithin(metrics.normalizedScore, -1, 1, 'metrics.normalizedScore');
    const agreement = numberWithin(metrics.agreement, 0, 1, 'metrics.agreement');
    const freshness = numberWithin(metrics.freshness, 0, 1, 'metrics.freshness');
    const diversity = numberWithin(metrics.diversity, 0, 1, 'metrics.diversity');

    const evidenceCount = integerWithin(
      prediction.evidenceCount,
      0,
      Number.MAX_SAFE_INTEGER,
      'evidenceCount',
    );
    const confidence = integerWithin(prediction.confidence, 0, 100, 'confidence');
    const probabilities = normalizeProbabilities(prediction.probabilities);

    if (status === 'GENERATED' && probabilities === null) {
      throw new RangeError('Une prédiction GENERATED doit avoir des probabilités.');
    }
    if (status === 'INSUFFICIENT_DATA' && probabilities !== null) {
      throw new RangeError('Une prédiction INSUFFICIENT_DATA ne doit pas avoir de probabilités.');
    }

    const engineVersion = assertMaxLength(
      requiredText(prediction.engineVersion, 'engineVersion'),
      64,
      'engineVersion',
    );
    const explanation = requiredText(prediction.explanation, 'explanation');

    const idempotencyKey = assertMaxLength(
      input.idempotencyKey
        ? requiredText(input.idempotencyKey, 'idempotencyKey')
        : buildPredictionIdempotencyKey({ engineVersion, session, referenceDate }),
      160,
      'idempotencyKey',
    );

    const config = isPlainObject(input.config) ? input.config : {};
    const factors = Array.isArray(prediction.factors) ? prediction.factors : [];
    const insufficientReasons = Array.isArray(prediction.insufficientReasons)
      ? prediction.insufficientReasons
      : [];
    const generatedAt = input.generatedAt ? toIso(input.generatedAt, 'generatedAt') : null;

    const result = await this.db(executor).query(
      `INSERT INTO market_predictions (
         session, direction, status, reference_date, data_cutoff_at, window_start, window_end,
         evidence_count, bullish_weight, bearish_weight, neutral_weight, total_weight, net_score,
         normalized_score, agreement, freshness, diversity, confidence, probabilities, factors,
         explanation, insufficient_reasons, engine_version, config, idempotency_key, generated_at,
         created_at, updated_at
       ) VALUES (
         $1, $2, $3, $4::timestamptz, $5::timestamptz, $6::timestamptz, $7::timestamptz,
         $8::int, $9::double precision, $10::double precision, $11::double precision,
         $12::double precision, $13::double precision, $14::double precision,
         $15::double precision, $16::double precision, $17::double precision, $18::smallint,
         $19::jsonb, $20::jsonb, $21, $22::jsonb, $23, $24::jsonb, $25,
         COALESCE($26::timestamptz, clock_timestamp()), clock_timestamp(), clock_timestamp()
       )
       ON CONFLICT ON CONSTRAINT uq_market_predictions_idempotency_key DO NOTHING
       RETURNING ${PREDICTION_COLUMNS}`,
      [
        session,
        direction,
        status,
        referenceDate,
        dataCutoffAt,
        windowStart,
        windowEnd,
        evidenceCount,
        bullishWeight,
        bearishWeight,
        neutralWeight,
        totalWeight,
        netScore,
        normalizedScore,
        agreement,
        freshness,
        diversity,
        confidence,
        probabilities === null ? null : JSON.stringify(probabilities),
        JSON.stringify(factors),
        explanation,
        JSON.stringify(insufficientReasons),
        engineVersion,
        JSON.stringify(config),
        idempotencyKey,
        generatedAt,
      ],
    );

    const insertedRow = result.rows[0] as Record<string, unknown> | undefined;
    if (insertedRow) {
      return mapPrediction(insertedRow);
    }

    const existing = await this.findByIdempotencyKey(idempotencyKey, executor);
    if (!existing) {
      throw new Error('Conflit d’idempotence: aucune prédiction existante retrouvée.');
    }
    return existing;
  }

  async findById(id: string, executor?: Queryable): Promise<MarketPredictionRecord | null> {
    const result = await this.db(executor).query(
      `SELECT ${PREDICTION_COLUMNS} FROM market_predictions WHERE id = $1`,
      [requiredText(id, 'id')],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapPrediction(row) : null;
  }

  async findByIdempotencyKey(
    idempotencyKey: string,
    executor?: Queryable,
  ): Promise<MarketPredictionRecord | null> {
    const result = await this.db(executor).query(
      `SELECT ${PREDICTION_COLUMNS} FROM market_predictions WHERE idempotency_key = $1`,
      [requiredText(idempotencyKey, 'idempotencyKey')],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapPrediction(row) : null;
  }

  async findLatestBySession(
    session: PredictionSession,
    executor?: Queryable,
  ): Promise<MarketPredictionRecord | null> {
    const normalizedSession = assertEnum(session, PREDICTION_SESSIONS, 'session');
    const result = await this.db(executor).query(
      `SELECT ${PREDICTION_COLUMNS}
       FROM market_predictions
       WHERE session = $1
       ORDER BY reference_date DESC, generated_at DESC, id DESC
       LIMIT 1`,
      [normalizedSession],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapPrediction(row) : null;
  }

  async list(
    options: MarketPredictionListOptions = {},
    executor?: Queryable,
  ): Promise<MarketPredictionPage> {
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    if (options.session) {
      where.push(`session = ${add(assertEnum(options.session, PREDICTION_SESSIONS, 'session'))}`);
    }
    if (options.status) {
      where.push(
        `status = ${add(assertEnum(options.status, MARKET_PREDICTION_STATUSES, 'status'))}`,
      );
    }
    if (options.direction) {
      where.push(
        `direction = ${add(assertEnum(options.direction, PREDICTION_DIRECTIONS, 'direction'))}`,
      );
    }
    if (options.from) {
      where.push(`reference_date >= ${add(toIso(options.from, 'from'))}::timestamptz`);
    }
    if (options.to) {
      where.push(`reference_date <= ${add(toIso(options.to, 'to'))}::timestamptz`);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const page = clampInt(options.page, 1, 1, 100_000);
    const limit = clampInt(options.limit, 20, 1, 100);
    const offset = (page - 1) * limit;

    const db = this.db(executor);
    const countResult = await db.query(
      `SELECT COUNT(*)::int AS total FROM market_predictions ${whereSql}`,
      params.slice(),
    );
    const total = Number(
      (countResult.rows[0] as Record<string, unknown> | undefined)?.total ?? 0,
    );

    const listResult = await db.query(
      `SELECT ${PREDICTION_COLUMNS}
       FROM market_predictions
       ${whereSql}
       ORDER BY reference_date DESC, generated_at DESC, id DESC
       LIMIT ${add(limit)} OFFSET ${add(offset)}`,
      params,
    );

    return {
      rows: (listResult.rows as Record<string, unknown>[]).map(mapPrediction),
      total,
      page,
      limit,
    };
  }
}
