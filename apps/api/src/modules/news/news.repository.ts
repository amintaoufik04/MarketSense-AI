import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../database/migration.service';
import { escapeLike } from './news.utils';
import {
  NEWS_CATEGORIES,
  NEWS_GOLD_IMPACTS,
  NEWS_IMPACT_LEVELS,
  NEWS_SENTIMENTS,
  type ClassifiedArticle,
  type GoldImpact,
  type ImpactLevel,
  type NewsArticleRecord,
  type NewsCategory,
  type NewsFilters,
  type NewsSentiment,
  type NewsStats,
  type NewsSyncStatus,
  type NewsSyncTrigger,
  type ProviderRunResult,
  type SyncResult,
  type SyncRunRow,
} from './types/news.types';

export type Queryable = Pick<Pool, 'query'>;

const PUBLIC_COLUMNS = `
  id, provider, external_id AS "externalId", title, description, summary,
  source_name AS "sourceName", source_url AS "sourceUrl", image_url AS "imageUrl",
  language, published_at AS "publishedAt", category, sentiment,
  gold_relevance AS "goldRelevance", gold_impact AS "goldImpact",
  impact_level AS "impactLevel", first_seen_at AS "firstSeenAt",
  last_seen_at AS "lastSeenAt", created_at AS "createdAt", updated_at AS "updatedAt"
`;

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return new Date(String(value)).toISOString();
}

function isoOrNull(value: unknown): string | null {
  return value == null ? null : iso(value);
}

function mapArticle(row: Record<string, unknown>): NewsArticleRecord {
  return {
    id: String(row.id),
    provider: row.provider as NewsArticleRecord['provider'],
    externalId: String(row.externalId),
    title: String(row.title),
    description: (row.description as string | null) ?? null,
    summary: (row.summary as string | null) ?? null,
    sourceName: (row.sourceName as string | null) ?? null,
    sourceUrl: (row.sourceUrl as string | null) ?? null,
    canonicalUrl: null,
    imageUrl: (row.imageUrl as string | null) ?? null,
    language: (row.language as string | null) ?? null,
    publishedAt: iso(row.publishedAt),
    category: row.category as NewsCategory,
    sentiment: row.sentiment as NewsSentiment,
    goldRelevance: row.goldRelevance == null ? null : Number(row.goldRelevance),
    goldImpact: row.goldImpact as GoldImpact,
    impactLevel: row.impactLevel as ImpactLevel,
    rawMetadata: {},
    firstSeenAt: iso(row.firstSeenAt),
    lastSeenAt: iso(row.lastSeenAt),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

function mapSyncRun(row: Record<string, unknown>): SyncRunRow {
  return {
    id: String(row.id),
    triggerSource: row.triggerSource as NewsSyncTrigger,
    status: row.status as NewsSyncStatus,
    startedAt: new Date(row.startedAt as string | Date),
    finishedAt: row.finishedAt ? new Date(row.finishedAt as string | Date) : null,
    durationMs: row.durationMs == null ? null : Number(row.durationMs),
    providers: Array.isArray(row.providers) ? (row.providers as ProviderRunResult[]) : [],
    articlesFetched: Number(row.articlesFetched ?? 0),
    articlesInserted: Number(row.articlesInserted ?? 0),
    articlesUpdated: Number(row.articlesUpdated ?? 0),
    duplicatesSkipped: Number(row.duplicatesSkipped ?? 0),
    errorMessage: (row.errorMessage as string | null) ?? null,
  };
}

@Injectable()
export class NewsRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  private db(executor?: Queryable): Queryable {
    return executor ?? this.pool;
  }

  async list(filters: NewsFilters, executor?: Queryable): Promise<{ rows: NewsArticleRecord[]; total: number }> {
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    if (filters.search) {
      const placeholder = add(`%${escapeLike(filters.search)}%`);
      where.push(
        `(title ILIKE ${placeholder} OR description ILIKE ${placeholder} OR summary ILIKE ${placeholder} OR source_name ILIKE ${placeholder})`,
      );
    }
    if (filters.category) where.push(`category = ${add(filters.category)}`);
    if (filters.sentiment) where.push(`sentiment = ${add(filters.sentiment)}`);
    if (filters.goldImpact) where.push(`gold_impact = ${add(filters.goldImpact)}`);
    if (filters.impactLevel) where.push(`impact_level = ${add(filters.impactLevel)}`);
    if (filters.from) where.push(`published_at >= ${add(filters.from)}::timestamptz`);
    if (filters.to) where.push(`published_at <= ${add(filters.to)}::timestamptz`);

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const order = filters.sort === 'published_asc' ? 'ASC' : 'DESC';
    const limit = add(filters.pageSize);
    const offset = add((filters.page - 1) * filters.pageSize);

    const countSql = `SELECT COUNT(*)::int AS total FROM news_articles ${whereSql}`;
    const listSql = `
      SELECT ${PUBLIC_COLUMNS}
      FROM news_articles
      ${whereSql}
      ORDER BY published_at ${order}, id ${order}
      LIMIT ${limit} OFFSET ${offset}
    `;

    const db = this.db(executor);
    const countResult = await db.query(countSql, params.slice(0, params.length - 2));
    const listResult = await db.query(listSql, params);

    return {
      rows: (listResult.rows as Record<string, unknown>[]).map(mapArticle),
      total: Number((countResult.rows[0] as { total?: number } | undefined)?.total ?? 0),
    };
  }

  async findById(id: string, executor?: Queryable): Promise<NewsArticleRecord | null> {
    const result = await this.db(executor).query(
      `SELECT ${PUBLIC_COLUMNS} FROM news_articles WHERE id = $1`,
      [id],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapArticle(row) : null;
  }

  async stats(executor?: Queryable): Promise<NewsStats> {
    const db = this.db(executor);
    const summary = await db.query(
      `SELECT COUNT(*)::int AS total, MAX(published_at) AS "latestPublishedAt" FROM news_articles`,
    );
    const categories = await db.query(
      `SELECT category AS key, COUNT(*)::int AS count FROM news_articles GROUP BY category`,
    );
    const sentiments = await db.query(
      `SELECT sentiment AS key, COUNT(*)::int AS count FROM news_articles GROUP BY sentiment`,
    );
    const goldImpacts = await db.query(
      `SELECT gold_impact AS key, COUNT(*)::int AS count FROM news_articles GROUP BY gold_impact`,
    );
    const impactLevels = await db.query(
      `SELECT impact_level AS key, COUNT(*)::int AS count FROM news_articles GROUP BY impact_level`,
    );
    const providers = await db.query(
      `SELECT provider AS key, COUNT(*)::int AS count FROM news_articles GROUP BY provider`,
    );

    const byCategory = Object.fromEntries(NEWS_CATEGORIES.map((key) => [key, 0])) as Record<NewsCategory, number>;
    const bySentiment = Object.fromEntries(NEWS_SENTIMENTS.map((key) => [key, 0])) as Record<NewsSentiment, number>;
    const byGoldImpact = Object.fromEntries(NEWS_GOLD_IMPACTS.map((key) => [key, 0])) as Record<GoldImpact, number>;
    const byImpactLevel = Object.fromEntries(NEWS_IMPACT_LEVELS.map((key) => [key, 0])) as Record<ImpactLevel, number>;
    const byProvider: Record<string, number> = {};

    for (const row of categories.rows as { key: string; count: number }[]) byCategory[row.key as NewsCategory] = Number(row.count);
    for (const row of sentiments.rows as { key: string; count: number }[]) bySentiment[row.key as NewsSentiment] = Number(row.count);
    for (const row of goldImpacts.rows as { key: string; count: number }[]) byGoldImpact[row.key as GoldImpact] = Number(row.count);
    for (const row of impactLevels.rows as { key: string; count: number }[]) byImpactLevel[row.key as ImpactLevel] = Number(row.count);
    for (const row of providers.rows as { key: string; count: number }[]) byProvider[row.key] = Number(row.count);

    const first = summary.rows[0] as { total?: number; latestPublishedAt?: string | Date | null } | undefined;
    return {
      total: Number(first?.total ?? 0),
      byCategory,
      bySentiment,
      byGoldImpact,
      byImpactLevel,
      latestPublishedAt: isoOrNull(first?.latestPublishedAt),
      byProvider,
    };
  }

  async getProviderCounts(executor?: Queryable): Promise<Record<string, number>> {
    const result = await this.db(executor).query(
      `SELECT provider AS key, COUNT(*)::int AS count FROM news_articles GROUP BY provider`,
    );
    const counts: Record<string, number> = {};
    for (const row of result.rows as { key: string; count: number }[]) counts[row.key] = Number(row.count);
    return counts;
  }

  async findExistingCanonical(
    urls: string[],
    executor?: Queryable,
  ): Promise<{ provider: string; externalId: string; canonicalUrl: string }[]> {
    if (urls.length === 0) return [];
    const result = await this.db(executor).query(
      `SELECT provider, external_id AS "externalId", canonical_url AS "canonicalUrl"
       FROM news_articles
       WHERE canonical_url = ANY($1::text[])`,
      [urls],
    );
    return result.rows as { provider: string; externalId: string; canonicalUrl: string }[];
  }

  async touchCanonical(urls: string[], executor?: Queryable): Promise<number> {
    if (urls.length === 0) return 0;
    const result = await this.db(executor).query(
      `UPDATE news_articles SET last_seen_at = NOW() WHERE canonical_url = ANY($1::text[])`,
      [urls],
    );
    return result.rowCount ?? 0;
  }

  async upsertArticle(article: ClassifiedArticle, executor?: Queryable): Promise<{ inserted: boolean; id: string | null }> {
    const db = this.db(executor);
    const result = await db.query(
      `INSERT INTO news_articles (
         provider, external_id, title, description, summary, source_name, source_url, canonical_url,
         image_url, language, published_at, category, sentiment, gold_relevance, gold_impact,
         impact_level, raw_metadata
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz, $12, $13, $14, $15, $16, $17::jsonb
       )
       ON CONFLICT (provider, external_id) DO UPDATE SET
         title = EXCLUDED.title,
         description = EXCLUDED.description,
         summary = EXCLUDED.summary,
         source_name = EXCLUDED.source_name,
         source_url = EXCLUDED.source_url,
         canonical_url = EXCLUDED.canonical_url,
         image_url = EXCLUDED.image_url,
         language = EXCLUDED.language,
         published_at = EXCLUDED.published_at,
         category = EXCLUDED.category,
         sentiment = EXCLUDED.sentiment,
         gold_relevance = EXCLUDED.gold_relevance,
         gold_impact = EXCLUDED.gold_impact,
         impact_level = EXCLUDED.impact_level,
         raw_metadata = EXCLUDED.raw_metadata,
         last_seen_at = NOW(),
         updated_at = NOW()
       RETURNING id, (xmax = 0) AS inserted`,
      [
        article.provider,
        article.externalId,
        article.title,
        article.description,
        article.summary,
        article.sourceName,
        article.sourceUrl,
        article.canonicalUrl,
        article.imageUrl,
        article.language,
        article.publishedAt,
        article.category,
        article.sentiment,
        article.goldRelevance,
        article.goldImpact,
        article.impactLevel,
        JSON.stringify(article.rawMetadata ?? {}),
      ],
    );
    const row = result.rows[0] as { inserted?: boolean; id?: string } | undefined;
    const inserted = Boolean(row?.inserted);
    const id = row?.id ? String(row.id) : null;

    // State-based handoff for automatic analysis: create a PENDING row only for
    // newly inserted articles (never backfill existing historical rows).
    if (inserted && id) {
      const model = String(process.env.GEMINI_MODEL ?? '').trim();
      if (model) {
        await db
          .query(
            `INSERT INTO fundamental_analyses (
               news_article_id, status, model, provider, prompt_version, next_attempt_at,
               created_at, updated_at
             ) VALUES ($1, 'PENDING', $2, 'gemini', 'fundamental-v1', NULL, clock_timestamp(), clock_timestamp())
             ON CONFLICT (news_article_id, prompt_version, model) DO NOTHING`,
            [id, model],
          )
          .catch(() => undefined);
      }
    }

    return { inserted, id };
  }

  async startSyncRun(
    triggerSource: NewsSyncTrigger,
    providerNames: string[],
    triggeredBy?: string | null,
    executor?: Queryable,
  ): Promise<string> {
    const providers = JSON.stringify(providerNames.map((provider) => ({ provider, status: 'RUNNING' })));
    const result = await this.db(executor).query(
      `INSERT INTO news_sync_runs (trigger_source, status, providers, triggered_by, started_at)
       VALUES ($1, 'RUNNING', $2::jsonb, $3, clock_timestamp())
       RETURNING id`,
      [triggerSource, providers, triggeredBy ?? null],
    );
    return String((result.rows[0] as { id: string }).id);
  }

  async finishSyncRun(id: string, result: SyncResult, executor?: Queryable): Promise<void> {
    await this.db(executor).query(
      `UPDATE news_sync_runs SET
         status = $2,
         finished_at = $3::timestamptz,
         duration_ms = $4,
         providers = $5::jsonb,
         articles_fetched = $6,
         articles_inserted = $7,
         articles_updated = $8,
         duplicates_skipped = $9,
         error_message = $10
       WHERE id = $1`,
      [
        id,
        result.status,
        result.finishedAt,
        result.durationMs,
        JSON.stringify(result.providers),
        result.totals.fetched,
        result.totals.inserted,
        result.totals.updated,
        result.totals.duplicates,
        result.status === 'SUCCESS' ? null : result.message,
      ],
    );
  }

  async getLatestRun(executor?: Queryable): Promise<SyncRunRow | null> {
    const result = await this.db(executor).query(
      `SELECT id, trigger_source AS "triggerSource", status, started_at AS "startedAt",
              finished_at AS "finishedAt", duration_ms AS "durationMs", providers,
              articles_fetched AS "articlesFetched", articles_inserted AS "articlesInserted",
              articles_updated AS "articlesUpdated", duplicates_skipped AS "duplicatesSkipped",
              error_message AS "errorMessage"
       FROM news_sync_runs
       ORDER BY started_at DESC
       LIMIT 1`,
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapSyncRun(row) : null;
  }

  async getLatestSuccessRun(executor?: Queryable): Promise<SyncRunRow | null> {
    const result = await this.db(executor).query(
      `SELECT id, trigger_source AS "triggerSource", status, started_at AS "startedAt",
              finished_at AS "finishedAt", duration_ms AS "durationMs", providers,
              articles_fetched AS "articlesFetched", articles_inserted AS "articlesInserted",
              articles_updated AS "articlesUpdated", duplicates_skipped AS "duplicatesSkipped",
              error_message AS "errorMessage"
       FROM news_sync_runs
       WHERE status = 'SUCCESS'
       ORDER BY started_at DESC
       LIMIT 1`,
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapSyncRun(row) : null;
  }

  async getProviderSuccessTimes(executor?: Queryable): Promise<Record<string, string>> {
    const result = await this.db(executor).query(
      `SELECT item->>'provider' AS provider, MAX(started_at) AS "lastSuccessAt"
       FROM news_sync_runs, jsonb_array_elements(providers) AS item
       WHERE item->>'status' = 'SUCCESS'
       GROUP BY item->>'provider'`,
    );
    const map: Record<string, string> = {};
    for (const row of result.rows as { provider: string; lastSuccessAt: string | Date }[]) {
      map[row.provider] = iso(row.lastSuccessAt);
    }
    return map;
  }
}
