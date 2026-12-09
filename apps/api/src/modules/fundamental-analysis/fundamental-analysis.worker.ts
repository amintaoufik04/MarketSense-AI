import {
  HttpException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { MigrationService } from '../../database/migration.service';
import { RETRYABLE_ANALYSIS_ERROR_CODES } from './analysis-retry.policy';
import { FundamentalAnalysisRepository } from './fundamental-analysis.repository';
import {
  FundamentalAnalysisService,
  FUNDAMENTAL_PROMPT_VERSION,
} from './fundamental-analysis.service';

export type FundamentalAnalysisWorkerTrigger = 'STARTUP' | 'SCHEDULED';

export type FundamentalAnalysisWorkerOptions = {
  model?: string | null;
  promptVersion?: string;
  maxAttempts?: number;
  pollIntervalSeconds?: number;
  batchSize?: number;
  concurrency?: number;
  backfillEnabled?: boolean;
  leaseMs?: number;
  startupDelayMs?: number;
  startupLookbackMs?: number;
  startedAt?: Date;
  now?: () => Date;
};

export type FundamentalAnalysisWorkerBatch = {
  event: 'fundamental_analysis.batch';
  trigger: FundamentalAnalysisWorkerTrigger;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  recovered: number;
  claimed: number;
  success: number;
  failed: number;
  skipped: number;
  errorCodes: Record<string, number>;
};

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function readIntEnv(name: string, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(String(process.env[name] ?? ''), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

function readBooleanEnv(name: string, fallback: boolean): boolean {
  const raw = String(process.env[name] ?? '').trim().toLowerCase();
  if (!raw) return fallback;
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

function errorCodeOf(error: unknown): string {
  if (error instanceof HttpException) {
    const response = error.getResponse();
    if (response && typeof response === 'object' && 'errorCode' in response) {
      return String((response as { errorCode?: unknown }).errorCode ?? 'INTERNAL_ERROR');
    }
    return `HTTP_${error.getStatus()}`;
  }
  return 'INTERNAL_ERROR';
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (true) {
        const index = nextIndex;
        nextIndex += 1;
        if (index >= items.length) return;
        results[index] = await run(items[index]);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

@Injectable()
export class FundamentalAnalysisWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('FundamentalAnalysisWorker');
  private readonly model: string;
  private readonly promptVersion: string;
  private readonly maxAttempts: number;
  private readonly pollIntervalMs: number;
  private readonly batchSize: number;
  private readonly concurrency: number;
  private readonly backfillEnabled: boolean;
  private readonly leaseMs: number;
  private readonly startupDelayMs: number;
  private readonly startupLookbackMs: number;
  private readonly now: () => Date;
  private startedAt: Date;
  private timer: NodeJS.Timeout | null = null;
  private startupTimer: NodeJS.Timeout | null = null;
  private inFlight: Promise<FundamentalAnalysisWorkerBatch> | null = null;
  private shuttingDown = false;
  private lastBatch: FundamentalAnalysisWorkerBatch | null = null;

  constructor(
    private readonly analyses: FundamentalAnalysisRepository,
    private readonly analysis: FundamentalAnalysisService,
    private readonly migrations: MigrationService,
    options: FundamentalAnalysisWorkerOptions = {},
  ) {
    this.model = String(
      options.model ?? this.analysis.modelName ?? process.env.GEMINI_MODEL ?? '',
    ).trim();
    this.promptVersion = String(
      options.promptVersion ??
        this.analysis.activePromptVersion ??
        FUNDAMENTAL_PROMPT_VERSION,
    ).trim();
    this.maxAttempts = clampInt(
      options.maxAttempts ?? this.analysis.maxAttempts,
      3,
      1,
      10,
    );
    const pollIntervalSeconds = clampInt(
      options.pollIntervalSeconds ??
        readIntEnv('ANALYSIS_POLL_INTERVAL_SECONDS', 60, 5, 3600),
      60,
      5,
      3600,
    );
    this.pollIntervalMs = pollIntervalSeconds * 1000;
    this.batchSize = clampInt(
      options.batchSize ?? readIntEnv('ANALYSIS_BATCH_SIZE', 10, 1, 50),
      10,
      1,
      50,
    );
    this.concurrency = clampInt(
      options.concurrency ?? readIntEnv('ANALYSIS_CONCURRENCY', 2, 1, 10),
      2,
      1,
      10,
    );
    this.backfillEnabled =
      options.backfillEnabled ??
      readBooleanEnv('ANALYSIS_BACKFILL_ENABLED', false);
    this.leaseMs = clampInt(
      options.leaseMs ?? this.analysis.leaseMs,
      300_000,
      1_000,
      3_600_000,
    );
    this.startupDelayMs = clampInt(options.startupDelayMs, 5_000, 0, 60_000);
    // Small safety window for "new article ingested just before restart" when no
    // analysis row exists yet. Existing analysis rows are handled by DB state.
    this.startupLookbackMs = clampInt(
      options.startupLookbackMs,
      15 * 60_000,
      0,
      6 * 3_600_000,
    );
    this.startedAt = options.startedAt ?? new Date();
    this.now = options.now ?? (() => new Date());
  }

  getStatus() {
    return {
      model: this.model,
      promptVersion: this.promptVersion,
      maxAttempts: this.maxAttempts,
      pollIntervalSeconds: this.pollIntervalMs / 1000,
      batchSize: this.batchSize,
      concurrency: this.concurrency,
      backfillEnabled: this.backfillEnabled,
      leaseMs: this.leaseMs,
      startupLookbackSeconds: this.startupLookbackMs / 1000,
      startedAt: this.startedAt.toISOString(),
      lastBatch: this.lastBatch,
    };
  }

  async onModuleInit(): Promise<void> {
    if (this.shuttingDown) return;

    try {
      await this.migrations.run();
    } catch (error) {
      this.logger.error(
        `Migrations indisponibles, worker d'analyse désactivé: ${(error as Error).message}`,
      );
      return;
    }

    if (!this.analysis.configured) {
      this.logger.warn(
        'Intégration AI non configurée : worker d’analyse automatique désactivé.',
      );
      return;
    }
    if (!this.model) {
      this.logger.warn('GEMINI_MODEL absent : worker d’analyse automatique désactivé.');
      return;
    }

    // Look back from startup to avoid dropping "new" articles that were ingested
    // shortly before a restart but never got an analysis row (state is source of truth).
    const startupNow = this.now();
    this.startedAt = new Date(Math.max(0, startupNow.getTime() - this.startupLookbackMs));
    this.logger.log(
      JSON.stringify({
        event: 'fundamental_analysis.worker.started',
        model: this.model,
        promptVersion: this.promptVersion,
        maxAttempts: this.maxAttempts,
        pollIntervalSeconds: this.pollIntervalMs / 1000,
        batchSize: this.batchSize,
        concurrency: this.concurrency,
        backfillEnabled: this.backfillEnabled,
        startupLookbackSeconds: this.startupLookbackMs / 1000,
        createdAfter: this.backfillEnabled ? null : this.startedAt.toISOString(),
      }),
    );

    this.startupTimer = setTimeout(() => {
      this.startupTimer = null;
      void this.runBatch('STARTUP');
    }, this.startupDelayMs);
    this.startupTimer.unref?.();

    this.timer = setInterval(() => {
      void this.runBatch('SCHEDULED');
    }, this.pollIntervalMs);
    this.timer.unref?.();
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.inFlight) {
      this.logger.log('Arrêt du worker d’analyse : attente du batch en cours.');
      await this.inFlight.catch(() => undefined);
      this.logger.log('Worker d’analyse arrêté proprement.');
    }
  }

  async runBatch(
    trigger: FundamentalAnalysisWorkerTrigger = 'SCHEDULED',
  ): Promise<FundamentalAnalysisWorkerBatch> {
    if (this.inFlight) return this.inFlight;
    if (this.shuttingDown) return this.emptyBatch(trigger);

    let run: Promise<FundamentalAnalysisWorkerBatch>;
    run = this.executeBatch(trigger).finally(() => {
      if (this.inFlight === run) this.inFlight = null;
    });
    this.inFlight = run;
    return run;
  }

  private emptyBatch(trigger: FundamentalAnalysisWorkerTrigger): FundamentalAnalysisWorkerBatch {
    const now = this.now().toISOString();
    return {
      event: 'fundamental_analysis.batch',
      trigger,
      startedAt: now,
      finishedAt: now,
      durationMs: 0,
      recovered: 0,
      claimed: 0,
      success: 0,
      failed: 0,
      skipped: 0,
      errorCodes: {},
    };
  }

  private async executeBatch(
    trigger: FundamentalAnalysisWorkerTrigger,
  ): Promise<FundamentalAnalysisWorkerBatch> {
    const startedAt = this.now();
    const startedMs = Date.now();
    const errorCodes: Record<string, number> = {};

    try {
      if (!this.model) {
        return this.finishBatch(trigger, startedAt, startedMs, errorCodes, {
          recovered: 0,
          claimed: 0,
          success: 0,
          failed: 0,
          skipped: 0,
        });
      }

      const recovered = await this.analyses.recoverStaleRunning({
        model: this.model,
        promptVersion: this.promptVersion,
        limit: this.batchSize,
        maxAttempts: this.maxAttempts,
        staleAfterMs: this.leaseMs,
        retryBaseDelayMs: this.analysis.retryBaseMs ?? 60_000,
        retryMaxDelayMs: this.analysis.retryMaxMs ?? 30 * 60_000,
      });

      let claimed = 0;
      let success = 0;
      let failed = 0;

      while (!this.shuttingDown && claimed < this.batchSize) {
        const waveSize = Math.min(this.concurrency, this.batchSize - claimed);
        const reserved = await this.analyses.reserveArticlesForAnalysis({
          model: this.model,
          promptVersion: this.promptVersion,
          limit: waveSize,
          maxAttempts: this.maxAttempts,
          leaseMs: this.leaseMs,
          retryableErrorCodes: RETRYABLE_ANALYSIS_ERROR_CODES,
          createdAfter: this.backfillEnabled ? null : this.startedAt,
        });
        if (!reserved.length) break;
        claimed += reserved.length;

        const outcomes = await runWithConcurrency(
          reserved,
          this.concurrency,
          async (item) => {
            try {
              await this.analysis.processReservedAnalysis(item.analysis, item.article);
              return { status: 'SUCCESS' as const };
            } catch (error) {
              return { status: 'FAILED' as const, errorCode: errorCodeOf(error) };
            }
          },
        );

        for (const outcome of outcomes) {
          if (outcome.status === 'SUCCESS') {
            success += 1;
          } else {
            failed += 1;
            const code = outcome.errorCode ?? 'INTERNAL_ERROR';
            errorCodes[code] = (errorCodes[code] ?? 0) + 1;
          }
        }
      }

      return this.finishBatch(trigger, startedAt, startedMs, errorCodes, {
        recovered: recovered.length,
        claimed,
        success,
        failed,
        skipped: Math.max(0, claimed - success - failed),
      });
    } catch (error) {
      errorCodes.WORKER_BATCH_ERROR = 1;
      this.logger.error(
        `Batch d’analyse en échec: ${(error as Error).message}`,
      );
      return this.finishBatch(trigger, startedAt, startedMs, errorCodes, {
        recovered: 0,
        claimed: 0,
        success: 0,
        failed: 0,
        skipped: 0,
      });
    }
  }

  private finishBatch(
    trigger: FundamentalAnalysisWorkerTrigger,
    startedAt: Date,
    startedMs: number,
    errorCodes: Record<string, number>,
    counts: {
      recovered: number;
      claimed: number;
      success: number;
      failed: number;
      skipped: number;
    },
  ): FundamentalAnalysisWorkerBatch {
    const batch: FundamentalAnalysisWorkerBatch = {
      event: 'fundamental_analysis.batch',
      trigger,
      startedAt: startedAt.toISOString(),
      finishedAt: this.now().toISOString(),
      durationMs: Date.now() - startedMs,
      ...counts,
      errorCodes,
    };
    this.lastBatch = batch;
    this.logger.log(JSON.stringify(batch));
    return batch;
  }
}
