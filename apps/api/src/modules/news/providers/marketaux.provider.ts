import type { NewsProviderName, ProviderArticle } from '../types/news.types';
import {
  canonicalizeUrl,
  formatMarketauxDate,
  hashExternalId,
  safeExternalUrl,
  safeNumber,
  toIsoOrNull,
} from '../news.utils';
import { fetchJson } from './http';
import type { FetchLike, NewsProvider, ProviderFetchResult } from './news-provider.interface';

const MARKETAUX_URL = 'https://api.marketaux.com/v1/news/all';
const LOOKBACK_DAYS = 3;

/**
 * Marketaux supports a free-text search with `|` as OR and quotes for phrases.
 * XAUUSD is not assumed to be a supported entity symbol, so the provider uses
 * a keyword search instead of `symbols=XAUUSD`.
 */
const SEARCH_QUERY = [
  'gold',
  'XAUUSD',
  '"precious metals"',
  '"gold price"',
  '"central bank gold"',
  '"Federal Reserve"',
  'FOMC',
  'inflation',
  'CPI',
  'PCE',
  'NFP',
  '"nonfarm payrolls"',
  '"US dollar"',
  '"dollar index"',
  '"interest rates"',
  '"rate cut"',
  '"geopolitical risk"',
].join('|');

type MarketauxOptions = {
  apiKey?: string;
  timeoutMs: number;
  fetchImpl?: FetchLike;
  now?: () => number;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

export class MarketauxNewsProvider implements NewsProvider {
  readonly name: NewsProviderName = 'marketaux';
  readonly configured: boolean;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: FetchLike;
  private readonly now: () => number;

  constructor(options: MarketauxOptions) {
    this.apiKey = (options.apiKey ?? '').trim();
    this.configured = this.apiKey.length > 0;
    this.timeoutMs = options.timeoutMs;
    this.fetchImpl = options.fetchImpl ?? ((url, init) => globalThis.fetch(url, init as RequestInit) as never);
    this.now = options.now ?? Date.now;
  }

  async fetchNews(): Promise<ProviderFetchResult> {
    if (!this.configured) {
      return {
        provider: this.name,
        configured: false,
        status: 'SKIPPED',
        articles: [],
        message: 'MARKETAUX_API_KEY non configurée.',
      };
    }

    const publishedAfter = new Date(this.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
    const params = new URLSearchParams({
      api_token: this.apiKey,
      language: 'en',
      limit: '50',
      group_similar: 'true',
      published_after: formatMarketauxDate(publishedAfter),
      search: SEARCH_QUERY,
    });
    const result = await fetchJson(`${MARKETAUX_URL}?${params.toString()}`, {
      timeoutMs: this.timeoutMs,
      fetchImpl: this.fetchImpl,
    });

    if (result.error === 'TIMEOUT') {
      return { provider: this.name, configured: true, status: 'TIMEOUT', articles: [], message: 'Délai dépassé.' };
    }
    if (result.error === 'NETWORK') {
      return { provider: this.name, configured: true, status: 'ERROR', articles: [], message: 'Fournisseur injoignable.' };
    }
    if (result.error === 'INVALID_JSON') {
      return { provider: this.name, configured: true, status: 'INVALID_RESPONSE', articles: [], httpStatus: result.status };
    }
    if (result.status === 429) {
      return { provider: this.name, configured: true, status: 'RATE_LIMITED', articles: [], httpStatus: 429 };
    }
    if (result.status === 401 || result.status === 403) {
      return { provider: this.name, configured: true, status: 'ERROR', articles: [], httpStatus: result.status, message: 'Clé API refusée par Marketaux.' };
    }
    if (!result.ok) {
      return { provider: this.name, configured: true, status: 'ERROR', articles: [], httpStatus: result.status };
    }

    const payload = asRecord(result.data);
    const data = payload?.data;
    if (!Array.isArray(data)) {
      return { provider: this.name, configured: true, status: 'INVALID_RESPONSE', articles: [], httpStatus: result.status };
    }

    const articles: ProviderArticle[] = [];
    for (const raw of data) {
      const item = asRecord(raw);
      if (!item) continue;

      const title = asText(item.title);
      const publishedAt = toIsoOrNull(item.published_at);
      if (!title || !publishedAt) continue;

      const sourceUrl = safeExternalUrl(asText(item.url));
      const canonicalUrl = canonicalizeUrl(sourceUrl);
      const uuid = asText(item.uuid);
      const externalId = uuid ?? (canonicalUrl ? hashExternalId('url', canonicalUrl) : null);
      if (!externalId) continue;

      articles.push({
        provider: this.name,
        externalId,
        title,
        description: asText(item.description),
        summary: asText(item.snippet),
        sourceName: asText(item.source),
        sourceUrl,
        canonicalUrl,
        imageUrl: safeExternalUrl(asText(item.image_url)),
        language: asText(item.language),
        publishedAt,
        goldRelevance: safeNumber(item.relevance_score),
        rawMetadata: item,
      });
    }

    if (data.length > 0 && articles.length === 0) {
      return {
        provider: this.name,
        configured: true,
        status: 'INVALID_RESPONSE',
        articles: [],
        httpStatus: result.status,
        message: 'Réponse Marketaux sans article exploitable.',
      };
    }

    return {
      provider: this.name,
      configured: true,
      status: 'SUCCESS',
      articles,
      httpStatus: result.status,
      message: data.length > articles.length ? `${data.length - articles.length} article(s) ignoré(s) pour données incomplètes.` : undefined,
    };
  }
}
