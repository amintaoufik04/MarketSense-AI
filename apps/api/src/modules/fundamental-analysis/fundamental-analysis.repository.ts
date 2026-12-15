import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Pool, type PoolClient } from 'pg';
import { PG_POOL } from '../../database/migration.service';
import { RETRYABLE_ANALYSIS_ERROR_CODES, computeRetryAt } from './analysis-retry.policy';
import type {
  CreateFundamentalAnalysisInput,
  FindArticlesToAnalyzeInput,
  FindSuccessfulPredictionAnalysesInput,
  FundamentalAnalysisCandidate,
  FundamentalAnalysisFailureInput,
  FundamentalAnalysisRecord,
  FundamentalAnalysisStatus,
  FundamentalAnalysisSuccessInput,
  ListFundamentalAnalysesOptions,
  ManualAnalysisReservation,
  RecoverStaleRunningInput,
  ReserveArticleForAnalysisInput,
  ReservedFundamentalAnalysis,
  ReserveArticlesForAnalysisInput,
  SuccessfulPredictionAnalysis,
  UpdateFundamentalAnalysisStatusInput,
} from './types/fundamental-analysis.types';
import type {
  FundamentalAnalysisPipelineData,
  FundamentalAnalysisQueryFilters,
  FundamentalAnalysisStatsData,
  FundamentalAnalysisStatusCounts,
  LatestFundamentalAnalysesFilters,
  LatestFundamentalAnalysisRecord,
} from './types/fundamental-analysis-api.types';
import type { NewsCategory } from '../news/types/news.types';

export type Queryable = Pick<Pool, 'query'>;

const ANALYSIS_COLUMNS = `
  id,
  news_article_id AS "newsArticleId",
  status,
  sentiment,
  gold_impact AS "goldImpact",
  impact_level AS "impactLevel",
  confidence,
  confidence_explanation AS "confidenceExplanation",
  economic_explanation AS "economicExplanation",
  uncertainty,
  key_factors AS "keyFactors",
  model,
  provider,
  prompt_version AS "promptVersion",
  latency_ms AS "latencyMs",
  usage,
  attempt_count AS "attemptCount",
  error_code AS "errorCode",
  error_message AS "errorMessage",
  analyzed_at AS "analyzedAt",
  next_attempt_at AS "nextAttemptAt",
  lease_token AS "leaseToken",
  created_at AS "createdAt",
  updated_at AS "updatedAt"
`;

const CANDIDATE_COLUMNS = `
  n.id,
  n.provider,
  n.external_id AS "externalId",
  n.title,
  n.description,
  n.summary,
  n.source_name AS "sourceName",
  n.source_url AS "sourceUrl",
  n.language,
  n.published_at AS "publishedAt",
  n.category
`;

const LATEST_ANALYSIS_COLUMNS = `
  fa.id,
  fa.news_article_id AS "newsArticleId",
  fa.status,
  fa.sentiment,
  fa.gold_impact AS "goldImpact",
  fa.impact_level AS "impactLevel",
  fa.confidence,
  fa.confidence_explanation AS "confidenceExplanation",
  fa.economic_explanation AS "economicExplanation",
  fa.uncertainty,
  fa.key_factors AS "keyFactors",
  fa.model,
  fa.provider,
  fa.prompt_version AS "promptVersion",
  fa.latency_ms AS "latencyMs",
  fa.analyzed_at AS "analyzedAt",
  fa.created_at AS "createdAt",
  fa.updated_at AS "updatedAt",
  LEFT(COALESCE(fa.economic_explanation, fa.confidence_explanation), 500) AS summary,
  n.id AS "articleId",
  n.title AS "articleTitle",
  n.source_name AS "articleSourceName",
  n.source_url AS "articleSourceUrl",
  n.published_at AS "articlePublishedAt",
  n.category AS "articleCategory"
`;

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return new Date(String(value)).toISOString();
}

function isoOrNull(value: unknown): string | null {
  return value == null ? null : iso(value);
}

function mapAnalysis(row: Record<string, unknown>): FundamentalAnalysisRecord {
  return {
    id: String(row.id),
    newsArticleId: String(row.newsArticleId),
    status: row.status as FundamentalAnalysisRecord['status'],
    sentiment: (row.sentiment as FundamentalAnalysisRecord['sentiment']) ?? null,
    goldImpact: (row.goldImpact as FundamentalAnalysisRecord['goldImpact']) ?? null,
    impactLevel: (row.impactLevel as FundamentalAnalysisRecord['impactLevel']) ?? null,
    confidence: row.confidence == null ? null : Number(row.confidence),
    confidenceExplanation: (row.confidenceExplanation as string | null) ?? null,
    economicExplanation: (row.economicExplanation as string | null) ?? null,
    uncertainty: (row.uncertainty as string | null) ?? null,
    keyFactors: Array.isArray(row.keyFactors) ? row.keyFactors : [],
    model: String(row.model),
    provider: String(row.provider),
    promptVersion: String(row.promptVersion),
    latencyMs: row.latencyMs == null ? null : Number(row.latencyMs),
    usage:
      row.usage && typeof row.usage === 'object' && !Array.isArray(row.usage)
        ? (row.usage as Record<string, unknown>)
        : {},
    attemptCount: Number(row.attemptCount ?? 0),
    errorCode: (row.errorCode as string | null) ?? null,
    errorMessage: (row.errorMessage as string | null) ?? null,
    analyzedAt: isoOrNull(row.analyzedAt),
    nextAttemptAt: isoOrNull(row.nextAttemptAt),
    leaseToken: (row.leaseToken as string | null) ?? null,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

function mapCandidate(row: Record<string, unknown>): FundamentalAnalysisCandidate {
  return {
    id: String(row.id),
    provider: String(row.provider),
    externalId: String(row.externalId),
    title: String(row.title),
    description: (row.description as string | null) ?? null,
    summary: (row.summary as string | null) ?? null,
    sourceName: (row.sourceName as string | null) ?? null,
    sourceUrl: (row.sourceUrl as string | null) ?? null,
    language: (row.language as string | null) ?? null,
    publishedAt: iso(row.publishedAt),
    category: row.category as NewsCategory,
  };
}

function numberOrZero(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function mapStatusCounts(row: Record<string, unknown>): FundamentalAnalysisStatusCounts {
  const byStatus: Record<FundamentalAnalysisStatus, number> = {
    PENDING: numberOrZero(row.pending),
    RUNNING: numberOrZero(row.running),
    SUCCESS: numberOrZero(row.success),
    FAILED: numberOrZero(row.failed),
    SKIPPED: numberOrZero(row.skipped),
  };
  return {
    total: numberOrZero(row.total),
    pending: byStatus.PENDING,
    running: byStatus.RUNNING,
    success: byStatus.SUCCESS,
    failed: byStatus.FAILED,
    skipped: byStatus.SKIPPED,
    byStatus,
  };
}

function mapLatestAnalysis(row: Record<string, unknown>): LatestFundamentalAnalysisRecord {
  return {
    id: String(row.id),
    newsArticleId: String(row.newsArticleId),
    status: row.status as FundamentalAnalysisRecord['status'],
    sentiment: (row.sentiment as FundamentalAnalysisRecord['sentiment']) ?? null,
    goldImpact: (row.goldImpact as FundamentalAnalysisRecord['goldImpact']) ?? null,
    impactLevel: (row.impactLevel as FundamentalAnalysisRecord['impactLevel']) ?? null,
    confidence: row.confidence == null ? null : Number(row.confidence),
    confidenceExplanation: (row.confidenceExplanation as string | null) ?? null,
    economicExplanation: (row.economicExplanation as string | null) ?? null,
    uncertainty: (row.uncertainty as string | null) ?? null,
    keyFactors: Array.isArray(row.keyFactors) ? row.keyFactors : [],
    model: String(row.model),
    provider: String(row.provider),
    promptVersion: String(row.promptVersion),
    latencyMs: row.latencyMs == null ? null : Number(row.latencyMs),
    analyzedAt: isoOrNull(row.analyzedAt),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    summary: (row.summary as string | null) ?? null,
    article: {
      id: String(row.articleId),
      title: String(row.articleTitle),
      sourceName: (row.articleSourceName as string | null) ?? null,
      sourceUrl: (row.articleSourceUrl as string | null) ?? null,
      publishedAt: iso(row.articlePublishedAt),
      category: String(row.articleCategory),
    },
  };
}

function mapSuccessfulPredictionAnalysis(
  row: Record<string, unknown>,
): SuccessfulPredictionAnalysis {
  return {
    analysisId: String(row.analysisId),
    newsArticleId: String(row.newsArticleId),
    analyzedAt: iso(row.analyzedAt),
    publishedAt: iso(row.publishedAt),
    category: row.category as SuccessfulPredictionAnalysis['category'],
    sentiment: row.sentiment as SuccessfulPredictionAnalysis['sentiment'],
    goldImpact: row.goldImpact as SuccessfulPredictionAnalysis['goldImpact'],
    impactLevel: row.impactLevel as SuccessfulPredictionAnalysis['impactLevel'],
    confidence: Number(row.confidence),
    confidenceExplanation: (row.confidenceExplanation as string | null) ?? null,
    economicExplanation: (row.economicExplanation as string | null) ?? null,
    uncertainty: (row.uncertainty as string | null) ?? null,
    keyFactors: Array.isArray(row.keyFactors) ? row.keyFactors : [],
    sourceName: (row.sourceName as string | null) ?? null,
    canonicalUrl: (row.canonicalUrl as string | null) ?? null,
    title: String(row.title),
  };
}

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function assertConfidence(value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > 100) {
    throw new RangeError('La confiance doit être un entier entre 0 et 100.');
  }
}

function requiredText(value: string, field: string): string {
  const text = String(value ?? '').trim();
  if (!text) throw new TypeError(`${field} est obligatoire.`);
  return text;
}

@Injectable()
export class FundamentalAnalysisRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  private db(executor?: Queryable): Queryable {
    return executor ?? this.pool;
  }

  private async withTransaction<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await run(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  private buildAnalysisWhere(filters: FundamentalAnalysisQueryFilters = {}): {
    where: string[];
    params: unknown[];
    add: (value: unknown) => string;
  } {
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    if (filters.from) where.push(`fa.created_at >= ${add(filters.from)}::timestamptz`);
    if (filters.to) where.push(`fa.created_at <= ${add(filters.to)}::timestamptz`);
    if (filters.model) where.push(`fa.model = ${add(filters.model)}`);
    if (filters.promptVersion) where.push(`fa.prompt_version = ${add(filters.promptVersion)}`);

    return { where, params, add };
  }

  async createPendingForArticle(
    input: { newsArticleId: string; model: string; promptVersion: string; provider?: string | null },
    executor?: Queryable,
  ): Promise<FundamentalAnalysisRecord | null> {
    const newsArticleId = requiredText(input.newsArticleId, 'newsArticleId');
    const model = requiredText(input.model, 'model');
    const promptVersion = requiredText(input.promptVersion, 'promptVersion');
    const provider = input.provider ? requiredText(input.provider, 'provider') : 'gemini';
    const result = await this.db(executor).query(
      `INSERT INTO fundamental_analyses (
         news_article_id, status, model, provider, prompt_version, next_attempt_at,
         created_at, updated_at
       ) VALUES (
         $1, 'PENDING', $2, $3, $4, NULL, clock_timestamp(), clock_timestamp()
       )
       ON CONFLICT (news_article_id, prompt_version, model) DO NOTHING
       RETURNING ${ANALYSIS_COLUMNS}`,
      [newsArticleId, model, provider, promptVersion],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapAnalysis(row) : null;
  }

  async create(
    input: CreateFundamentalAnalysisInput,
    executor?: Queryable,
  ): Promise<FundamentalAnalysisRecord> {
    const newsArticleId = requiredText(input.newsArticleId, 'newsArticleId');
    const model = requiredText(input.model, 'model');
    const promptVersion = requiredText(input.promptVersion, 'promptVersion');
    const provider = input.provider ? requiredText(input.provider, 'provider') : 'gemini';

    const result = await this.db(executor).query(
      `INSERT INTO fundamental_analyses (
         news_article_id, status, model, provider, prompt_version, next_attempt_at,
         created_at, updated_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6::timestamptz, clock_timestamp(), clock_timestamp()
       )
       RETURNING ${ANALYSIS_COLUMNS}`,
      [
        newsArticleId,
        input.status ?? 'PENDING',
        model,
        provider,
        promptVersion,
        input.nextAttemptAt ?? null,
      ],
    );
    return mapAnalysis(result.rows[0] as Record<string, unknown>);
  }

  async findById(id: string, executor?: Queryable): Promise<FundamentalAnalysisRecord | null> {
    const result = await this.db(executor).query(
      `SELECT ${ANALYSIS_COLUMNS} FROM fundamental_analyses WHERE id = $1`,
      [id],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapAnalysis(row) : null;
  }

  async findByArticleModelPrompt(
    newsArticleId: string,
    model: string,
    promptVersion: string,
    executor?: Queryable,
  ): Promise<FundamentalAnalysisRecord | null> {
    const result = await this.db(executor).query(
      `SELECT ${ANALYSIS_COLUMNS}
       FROM fundamental_analyses
       WHERE news_article_id = $1 AND model = $2 AND prompt_version = $3
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [newsArticleId, model, promptVersion],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapAnalysis(row) : null;
  }

  async findSuccessByArticleModelPrompt(
    newsArticleId: string,
    model: string,
    promptVersion: string,
    executor?: Queryable,
  ): Promise<FundamentalAnalysisRecord | null> {
    const result = await this.db(executor).query(
      `SELECT ${ANALYSIS_COLUMNS}
       FROM fundamental_analyses
       WHERE news_article_id = $1
         AND model = $2
         AND prompt_version = $3
         AND status = 'SUCCESS'
       ORDER BY analyzed_at DESC NULLS LAST, created_at DESC, id DESC
       LIMIT 1`,
      [newsArticleId, model, promptVersion],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapAnalysis(row) : null;
  }

  async findLatestByArticleId(
    newsArticleId: string,
    executor?: Queryable,
  ): Promise<FundamentalAnalysisRecord | null> {
    const result = await this.db(executor).query(
      `SELECT ${ANALYSIS_COLUMNS}
       FROM fundamental_analyses
       WHERE news_article_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [newsArticleId],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapAnalysis(row) : null;
  }

  async listByArticleId(
    newsArticleId: string,
    options: ListFundamentalAnalysesOptions = {},
    executor?: Queryable,
  ): Promise<FundamentalAnalysisRecord[]> {
    const limit = clampInt(options.limit, 50, 1, 200);
    const offset = clampInt(options.offset, 0, 0, 1_000_000);
    const result = await this.db(executor).query(
      `SELECT ${ANALYSIS_COLUMNS}
       FROM fundamental_analyses
       WHERE news_article_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT $2 OFFSET $3`,
      [newsArticleId, limit, offset],
    );
    return (result.rows as Record<string, unknown>[]).map(mapAnalysis);
  }

  async updateStatus(
    id: string,
    input: UpdateFundamentalAnalysisStatusInput,
    executor?: Queryable,
  ): Promise<FundamentalAnalysisRecord | null> {
    const result = await this.db(executor).query(
       `UPDATE fundamental_analyses SET
          status = $2::varchar,
          lease_token = CASE WHEN $2::varchar = 'RUNNING' THEN lease_token ELSE NULL END,
          attempt_count = COALESCE($3::smallint, attempt_count),
          next_attempt_at = $4::timestamptz,
          error_code = $5,
          error_message = $6,
          updated_at = clock_timestamp()
        WHERE id = $1
        RETURNING ${ANALYSIS_COLUMNS}`,
      [
        id,
        input.status,
        input.attemptCount ?? null,
        input.nextAttemptAt ?? null,
        input.errorCode ?? null,
        input.errorMessage ?? null,
      ],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapAnalysis(row) : null;
  }

  async markSuccess(
    id: string,
    leaseToken: string,
    input: FundamentalAnalysisSuccessInput,
    executor?: Queryable,
  ): Promise<FundamentalAnalysisRecord | null> {
    assertConfidence(input.confidence);
    const token = requiredText(leaseToken, 'leaseToken');

    const result = await this.db(executor).query(
      `UPDATE fundamental_analyses SET
         status = 'SUCCESS',
         sentiment = $3,
         gold_impact = $4,
         impact_level = $5,
         confidence = $6::smallint,
         confidence_explanation = $7,
         economic_explanation = $8,
         uncertainty = $9,
         key_factors = $10::jsonb,
         latency_ms = $11,
         usage = COALESCE($12::jsonb, usage),
         analyzed_at = COALESCE($13::timestamptz, clock_timestamp()),
         error_code = NULL,
         error_message = NULL,
         next_attempt_at = NULL,
         lease_token = NULL,
         attempt_count = attempt_count + 1,
         updated_at = clock_timestamp()
       WHERE id = $1 AND lease_token = $2 AND status = 'RUNNING'
       RETURNING ${ANALYSIS_COLUMNS}`,
      [
        id,
        token,
        input.sentiment,
        input.goldImpact,
        input.impactLevel,
        input.confidence,
        input.confidenceExplanation ?? null,
        input.economicExplanation ?? null,
        input.uncertainty ?? null,
        JSON.stringify(input.keyFactors ?? []),
        input.latencyMs ?? null,
        input.usage ? JSON.stringify(input.usage) : null,
        input.analyzedAt ?? null,
      ],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapAnalysis(row) : null;
  }

  async markFailed(
    id: string,
    leaseToken: string,
    input: FundamentalAnalysisFailureInput,
    executor?: Queryable,
  ): Promise<FundamentalAnalysisRecord | null> {
    const token = requiredText(leaseToken, 'leaseToken');
    const errorCode = requiredText(input.errorCode, 'errorCode');
    if (errorCode.length > 48) {
      throw new RangeError('errorCode ne doit pas dépasser 48 caractères.');
    }

    const result = await this.db(executor).query(
      `UPDATE fundamental_analyses SET
         status = 'FAILED',
         error_code = $3,
         error_message = $4,
         latency_ms = COALESCE($5, latency_ms),
         attempt_count = attempt_count + 1,
         next_attempt_at = $6::timestamptz,
         lease_token = NULL,
         updated_at = clock_timestamp()
       WHERE id = $1 AND lease_token = $2 AND status = 'RUNNING'
       RETURNING ${ANALYSIS_COLUMNS}`,
      [
        id,
        token,
        errorCode,
        input.errorMessage ?? null,
        input.latencyMs ?? null,
        input.nextAttemptAt ?? null,
      ],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapAnalysis(row) : null;
  }

  async renewLease(
    id: string,
    leaseToken: string,
    leaseMs: number,
    executor?: Queryable,
  ): Promise<FundamentalAnalysisRecord | null> {
    const token = requiredText(leaseToken, 'leaseToken');
    const durationMs = clampInt(leaseMs, 300_000, 1_000, 3_600_000);

    const result = await this.db(executor).query(
      `UPDATE fundamental_analyses SET
         next_attempt_at = clock_timestamp() + ($3::int * INTERVAL '1 millisecond'),
         updated_at = clock_timestamp()
       WHERE id = $1 AND lease_token = $2 AND status = 'RUNNING'
       RETURNING ${ANALYSIS_COLUMNS}`,
      [id, token, durationMs],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapAnalysis(row) : null;
  }

  private async reserveAnalysisOnClient(
    client: Queryable,
    input: { articleId: string; model: string; promptVersion: string; leaseMs: number },
  ): Promise<FundamentalAnalysisRecord | null> {
    const leaseToken = randomUUID();
    const result = await client.query(
      `INSERT INTO fundamental_analyses (
         news_article_id, status, model, provider, prompt_version, next_attempt_at,
         lease_token, created_at, updated_at
       ) VALUES (
         $1, 'RUNNING', $3, 'gemini', $4,
         NOW() + ($5::int * INTERVAL '1 millisecond'),
         $2, clock_timestamp(), clock_timestamp()
       )
       ON CONFLICT (news_article_id, prompt_version, model) DO UPDATE SET
         status = 'RUNNING',
         next_attempt_at = NOW() + ($5::int * INTERVAL '1 millisecond'),
         lease_token = EXCLUDED.lease_token,
         error_code = NULL,
         error_message = NULL,
         updated_at = clock_timestamp()
       WHERE fundamental_analyses.status <> 'SUCCESS'
         AND (
           fundamental_analyses.status <> 'RUNNING'
           OR fundamental_analyses.next_attempt_at IS NULL
           OR fundamental_analyses.next_attempt_at <= NOW()
         )
       RETURNING ${ANALYSIS_COLUMNS}`,
      [input.articleId, leaseToken, input.model, input.promptVersion, input.leaseMs],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapAnalysis(row) : null;
  }

  async reserveArticlesForAnalysis(
    input: ReserveArticlesForAnalysisInput,
  ): Promise<ReservedFundamentalAnalysis[]> {
    const model = requiredText(input.model, 'model');
    const promptVersion = requiredText(input.promptVersion, 'promptVersion');
    const limit = clampInt(input.limit, 10, 1, 500);
    const maxAttempts = clampInt(input.maxAttempts, 3, 1, 10);
    const leaseMs = clampInt(input.leaseMs, 300_000, 1_000, 3_600_000);
    const createdAfter = input.createdAfter ?? null;

    return this.withTransaction(async (client) => {
      const candidates = await client.query(
        `SELECT ${CANDIDATE_COLUMNS}
         FROM news_articles n
         LEFT JOIN fundamental_analyses fa
           ON fa.news_article_id = n.id
          AND fa.model = $1
          AND fa.prompt_version = $2
         WHERE (
             (
               fa.id IS NULL
               AND ($3::timestamptz IS NULL OR n.created_at >= $3::timestamptz)
             )
             OR (
               fa.id IS NOT NULL
               AND (
                 (
                   fa.status = 'PENDING'
                   AND fa.attempt_count < $4::int
                   AND (fa.next_attempt_at IS NULL OR fa.next_attempt_at <= NOW())
                 )
                 OR (
                   fa.status = 'FAILED'
                   AND fa.attempt_count < $4::int
                   AND fa.next_attempt_at IS NOT NULL
                   AND fa.next_attempt_at <= NOW()
                   AND fa.error_code = ANY($5::text[])
                 )
                 OR (
                   fa.status = 'RUNNING'
                   AND fa.attempt_count < $4::int
                   AND fa.next_attempt_at IS NOT NULL
                   AND fa.next_attempt_at <= NOW()
                 )
               )
             )
           )
         ORDER BY n.published_at DESC, n.id DESC
         LIMIT $6::int
         FOR UPDATE OF n SKIP LOCKED`,
        [
          model,
          promptVersion,
          createdAfter,
          maxAttempts,
          [...input.retryableErrorCodes],
          limit,
        ],
      );

      const reserved: ReservedFundamentalAnalysis[] = [];
      for (const row of candidates.rows as Record<string, unknown>[]) {
        const article = mapCandidate(row);
        const analysis = await this.reserveAnalysisOnClient(client, {
          articleId: article.id,
          model,
          promptVersion,
          leaseMs,
        });
        if (analysis) reserved.push({ analysis, article });
      }
      return reserved;
    });
  }

  async reserveArticleForAnalysis(
    input: ReserveArticleForAnalysisInput,
  ): Promise<ManualAnalysisReservation | null> {
    const articleId = requiredText(input.articleId, 'articleId');
    const model = requiredText(input.model, 'model');
    const promptVersion = requiredText(input.promptVersion, 'promptVersion');
    const leaseMs = clampInt(input.leaseMs, 300_000, 1_000, 3_600_000);

    return this.withTransaction(async (client) => {
      const articleResult = await client.query(
        `SELECT ${CANDIDATE_COLUMNS}
         FROM news_articles n
         WHERE n.id = $1
         FOR UPDATE`,
        [articleId],
      );
      const articleRow = articleResult.rows[0] as Record<string, unknown> | undefined;
      if (!articleRow) return null;
      const article = mapCandidate(articleRow);

      const existingResult = await client.query(
        `SELECT ${ANALYSIS_COLUMNS}
         FROM fundamental_analyses
         WHERE news_article_id = $1 AND model = $2 AND prompt_version = $3
         FOR UPDATE`,
        [articleId, model, promptVersion],
      );
      const existingRow = existingResult.rows[0] as Record<string, unknown> | undefined;
      const existing = existingRow ? mapAnalysis(existingRow) : null;

      if (existing?.status === 'SUCCESS') {
        return { kind: 'SUCCESS', analysis: existing };
      }
      if (
        existing?.status === 'RUNNING' &&
        existing.nextAttemptAt &&
        new Date(existing.nextAttemptAt).getTime() > Date.now()
      ) {
        return { kind: 'RUNNING', analysis: existing };
      }

      const analysis = await this.reserveAnalysisOnClient(client, {
        articleId,
        model,
        promptVersion,
        leaseMs,
      });
      if (analysis) return { kind: 'RESERVED', analysis, article };

      const latestResult = await client.query(
        `SELECT ${ANALYSIS_COLUMNS}
         FROM fundamental_analyses
         WHERE news_article_id = $1 AND model = $2 AND prompt_version = $3
         FOR UPDATE`,
        [articleId, model, promptVersion],
      );
      const latestRow = latestResult.rows[0] as Record<string, unknown> | undefined;
      const latest = latestRow ? mapAnalysis(latestRow) : null;
      if (latest?.status === 'SUCCESS') return { kind: 'SUCCESS', analysis: latest };
      if (latest?.status === 'RUNNING') return { kind: 'RUNNING', analysis: latest };
      throw new Error('Réservation d’analyse impossible.');
    });
  }

  async recoverStaleRunning(
    input: RecoverStaleRunningInput,
  ): Promise<FundamentalAnalysisRecord[]> {
    const model = requiredText(input.model, 'model');
    const promptVersion = requiredText(input.promptVersion, 'promptVersion');
    const limit = clampInt(input.limit, 10, 1, 500);
    const maxAttempts = clampInt(input.maxAttempts, 3, 1, 10);
    const staleAfterMs = clampInt(input.staleAfterMs, 300_000, 1_000, 3_600_000);
    const retryBaseDelayMs = clampInt(input.retryBaseDelayMs, 60_000, 1_000, 3_600_000);
    const retryMaxDelayMs = clampInt(
      input.retryMaxDelayMs,
      30 * 60_000,
      retryBaseDelayMs,
      24 * 3_600_000,
    );

    return this.withTransaction(async (client) => {
      const result = await client.query(
        `SELECT ${ANALYSIS_COLUMNS}
         FROM fundamental_analyses
         WHERE model = $1
           AND prompt_version = $2
           AND status = 'RUNNING'
           AND (
             (next_attempt_at IS NOT NULL AND next_attempt_at <= NOW())
             OR (
               next_attempt_at IS NULL
               AND updated_at <= NOW() - ($3::int * INTERVAL '1 millisecond')
             )
           )
         ORDER BY updated_at ASC, id ASC
         LIMIT $4::int
         FOR UPDATE SKIP LOCKED`,
        [model, promptVersion, staleAfterMs, limit],
      );

      const recovered: FundamentalAnalysisRecord[] = [];
      for (const row of result.rows as Record<string, unknown>[]) {
        const analysis = mapAnalysis(row);
        const nextAttemptAt = computeRetryAt({
          errorCode: 'ABANDONED',
          attemptCount: analysis.attemptCount + 1,
          maxAttempts,
          now: new Date(),
          baseDelayMs: retryBaseDelayMs,
          maxDelayMs: retryMaxDelayMs,
        });
        const failed = await client.query(
          `UPDATE fundamental_analyses SET
             status = 'FAILED',
             error_code = 'ABANDONED',
             error_message = $3,
             attempt_count = attempt_count + 1,
             next_attempt_at = $4::timestamptz,
             lease_token = NULL,
             updated_at = clock_timestamp()
           WHERE id = $1
             AND status = 'RUNNING'
             AND lease_token IS NOT DISTINCT FROM $2::varchar
           RETURNING ${ANALYSIS_COLUMNS}`,
          [
            analysis.id,
            analysis.leaseToken,
            'Analyse interrompue avant la fin du traitement.',
            nextAttemptAt,
          ],
        );
        const failedRow = failed.rows[0] as Record<string, unknown> | undefined;
        if (failedRow) recovered.push(mapAnalysis(failedRow));
      }
      return recovered;
    });
  }

  async getStats(
    filters: FundamentalAnalysisQueryFilters = {},
    executor?: Queryable,
  ): Promise<FundamentalAnalysisStatsData> {
    const { where, params } = this.buildAnalysisWhere(filters);
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const result = await this.db(executor).query(
      `WITH filtered AS (
         SELECT status, news_article_id, created_at
         FROM fundamental_analyses fa
         ${whereSql}
       )
       SELECT
         (SELECT COUNT(*)::int FROM news_articles) AS "eligibleArticles",
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE status = 'PENDING')::int AS pending,
         COUNT(*) FILTER (WHERE status = 'RUNNING')::int AS running,
         COUNT(*) FILTER (WHERE status = 'SUCCESS')::int AS success,
         COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed,
         COUNT(*) FILTER (WHERE status = 'SKIPPED')::int AS skipped,
         COUNT(DISTINCT news_article_id)::int AS "analyzedArticles",
         COUNT(DISTINCT news_article_id) FILTER (WHERE status = 'SUCCESS')::int AS "successfulArticles",
         COUNT(*) FILTER (WHERE created_at >= date_trunc('day', NOW()))::int AS "todayAnalyses",
         COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS "last7DaysAnalyses",
         COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days')::int AS "last30DaysAnalyses"
       FROM filtered`,
      params,
    );
    const row = (result.rows[0] as Record<string, unknown> | undefined) ?? {};
    const eligible = numberOrZero(row.eligibleArticles);
    const analyzed = numberOrZero(row.analyzedArticles);
    const analyses = mapStatusCounts(row);

    return {
      articles: {
        eligible,
        analyzed,
        withSuccess: numberOrZero(row.successfulArticles),
        notAnalyzed: Math.max(0, eligible - analyzed),
      },
      analyses,
      activity: {
        today: numberOrZero(row.todayAnalyses),
        last7Days: numberOrZero(row.last7DaysAnalyses),
        last30Days: numberOrZero(row.last30DaysAnalyses),
      },
    };
  }

  async getPipelineData(
    input: { maxAttempts: number; retryableErrorCodes: readonly string[] },
    executor?: Queryable,
  ): Promise<FundamentalAnalysisPipelineData> {
    const maxAttempts = clampInt(input.maxAttempts, 3, 1, 10);
    const result = await this.db(executor).query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE status = 'PENDING')::int AS pending,
         COUNT(*) FILTER (WHERE status = 'RUNNING')::int AS running,
         COUNT(*) FILTER (WHERE status = 'SUCCESS')::int AS success,
         COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed,
         COUNT(*) FILTER (WHERE status = 'SKIPPED')::int AS skipped,
         COUNT(*) FILTER (
           WHERE status = 'PENDING'
             AND attempt_count < $1
             AND (next_attempt_at IS NULL OR next_attempt_at <= NOW())
         )::int AS "pendingQueueSize",
         COUNT(*) FILTER (
           WHERE status = 'FAILED'
             AND attempt_count < $1
             AND next_attempt_at IS NOT NULL
             AND next_attempt_at <= NOW()
             AND error_code = ANY($2::text[])
         )::int AS "retryEligibleFailures",
         COUNT(*) FILTER (
           WHERE status = 'FAILED'
             AND attempt_count >= $1
         )::int AS "exhaustedFailures",
         MIN(created_at) FILTER (WHERE status = 'PENDING') AS "oldestPendingAt",
         MAX(analyzed_at) FILTER (WHERE status = 'SUCCESS') AS "latestSuccessAt",
         MAX(updated_at) FILTER (WHERE status = 'FAILED') AS "latestFailedAt"
       FROM fundamental_analyses`,
      [maxAttempts, [...input.retryableErrorCodes]],
    );
    const row = (result.rows[0] as Record<string, unknown> | undefined) ?? {};

    return {
      counts: mapStatusCounts(row),
      pendingQueueSize: numberOrZero(row.pendingQueueSize),
      retryEligibleFailures: numberOrZero(row.retryEligibleFailures),
      exhaustedFailures: numberOrZero(row.exhaustedFailures),
      oldestPendingAt: isoOrNull(row.oldestPendingAt),
      latestSuccessAt: isoOrNull(row.latestSuccessAt),
      latestFailedAt: isoOrNull(row.latestFailedAt),
    };
  }

  async getStatusCountsByArticleId(
    newsArticleId: string,
    executor?: Queryable,
  ): Promise<FundamentalAnalysisStatusCounts> {
    const result = await this.db(executor).query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE status = 'PENDING')::int AS pending,
         COUNT(*) FILTER (WHERE status = 'RUNNING')::int AS running,
         COUNT(*) FILTER (WHERE status = 'SUCCESS')::int AS success,
         COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed,
         COUNT(*) FILTER (WHERE status = 'SKIPPED')::int AS skipped
       FROM fundamental_analyses
       WHERE news_article_id = $1`,
      [newsArticleId],
    );
    return mapStatusCounts((result.rows[0] as Record<string, unknown> | undefined) ?? {});
  }

  async listLatest(
    filters: LatestFundamentalAnalysesFilters,
    executor?: Queryable,
  ): Promise<{ rows: LatestFundamentalAnalysisRecord[]; total: number }> {
    const { where, params, add } = this.buildAnalysisWhere(filters);
    if (filters.status) where.push(`fa.status = ${add(filters.status)}`);
    if (filters.sentiment) where.push(`fa.sentiment = ${add(filters.sentiment)}`);
    if (filters.goldImpact) where.push(`fa.gold_impact = ${add(filters.goldImpact)}`);
    if (filters.impactLevel) where.push(`fa.impact_level = ${add(filters.impactLevel)}`);

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const page = clampInt(filters.page, 1, 1, 100000);
    const limit = clampInt(filters.limit, 20, 1, 100);
    const offset = (page - 1) * limit;

    const db = this.db(executor);
    const countResult = await db.query(
      `SELECT COUNT(*)::int AS total FROM fundamental_analyses fa ${whereSql}`,
      params,
    );
    const total = numberOrZero(
      (countResult.rows[0] as Record<string, unknown> | undefined)?.total,
    );

    const listResult = await db.query(
      `SELECT ${LATEST_ANALYSIS_COLUMNS}
       FROM fundamental_analyses fa
       INNER JOIN news_articles n ON n.id = fa.news_article_id
       ${whereSql}
       ORDER BY fa.updated_at DESC, fa.created_at DESC, fa.id DESC
       LIMIT ${add(limit)} OFFSET ${add(offset)}`,
      params,
    );

    return {
      rows: (listResult.rows as Record<string, unknown>[]).map(mapLatestAnalysis),
      total,
    };
  }

  async findSuccessfulPredictionAnalyses(
    input: FindSuccessfulPredictionAnalysesInput,
    executor?: Queryable,
  ): Promise<SuccessfulPredictionAnalysis[]> {
    const from = iso(input.from);
    const to = iso(input.to);
    if (Date.parse(from) > Date.parse(to)) {
      throw new RangeError('from doit précéder to.');
    }
    const limit = clampInt(input.limit, 1000, 1, 5000);

    const result = await this.db(executor).query(
      `SELECT
         latest."analysisId",
         latest."newsArticleId",
         latest."analyzedAt",
         latest."publishedAt",
         latest.category,
         latest.sentiment,
         latest."goldImpact",
         latest."impactLevel",
         latest.confidence,
         latest."confidenceExplanation",
         latest."economicExplanation",
         latest.uncertainty,
         latest."keyFactors",
         latest."sourceName",
         latest."canonicalUrl",
         latest.title
       FROM (
         SELECT DISTINCT ON (fa.news_article_id)
           fa.id AS "analysisId",
           fa.news_article_id AS "newsArticleId",
           fa.analyzed_at AS "analyzedAt",
           n.published_at AS "publishedAt",
           n.category,
           fa.sentiment,
           fa.gold_impact AS "goldImpact",
           fa.impact_level AS "impactLevel",
           fa.confidence,
           fa.confidence_explanation AS "confidenceExplanation",
           fa.economic_explanation AS "economicExplanation",
           fa.uncertainty,
           fa.key_factors AS "keyFactors",
           n.source_name AS "sourceName",
           n.canonical_url AS "canonicalUrl",
           n.title
         FROM fundamental_analyses fa
         INNER JOIN news_articles n ON n.id = fa.news_article_id
         WHERE fa.status = 'SUCCESS'
           AND fa.analyzed_at IS NOT NULL
           AND fa.analyzed_at >= $1::timestamptz
           AND fa.analyzed_at <= $2::timestamptz
           AND fa.sentiment IS NOT NULL
           AND fa.gold_impact IS NOT NULL
           AND fa.impact_level IS NOT NULL
           AND fa.confidence IS NOT NULL
         ORDER BY fa.news_article_id, fa.analyzed_at DESC, fa.created_at DESC, fa.id DESC
       ) latest
       ORDER BY latest."analyzedAt" DESC, latest."analysisId" DESC
       LIMIT $3::int`,
      [from, to, limit],
    );

    return (result.rows as Record<string, unknown>[]).map(mapSuccessfulPredictionAnalysis);
  }

  async findArticlesToAnalyze(
    input: FindArticlesToAnalyzeInput,
    executor?: Queryable,
  ): Promise<FundamentalAnalysisCandidate[]> {
    const model = requiredText(input.model, 'model');
    const promptVersion = requiredText(input.promptVersion, 'promptVersion');
    const limit = clampInt(input.limit, 20, 1, 500);
    const maxAttempts = clampInt(input.maxAttempts, 3, 1, 10);
    const createdAfter = input.createdAfter ?? null;

    const result = await this.db(executor).query(
      `SELECT ${CANDIDATE_COLUMNS}
       FROM news_articles n
       LEFT JOIN LATERAL (
         SELECT fa.status, fa.attempt_count, fa.next_attempt_at, fa.error_code
         FROM fundamental_analyses fa
         WHERE fa.news_article_id = n.id
           AND fa.model = $1
           AND fa.prompt_version = $2
         ORDER BY fa.created_at DESC, fa.id DESC
         LIMIT 1
       ) latest ON TRUE
       WHERE ($4::timestamptz IS NULL OR n.created_at >= $4::timestamptz)
         AND (
           latest.status IS NULL
           OR (
             latest.status = 'PENDING'
             AND latest.attempt_count < $5::int
             AND (latest.next_attempt_at IS NULL OR latest.next_attempt_at <= NOW())
           )
           OR (
             latest.status = 'FAILED'
             AND latest.attempt_count < $5::int
             AND latest.next_attempt_at IS NOT NULL
             AND latest.next_attempt_at <= NOW()
             AND latest.error_code = ANY($6::text[])
           )
           OR (
             latest.status = 'RUNNING'
             AND latest.attempt_count < $5::int
             AND latest.next_attempt_at IS NOT NULL
             AND latest.next_attempt_at <= NOW()
           )
         )
       ORDER BY n.published_at DESC, n.id DESC
       LIMIT $3`,
      [
        model,
        promptVersion,
        limit,
        createdAfter,
        maxAttempts,
        [...(input.retryableErrorCodes ?? RETRYABLE_ANALYSIS_ERROR_CODES)],
      ],
    );
    return (result.rows as Record<string, unknown>[]).map(mapCandidate);
  }
}
