import { createHash } from 'node:crypto';
import type { ClassifiedArticle } from './types/news.types';

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
  'ref',
  'ref_src',
]);

export function canonicalizeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_PARAMS.has(key.toLowerCase())) url.searchParams.delete(key);
    }
    url.protocol = 'https:';
    url.host = url.host.toLowerCase().replace(/^www\./, '');
    let value = url.toString();
    if (value.endsWith('/')) value = value.slice(0, -1);
    return value;
  } catch {
    return null;
  }
}

export function safeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function toIsoOrNull(value: unknown): string | null {
  if (!(value instanceof Date) && typeof value !== 'string' && typeof value !== 'number') return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function hashExternalId(prefix: string, value: string): string {
  const digest = createHash('sha256').update(value).digest('hex').slice(0, 32);
  return `${prefix}:${digest}`;
}

export function readIntEnv(name: string, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(String(process.env[name] ?? ''), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function formatMarketauxDate(date: Date): string {
  return date.toISOString().slice(0, 19);
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export function dedupeArticles(articles: ClassifiedArticle[]): { unique: ClassifiedArticle[]; duplicates: number } {
  const seenIds = new Set<string>();
  const seenCanonical = new Set<string>();
  const unique: ClassifiedArticle[] = [];
  let duplicates = 0;

  for (const article of articles) {
    const idKey = `${article.provider}:${article.externalId}`;
    if (seenIds.has(idKey)) {
      duplicates += 1;
      continue;
    }
    if (article.canonicalUrl && seenCanonical.has(article.canonicalUrl)) {
      duplicates += 1;
      continue;
    }
    seenIds.add(idKey);
    if (article.canonicalUrl) seenCanonical.add(article.canonicalUrl);
    unique.push(article);
  }

  return { unique, duplicates };
}

export function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505';
}

export function uniqueViolationConstraint(error: unknown): string | null {
  if (!isUniqueViolation(error)) return null;
  const constraint = (error as { constraint?: string }).constraint;
  return constraint ?? null;
}

export function safeNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}
