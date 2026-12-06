import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { MigrationService } from '../../database/migration.service';
import { NewsClassifier } from './news.classifier';
import { NewsRepository } from './news.repository';
import { isUniqueViolation, readIntEnv } from './news.utils';
import {
  NEWS_PROVIDERS,
  type NewsProvider,
  type ProviderFetchResult,
} from './providers/news-provider.interface';
import type {
  ClassifiedArticle,
  ProviderInfo,
  ProviderRunResult,
  SyncResult,
  SyncRunRow,
} from './types/news.types';

type SyncStatusView = {
  isRunning: boolean;
  intervalMinutes: number;
  timeoutMs: number;
  lastAttemptAt: string | null;
  lastFinishedAt: string | null;
  lastStatus: string | null;
  lastSuccessAt: string | null;
  lastMessage: string | null;
  totals: { fetched: number; inserted: number; updated: number; duplicates: number };
  providers: ProviderInfo[];
};

@Injectable()
export class NewsSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('NewsSync');
  private readonly intervalMinutes = readIntEnv('NEWS_SYNC_INTERVAL_MINUTES', 30, 0, 1440);
  private readonly timeoutMs = readIntEnv('NEWS_PROVIDER_TIMEOUT_MS', 8000, 1000, 120000);
  private timer: NodeJS.Timeout | null = null;
  private startupTimer: NodeJS.Timeout | null = null;
  private inFlight: Promise<SyncResult> | null = null;

  constructor(
    @Inject(NEWS_PROVIDERS) private readonly providers: NewsProvider[],
    private readonly repository: NewsRepository,
    private readonly classifier: NewsClassifier,
    private readonly migrations: MigrationService,
  ) {}

  async onModuleInit() {
    try {
      await this.migrations.run();
    } catch (error) {
      this.logger.error(`Migrations indisponibles, synchronisation désactivée: ${(error as Error).message}`);
      return;
    }

    const configured = this.providers.filter((provider) => provider.configured);
    if (configured.length === 0) {
      this.logger.log('Aucun fournisseur d’actualités configuré : synchronisation automatique désactivée.');
      return;
    }
    if (this.intervalMinutes <= 0) {
      this.logger.log('NEWS_SYNC_INTERVAL_MINUTES=0 : planificateur désactivé.');
      return;
    }

    this.logger.log(
      `Synchronisation automatique activée toutes les ${this.intervalMinutes} min (fournisseurs: ${configured
        .map((provider) => provider.name)
        .join(', ')}).`,
    );

    this.startupTimer = setTimeout(() => {
      void this.runSync('STARTUP');
    }, 10_000);
    this.startupTimer.unref?.();

    this.timer = setInterval(() => {
      void this.runSync('SCHEDULED');
    }, this.intervalMinutes * 60_000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    if (this.startupTimer) clearTimeout(this.startupTimer);
  }

  runSync(trigger: 'STARTUP' | 'SCHEDULED' | 'MANUAL', userId?: string): Promise<SyncResult> {
    if (this.inFlight) {
      if (trigger === 'MANUAL') {
        throw new ConflictException('Une synchronisation des actualités est déjà en cours.');
      }
      return this.inFlight;
    }

    const run = this.execute(trigger, userId).finally(() => {
      this.inFlight = null;
    });
    this.inFlight = run;
    return run;
  }

  async getStatus(): Promise<SyncStatusView> {
    const latest = await this.repository.getLatestRun();
    const latestSuccess = await this.repository.getLatestSuccessRun();
    const providerSuccess = await this.repository.getProviderSuccessTimes();
    const counts = await this.repository.getProviderCounts();

    return {
      isRunning: Boolean(this.inFlight),
      intervalMinutes: this.intervalMinutes,
      timeoutMs: this.timeoutMs,
      lastAttemptAt: latest ? latest.startedAt.toISOString() : null,
      lastFinishedAt: latest?.finishedAt ? latest.finishedAt.toISOString() : null,
      lastStatus: latest?.status ?? null,
      lastSuccessAt: latestSuccess ? latestSuccess.startedAt.toISOString() : null,
      lastMessage: latest?.errorMessage ?? null,
      totals: latest
        ? {
            fetched: latest.articlesFetched,
            inserted: latest.articlesInserted,
            updated: latest.articlesUpdated,
            duplicates: latest.duplicatesSkipped,
          }
        : { fetched: 0, inserted: 0, updated: 0, duplicates: 0 },
      providers: this.buildProviderInfo(latest, providerSuccess, counts),
    };
  }

  async getProviders(): Promise<{ intervalMinutes: number; timeoutMs: number; providers: ProviderInfo[] }> {
    const latest = await this.repository.getLatestRun();
    const providerSuccess = await this.repository.getProviderSuccessTimes();
    const counts = await this.repository.getProviderCounts();
    return {
      intervalMinutes: this.intervalMinutes,
      timeoutMs: this.timeoutMs,
      providers: this.buildProviderInfo(latest, providerSuccess, counts),
    };
  }

  private buildProviderInfo(
    latest: SyncRunRow | null,
    successTimes: Record<string, string>,
    counts: Record<string, number>,
  ): ProviderInfo[] {
    return this.providers.map((provider) => {
      const run = latest?.providers.find((item) => item.provider === provider.name);
      const lastStatus = run?.status ?? 'NEVER';
      let message: string;

      if (!provider.configured) message = 'Clé API non configurée.';
      else if (lastStatus === 'SUCCESS') message = 'Dernière synchronisation réussie.';
      else if (lastStatus === 'RUNNING') message = 'Synchronisation en cours.';
      else if (lastStatus === 'NEVER') message = 'Aucune synchronisation effectuée.';
      else message = run?.message ?? 'Dernière synchronisation en échec.';

      return {
        provider: provider.name,
        configured: provider.configured,
        enabled: provider.configured,
        lastStatus,
        lastAttemptAt: latest ? latest.startedAt.toISOString() : null,
        lastSuccessAt: successTimes[provider.name] ?? null,
        articlesStored: counts[provider.name] ?? 0,
        message,
      };
    });
  }

  private async execute(trigger: 'STARTUP' | 'SCHEDULED' | 'MANUAL', userId?: string): Promise<SyncResult> {
    const startedAt = new Date();
    let runId: string | null = null;
    let providerResults: ProviderRunResult[] = [];

    try {
      runId = await this.repository.startSyncRun(
        trigger,
        this.providers.map((provider) => provider.name),
        userId ?? null,
      );
    } catch (error) {
      this.logger.error(`Impossible d'enregistrer la synchronisation: ${(error as Error).message}`);
      return this.failedResult(trigger, startedAt, 'Impossible d’enregistrer la synchronisation en base de données.');
    }

    try {
      const fetchResults = await Promise.all(
        this.providers.map((provider) =>
          provider.fetchNews().catch(
            (error: Error): ProviderFetchResult => ({
              provider: provider.name,
              configured: provider.configured,
              status: 'ERROR',
              articles: [],
              message: `Erreur interne du fournisseur: ${error.message}`,
            }),
          ),
        ),
      );

      providerResults = fetchResults.map((result) => ({
        provider: result.provider,
        configured: result.configured,
        status: result.status,
        fetched: result.articles.length,
        inserted: 0,
        updated: 0,
        duplicates: 0,
        errors: 0,
        httpStatus: result.httpStatus,
        message: result.message,
      }));

      const indexByProvider = new Map(this.providers.map((provider, index) => [provider.name, index]));
      const seenIds = new Set<string>();
      const seenCanonical = new Set<string>();
      const candidates: ClassifiedArticle[] = [];

      for (const result of fetchResults) {
        if (result.status !== 'SUCCESS') continue;
        const index = indexByProvider.get(result.provider) ?? 0;
        for (const raw of result.articles) {
          const article = this.classifier.classify(raw);
          const conflict =
            seenIds.has(`${article.provider}:${article.externalId}`) ||
            Boolean(article.canonicalUrl && seenCanonical.has(article.canonicalUrl));

          if (conflict) {
            providerResults[index].duplicates += 1;
            continue;
          }

          seenIds.add(`${article.provider}:${article.externalId}`);
          if (article.canonicalUrl) seenCanonical.add(article.canonicalUrl);
          candidates.push(article);
        }
      }

      const canonicalUrls = [
        ...new Set(candidates.map((article) => article.canonicalUrl).filter((url): url is string => Boolean(url))),
      ];
      const existing = canonicalUrls.length ? await this.repository.findExistingCanonical(canonicalUrls) : [];
      const existingByCanonical = new Map(existing.map((row) => [row.canonicalUrl, row]));
      const duplicateCanonicals: string[] = [];
      const toUpsert: ClassifiedArticle[] = [];

      for (const article of candidates) {
        const match = article.canonicalUrl ? existingByCanonical.get(article.canonicalUrl) : undefined;
        const belongsToOtherProvider = match && (match.provider !== article.provider || match.externalId !== article.externalId);

        if (belongsToOtherProvider && article.canonicalUrl) {
          const index = indexByProvider.get(article.provider) ?? 0;
          providerResults[index].duplicates += 1;
          duplicateCanonicals.push(article.canonicalUrl);
          continue;
        }

        toUpsert.push(article);
      }

      if (duplicateCanonicals.length) {
        await this.repository.touchCanonical([...new Set(duplicateCanonicals)]).catch(() => undefined);
      }

      for (const article of toUpsert) {
        const index = indexByProvider.get(article.provider) ?? 0;
        try {
          const outcome = await this.repository.upsertArticle(article);
          if (outcome.inserted) providerResults[index].inserted += 1;
          else providerResults[index].updated += 1;
        } catch (error) {
          if (isUniqueViolation(error)) {
            providerResults[index].duplicates += 1;
            if (article.canonicalUrl) {
              await this.repository.touchCanonical([article.canonicalUrl]).catch(() => undefined);
            }
          } else {
            providerResults[index].errors += 1;
            this.logger.warn(
              `Article non enregistré (${article.provider}/${article.externalId}): ${(error as Error).message}`,
            );
          }
        }
      }

      const configured = providerResults.filter((result) => result.configured);
      const successful = configured.filter((result) => result.status === 'SUCCESS');
      const persistenceErrors = providerResults.reduce((total, result) => total + result.errors, 0);
      let status: SyncResult['status'];
      let message: string;

      if (configured.length === 0) {
        status = 'SKIPPED';
        message = 'Aucun fournisseur d’actualités configuré.';
      } else if (successful.length === 0) {
        status = 'FAILED';
        message = 'Aucun fournisseur n’a pu être interrogé.';
      } else if (successful.length < configured.length || persistenceErrors > 0) {
        status = 'PARTIAL';
        message = 'Synchronisation partielle : certains fournisseurs ou articles ont échoué.';
      } else {
        status = 'SUCCESS';
        message = 'Synchronisation réussie.';
      }

      const totals = providerResults.reduce(
        (acc, result) => ({
          fetched: acc.fetched + result.fetched,
          inserted: acc.inserted + result.inserted,
          updated: acc.updated + result.updated,
          duplicates: acc.duplicates + result.duplicates,
        }),
        { fetched: 0, inserted: 0, updated: 0, duplicates: 0 },
      );

      const finishedAt = new Date();
      const result: SyncResult = {
        ok: status === 'SUCCESS',
        status,
        trigger,
        startedAt: startedAt.toISOString(),
        finishedAt: finishedAt.toISOString(),
        durationMs: finishedAt.getTime() - startedAt.getTime(),
        providers: providerResults,
        totals,
        message,
      };

      await this.repository.finishSyncRun(runId, result);
      this.logger.log(
        `Synchronisation ${status}: ${totals.fetched} récupérés, ${totals.inserted} ajoutés, ${totals.updated} mis à jour, ${totals.duplicates} doublons.`,
      );
      return result;
    } catch (error) {
      this.logger.error(`Synchronisation des actualités échouée: ${(error as Error).message}`);
      const finishedAt = new Date();
      const result: SyncResult = {
        ok: false,
        status: 'FAILED',
        trigger,
        startedAt: startedAt.toISOString(),
        finishedAt: finishedAt.toISOString(),
        durationMs: finishedAt.getTime() - startedAt.getTime(),
        providers: providerResults,
        totals: { fetched: 0, inserted: 0, updated: 0, duplicates: 0 },
        message: 'La synchronisation a échoué. Consultez les journaux du service.',
      };
      if (runId) await this.repository.finishSyncRun(runId, result).catch(() => undefined);
      return result;
    }
  }

  private failedResult(
    trigger: 'STARTUP' | 'SCHEDULED' | 'MANUAL',
    startedAt: Date,
    message: string,
  ): SyncResult {
    const finishedAt = new Date();
    return {
      ok: false,
      status: 'FAILED',
      trigger,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      providers: this.providers.map((provider) => ({
        provider: provider.name,
        configured: provider.configured,
        status: 'ERROR',
        fetched: 0,
        inserted: 0,
        updated: 0,
        duplicates: 0,
        errors: 0,
        message,
      })),
      totals: { fetched: 0, inserted: 0, updated: 0, duplicates: 0 },
      message,
    };
  }
}
