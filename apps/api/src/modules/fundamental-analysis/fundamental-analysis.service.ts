import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { NewsRepository } from '../news/news.repository';
import {
  AiAnalysisClient,
  AiAnalysisError,
  analysisErrorHttpStatus,
  resolveAiTimeoutMs,
  safeMessageForCode,
} from './ai-analysis.client';
import { FundamentalAnalysisRepository } from './fundamental-analysis.repository';
import { RETRYABLE_ANALYSIS_ERROR_CODES, computeRetryAt } from './analysis-retry.policy';
import type { AiArticleInput } from './types/ai-analysis.types';
import type {
  FundamentalAnalysisCandidate,
  FundamentalAnalysisRecord,
  FundamentalAnalysisSuccessInput,
} from './types/fundamental-analysis.types';
import type {
  ArticleAnalysisStatus,
  FundamentalAnalysisPipelineStatus,
  FundamentalAnalysisStats,
  LatestFundamentalAnalysesPage,
  PublicFundamentalAnalysis,
} from './types/fundamental-analysis-api.types';
import type { LatestFundamentalAnalysesQueryDto } from './dto/latest-analyses-query.dto';
import type { FundamentalAnalysisQueryDto } from './dto/fundamental-analysis-query.dto';

export const FUNDAMENTAL_PROMPT_VERSION = 'fundamental-v1';

export type FundamentalAnalysisServiceOptions = {
  model?: string | null;
  promptVersion?: string;
  maxAttempts?: number;
  retryBaseDelayMs?: number;
  retryMaxDelayMs?: number;
  leaseMs?: number;
  leaseRenewIntervalMs?: number;
  now?: () => Date;
};

export type FundamentalAnalysisHistory = {
  data: PublicFundamentalAnalysis[];
  analyses: PublicFundamentalAnalysis[];
  total: number;
};

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function dateBoundary(value: string | undefined, endOfDay: boolean): Date | undefined {
  if (!value) return undefined;
  const normalized = DATE_ONLY.test(value)
    ? `${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`
    : value;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function percentage(numerator: number, denominator: number): number {
  if (!denominator) return 0;
  return Number(((numerator / denominator) * 100).toFixed(2));
}

function toPublicAnalysis(analysis: FundamentalAnalysisRecord): PublicFundamentalAnalysis {
  const {
    leaseToken: _leaseToken,
    usage: _usage,
    attemptCount: _attemptCount,
    errorCode: _errorCode,
    errorMessage: _errorMessage,
    nextAttemptAt: _nextAttemptAt,
    ...safe
  } = analysis;
  return safe;
}

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function configurationError(): HttpException {
  return new HttpException(
    {
      status: 'FAILED',
      errorCode: 'AI_NOT_CONFIGURED',
      message: safeMessageForCode('AI_NOT_CONFIGURED'),
    },
    503,
  );
}

function analysisAlreadyRunning(): HttpException {
  return new ConflictException({
    status: 'RUNNING',
    errorCode: 'ANALYSIS_ALREADY_RUNNING',
    message: 'Une analyse est déjà en cours pour cet article.',
  });
}

function internalError(analysisId: string): HttpException {
  return new HttpException(
    {
      status: 'FAILED',
      errorCode: 'INTERNAL_ERROR',
      message: safeMessageForCode('INTERNAL_ERROR'),
      analysisId,
    },
    500,
  );
}

@Injectable()
export class FundamentalAnalysisService {
  private readonly model: string;
  private readonly promptVersion: string;
  private readonly maxAttemptsLimit: number;
  private readonly retryBaseDelayMs: number;
  private readonly retryMaxDelayMs: number;
  private readonly leaseDurationMs: number;
  private readonly leaseRenewIntervalMs: number;
  private readonly now: () => Date;

  constructor(
    private readonly news: NewsRepository,
    private readonly analyses: FundamentalAnalysisRepository,
    private readonly ai: AiAnalysisClient,
    options: FundamentalAnalysisServiceOptions = {},
  ) {
    this.model = String(options.model ?? process.env.GEMINI_MODEL ?? '').trim();
    this.promptVersion = String(options.promptVersion ?? FUNDAMENTAL_PROMPT_VERSION).trim();
    this.maxAttemptsLimit = clampInt(options.maxAttempts, 3, 1, 10);
    this.retryBaseDelayMs = clampInt(options.retryBaseDelayMs, 60_000, 1_000, 3_600_000);
    this.retryMaxDelayMs = clampInt(
      options.retryMaxDelayMs,
      30 * 60_000,
      this.retryBaseDelayMs,
      24 * 3_600_000,
    );
    this.leaseDurationMs = clampInt(
      options.leaseMs,
      Math.max(300_000, resolveAiTimeoutMs(process.env.GEMINI_TIMEOUT_SECONDS) + 60_000),
      1_000,
      3_600_000,
    );
    this.leaseRenewIntervalMs = clampInt(
      options.leaseRenewIntervalMs,
      Math.max(1_000, Math.floor(this.leaseDurationMs / 3)),
      1_000,
      3_600_000,
    );
    this.now = options.now ?? (() => new Date());
  }

  get configured(): boolean {
    return Boolean(this.model) && this.ai.configured;
  }

  get modelName(): string {
    return this.model;
  }

  get activePromptVersion(): string {
    return this.promptVersion;
  }

  get maxAttempts(): number {
    return this.maxAttemptsLimit;
  }

  get leaseMs(): number {
    return this.leaseDurationMs;
  }

  get retryBaseMs(): number {
    return this.retryBaseDelayMs;
  }

  get retryMaxMs(): number {
    return this.retryMaxDelayMs;
  }

  private async requireArticle(id: string) {
    const article = await this.news.findById(id);
    if (!article) throw new NotFoundException('Article introuvable.');
    return article;
  }

  async analyzeArticle(id: string): Promise<PublicFundamentalAnalysis> {
    if (!this.configured) throw configurationError();

    const reservation = await this.analyses.reserveArticleForAnalysis({
      articleId: id,
      model: this.model,
      promptVersion: this.promptVersion,
      leaseMs: this.leaseDurationMs,
    });
    if (!reservation) throw new NotFoundException('Article introuvable.');
    if (reservation.kind === 'SUCCESS') return toPublicAnalysis(reservation.analysis);
    if (reservation.kind === 'RUNNING') throw analysisAlreadyRunning();

    return toPublicAnalysis(
      await this.processReservedAnalysis(reservation.analysis, reservation.article),
    );
  }

  private startLeaseRenewal(analysis: FundamentalAnalysisRecord): {
    stop: () => void;
    isLost: () => boolean;
  } {
    if (!analysis.leaseToken) {
      return { stop: () => undefined, isLost: () => true };
    }

    let stopped = false;
    let lost = false;
    let renewing = false;
    const renew = async () => {
      if (stopped || lost || renewing) return;
      renewing = true;
      try {
        const renewed = await this.analyses.renewLease(
          analysis.id,
          analysis.leaseToken,
          this.leaseDurationMs,
        );
        if (!renewed) lost = true;
      } catch {
        lost = true;
      } finally {
        renewing = false;
      }
    };

    const timer = setInterval(() => {
      void renew();
    }, this.leaseRenewIntervalMs);
    timer.unref?.();

    return {
      stop: () => {
        stopped = true;
        clearInterval(timer);
      },
      isLost: () => lost,
    };
  }

  async processReservedAnalysis(
    analysis: FundamentalAnalysisRecord,
    article: FundamentalAnalysisCandidate,
  ): Promise<FundamentalAnalysisRecord> {
    if (!this.configured) {
      await this.recordFailure(
        analysis,
        new AiAnalysisError(
          'AI_NOT_CONFIGURED',
          safeMessageForCode('AI_NOT_CONFIGURED'),
          503,
          0,
        ),
        Date.now(),
      );
    }

    const input: AiArticleInput = {
      article_id: article.id,
      title: article.title,
      description: article.description,
      summary: article.summary,
      source_name: article.sourceName,
      published_at: article.publishedAt,
      category: article.category,
    };
    const startedAt = Date.now();
    const lease = this.startLeaseRenewal(analysis);

    try {
      const response = await this.ai.analyze(input, {
        articleId: article.id,
        model: this.model,
        promptVersion: this.promptVersion,
      });
      if (lease.isLost()) throw internalError(analysis.id);
      const success: FundamentalAnalysisSuccessInput = {
        sentiment: response.analysis.sentiment,
        goldImpact: response.analysis.gold_impact,
        impactLevel: response.analysis.impact_level,
        confidence: response.analysis.confidence,
        confidenceExplanation: response.analysis.confidence_explanation,
        economicExplanation: response.analysis.economic_explanation,
        uncertainty: response.analysis.uncertainty,
        keyFactors: response.analysis.key_factors,
        latencyMs: response.latency_ms ?? Date.now() - startedAt,
        usage: response.usage,
        analyzedAt: this.now().toISOString(),
      };
      const saved = await this.analyses.markSuccess(
        analysis.id,
        analysis.leaseToken,
        success,
      );
      if (!saved) throw internalError(analysis.id);
      return saved;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      await this.recordFailure(analysis, error, startedAt);
    } finally {
      lease.stop();
    }
  }

  private async recordFailure(
    analysis: FundamentalAnalysisRecord,
    error: unknown,
    startedAt: number,
  ): Promise<never> {
    const elapsed = Date.now() - startedAt;
    const normalized =
      error instanceof AiAnalysisError
        ? {
            code: error.code,
            message: error.message,
            latencyMs: error.latencyMs || elapsed,
            httpStatus: error.httpStatus,
          }
        : {
            code: 'INTERNAL_ERROR',
            message: safeMessageForCode('INTERNAL_ERROR'),
            latencyMs: elapsed,
            httpStatus: 500,
          };

    const nextAttemptAt = computeRetryAt({
      errorCode: normalized.code,
      attemptCount: analysis.attemptCount + 1,
      maxAttempts: this.maxAttemptsLimit,
      now: this.now(),
      baseDelayMs: this.retryBaseDelayMs,
      maxDelayMs: this.retryMaxDelayMs,
    });

    try {
      const saved = await this.analyses.markFailed(analysis.id, analysis.leaseToken, {
        errorCode: normalized.code.slice(0, 48),
        errorMessage: normalized.message,
        latencyMs: normalized.latencyMs,
        nextAttemptAt,
      });
      if (!saved) throw internalError(analysis.id);
    } catch {
      throw internalError(analysis.id);
    }

    throw new HttpException(
      {
        status: 'FAILED',
        errorCode: normalized.code,
        message: normalized.message,
        analysisId: analysis.id,
        retryAt: nextAttemptAt ?? undefined,
      },
      normalized.httpStatus || analysisErrorHttpStatus(normalized.code),
    );
  }

  async getLatest(id: string): Promise<PublicFundamentalAnalysis> {
    await this.requireArticle(id);
    const latest = await this.analyses.findLatestByArticleId(id);
    if (!latest) throw new NotFoundException('Aucune analyse disponible pour cet article.');
    return toPublicAnalysis(latest);
  }

  async getHistory(id: string): Promise<FundamentalAnalysisHistory> {
    await this.requireArticle(id);
    const rows = (await this.analyses.listByArticleId(id, { limit: 100 })).map(
      toPublicAnalysis,
    );
    return { data: rows, analyses: rows, total: rows.length };
  }

  async getArticleStatus(id: string): Promise<ArticleAnalysisStatus> {
    await this.requireArticle(id);
    const counts = await this.analyses.getStatusCountsByArticleId(id);
    if (counts.total === 0) {
      return {
        newsArticleId: id,
        status: 'NOT_ANALYZED',
        hasAnalysis: false,
        hasSuccessfulAnalysis: false,
        counts,
        latestAnalysis: null,
      };
    }

    const latest = await this.analyses.findLatestByArticleId(id);
    let status: ArticleAnalysisStatus['status'];
    if (counts.running > 0) status = 'RUNNING';
    else if (counts.pending > 0) status = 'PENDING';
    else if (counts.success > 0) status = 'SUCCESS';
    else if (counts.failed > 0) status = 'FAILED';
    else if (counts.skipped > 0) status = 'SKIPPED';
    else status = 'NOT_ANALYZED';

    return {
      newsArticleId: id,
      status,
      hasAnalysis: true,
      hasSuccessfulAnalysis: counts.success > 0,
      counts,
      latestAnalysis: latest ? toPublicAnalysis(latest) : null,
    };
  }

  private parseFilters(query: FundamentalAnalysisQueryDto): {
    from?: Date;
    to?: Date;
    model: string | null;
    promptVersion: string | null;
  } {
    const from = dateBoundary(query.from, false);
    const to = dateBoundary(query.to, true);
    if (from && to && from.getTime() > to.getTime()) {
      throw new BadRequestException('La date de début doit précéder la date de fin.');
    }
    return {
      from,
      to,
      model: query.model ?? null,
      promptVersion: query.promptVersion ?? null,
    };
  }

  async getStats(query: FundamentalAnalysisQueryDto): Promise<FundamentalAnalysisStats> {
    const filters = this.parseFilters(query);
    const data = await this.analyses.getStats(filters);
    const total = data.analyses.total;

    return {
      generatedAt: this.now().toISOString(),
      filters: {
        from: query.from ?? null,
        to: query.to ?? null,
        model: filters.model,
        promptVersion: filters.promptVersion,
      },
      ...data,
      rates: {
        successRate: percentage(data.analyses.success, total),
        failureRate: percentage(data.analyses.failed, total),
        coverageRate: percentage(data.articles.analyzed, data.articles.eligible),
        denominator: 'TOTAL_ANALYSES',
      },
    };
  }

  async getPipelineStatus(): Promise<FundamentalAnalysisPipelineStatus> {
    const database = await this.analyses.getPipelineData({
      maxAttempts: this.maxAttemptsLimit,
      retryableErrorCodes: RETRYABLE_ANALYSIS_ERROR_CODES,
    });

    return {
      generatedAt: this.now().toISOString(),
      worker: {
        state: 'UNAVAILABLE',
        enabled: null,
        reason:
          "L'état d'exécution du worker n'est pas exposé de manière fiable par cette instance API.",
      },
      database,
    };
  }

  async listLatest(query: LatestFundamentalAnalysesQueryDto): Promise<LatestFundamentalAnalysesPage> {
    const filters = this.parseFilters(query);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const { rows, total } = await this.analyses.listLatest({
      ...filters,
      status: query.status,
      sentiment: query.sentiment,
      goldImpact: query.goldImpact,
      impactLevel: query.impactLevel,
      page,
      limit,
    });
    const totalPages = Math.max(1, Math.ceil(total / limit));

    return {
      data: rows,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    };
  }
}
