import { Injectable } from '@nestjs/common';
import {
  AI_KEY_FACTOR_DIRECTIONS,
  type AiAnalysisExpectations,
  type AiAnalysisResponse,
  type AiArticleInput,
  type AiFetch,
  type AiFetchInit,
  type AiFetchResponse,
  type AiKeyFactor,
  type AiKeyFactorDirection,
} from './types/ai-analysis.types';
import {
  FUNDAMENTAL_GOLD_IMPACTS,
  FUNDAMENTAL_IMPACT_LEVELS,
  FUNDAMENTAL_SENTIMENTS,
  type FundamentalGoldImpact,
  type FundamentalImpactLevel,
  type FundamentalSentiment,
} from './types/fundamental-analysis.types';

const AI_ANALYSIS_PATH = '/api/v1/analyses/fundamental';
export const AI_DESCRIPTION_MAX_CHARS = 10000;
export const AI_SUMMARY_MAX_CHARS = 10000;

export function normalizeBoundedText(
  value: string | null | undefined,
  maxLength: number,
): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length <= maxLength) return trimmed;
  return trimmed.slice(0, maxLength);
}

export type AiAnalysisClientOptions = {
  serviceUrl?: string | null;
  token?: string | null;
  timeoutMs?: number;
  fetchImpl?: AiFetch;
};

export class AiAnalysisError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly httpStatus: number,
    readonly latencyMs: number,
  ) {
    super(message);
    this.name = 'AiAnalysisError';
  }
}

export function resolveAiTimeoutMs(raw: string | number | null | undefined): number {
  const seconds = Number.parseInt(String(raw ?? ''), 10);
  const safeSeconds = Number.isFinite(seconds) ? Math.min(600, Math.max(1, seconds)) : 120;
  return safeSeconds * 1000 + 5000;
}

const defaultFetch: AiFetch = (url, init) =>
  (globalThis as unknown as { fetch: (input: string, init: AiFetchInit) => Promise<AiFetchResponse> }).fetch(
    url,
    init,
  );

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function requiredText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') throw new Error('texte manquant');
  const text = value.trim();
  if (!text || text.length > maxLength) throw new Error('texte invalide');
  return text;
}

function readEnum<T extends string>(value: unknown, allowed: readonly T[]): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) throw new Error('valeur invalide');
  return value as T;
}

function readConfidence(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 100) {
    throw new Error('confiance invalide');
  }
  return value;
}

function readLatency(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) throw new Error('latence invalide');
  return value;
}

function readUsage(value: unknown): Record<string, unknown> | null {
  if (value == null) return null;
  if (!isRecord(value)) throw new Error('usage invalide');
  return value;
}

function readKeyFactors(value: unknown): AiKeyFactor[] {
  if (!Array.isArray(value) || value.length > 8) throw new Error('facteurs invalides');
  return value.map((item) => {
    if (!isRecord(item)) throw new Error('facteur invalide');
    return {
      name: requiredText(item.name, 120),
      direction: readEnum<AiKeyFactorDirection>(item.direction, AI_KEY_FACTOR_DIRECTIONS),
      explanation: requiredText(item.explanation, 1000),
    };
  });
}

function invalidResponse(latencyMs: number): AiAnalysisError {
  return new AiAnalysisError(
    'INVALID_RESPONSE',
    "Le service AI a retourné une réponse invalide.",
    502,
    latencyMs,
  );
}

export function validateAiAnalysisResponse(
  value: unknown,
  expectations: AiAnalysisExpectations,
  latencyMs: number,
): AiAnalysisResponse {
  try {
    if (!isRecord(value) || !isRecord(value.analysis)) throw new Error('réponse invalide');
    const analysis = value.analysis;
    const result: AiAnalysisResponse = {
      article_id: requiredText(value.article_id, 64),
      provider: requiredText(value.provider, 64),
      model: requiredText(value.model, 120),
      prompt_version: requiredText(value.prompt_version, 80),
      latency_ms: readLatency(value.latency_ms),
      usage: readUsage(value.usage),
      analysis: {
        sentiment: readEnum<FundamentalSentiment>(analysis.sentiment, FUNDAMENTAL_SENTIMENTS),
        gold_impact: readEnum<FundamentalGoldImpact>(analysis.gold_impact, FUNDAMENTAL_GOLD_IMPACTS),
        impact_level: readEnum<FundamentalImpactLevel>(analysis.impact_level, FUNDAMENTAL_IMPACT_LEVELS),
        confidence: readConfidence(analysis.confidence),
        confidence_explanation: requiredText(analysis.confidence_explanation, 2000),
        economic_explanation: requiredText(analysis.economic_explanation, 4000),
        uncertainty: requiredText(analysis.uncertainty, 2000),
        key_factors: readKeyFactors(analysis.key_factors),
      },
    };
    if (result.article_id !== expectations.articleId) throw new Error('article incohérent');
    if (result.model !== expectations.model) throw new Error('modèle incohérent');
    if (result.prompt_version !== expectations.promptVersion) throw new Error('version incohérente');
    return result;
  } catch {
    throw invalidResponse(latencyMs);
  }
}

function sanitizeErrorCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim().toUpperCase();
  return /^[A-Z0-9_]{1,48}$/.test(code) ? code : null;
}

function httpCodeForStatus(status: number): string {
  if (status === 401 || status === 403) return 'AUTH_ERROR';
  if (status === 404) return 'MODEL_NOT_FOUND';
  if (status === 408 || status === 504) return 'TIMEOUT';
  if (status === 422) return 'INVALID_REQUEST';
  if (status === 429) return 'RATE_LIMITED';
  if (status >= 500) return 'PROVIDER_ERROR';
  return 'AI_REQUEST_FAILED';
}

export function safeMessageForCode(code: string): string {
  switch (code) {
    case 'AI_NOT_CONFIGURED':
    case 'NOT_CONFIGURED':
      return "L'intégration AI n'est pas configurée.";
    case 'AUTH_ERROR':
    case 'AI_AUTH_ERROR':
      return "L'authentification interne du service AI a échoué.";
    case 'RATE_LIMITED':
      return 'Le service AI est temporairement limité.';
    case 'TIMEOUT':
      return "Le service AI n'a pas répondu dans le délai imparti.";
    case 'AI_UNAVAILABLE':
    case 'NETWORK_ERROR':
      return 'Le service AI est indisponible.';
    case 'MODEL_NOT_FOUND':
      return "Le modèle AI demandé n'est pas disponible.";
    case 'INVALID_MODEL_OUTPUT':
    case 'INVALID_RESPONSE':
    case 'EMPTY_RESPONSE':
      return 'Le service AI a retourné une analyse non conforme.';
    case 'INVALID_REQUEST':
      return "La requête transmise au service AI n'est pas valide.";
    case 'PROVIDER_ERROR':
      return "Le fournisseur AI a retourné une erreur.";
    case 'INTERNAL_ERROR':
      return 'Une erreur interne est survenue pendant l’analyse.';
    default:
      return "L'analyse AI a échoué.";
  }
}

export function analysisErrorHttpStatus(code: string): number {
  switch (code) {
    case 'AI_NOT_CONFIGURED':
    case 'NOT_CONFIGURED':
    case 'AI_UNAVAILABLE':
    case 'NETWORK_ERROR':
      return 503;
    case 'AUTH_ERROR':
    case 'AI_AUTH_ERROR':
      return 502;
    case 'RATE_LIMITED':
      return 429;
    case 'TIMEOUT':
      return 504;
    case 'INVALID_REQUEST':
      return 422;
    case 'INTERNAL_ERROR':
      return 500;
    default:
      return 502;
  }
}

@Injectable()
export class AiAnalysisClient {
  private readonly serviceUrl: string;
  private readonly token: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: AiFetch;

  constructor(options: AiAnalysisClientOptions = {}) {
    this.serviceUrl = String(options.serviceUrl ?? '').trim().replace(/\/+$/, '');
    this.token = String(options.token ?? '').trim();
    this.timeoutMs = options.timeoutMs ?? resolveAiTimeoutMs(process.env.GEMINI_TIMEOUT_SECONDS);
    this.fetchImpl = options.fetchImpl ?? defaultFetch;
  }

  get configured(): boolean {
    return Boolean(this.serviceUrl && this.token);
  }

  private endpoint(): string {
    if (!this.serviceUrl) {
      throw new AiAnalysisError(
        'AI_NOT_CONFIGURED',
        safeMessageForCode('AI_NOT_CONFIGURED'),
        503,
        0,
      );
    }
    try {
      const url = new URL(`${this.serviceUrl}${AI_ANALYSIS_PATH}`);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('protocole invalide');
      return url.toString();
    } catch {
      throw new AiAnalysisError(
        'AI_NOT_CONFIGURED',
        safeMessageForCode('AI_NOT_CONFIGURED'),
        503,
        0,
      );
    }
  }

  async analyze(
    article: AiArticleInput,
    expectations: AiAnalysisExpectations,
  ): Promise<AiAnalysisResponse> {
    const url = this.endpoint();
    if (!this.token) {
      throw new AiAnalysisError(
        'AI_NOT_CONFIGURED',
        safeMessageForCode('AI_NOT_CONFIGURED'),
        503,
        0,
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const startedAt = Date.now();

    try {
      const response = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'X-Internal-Token': this.token,
        },
        body: JSON.stringify({
          article_id: article.article_id,
          title: article.title,
          description: normalizeBoundedText(article.description, AI_DESCRIPTION_MAX_CHARS),
          summary: normalizeBoundedText(article.summary, AI_SUMMARY_MAX_CHARS),
          source_name: article.source_name,
          published_at: article.published_at,
          category: article.category,
        }),
        signal: controller.signal,
        redirect: 'error',
      });

      const elapsed = Date.now() - startedAt;
      let raw: string;
      try {
        raw = await response.text();
      } catch {
        throw new AiAnalysisError(
          'AI_UNAVAILABLE',
          safeMessageForCode('AI_UNAVAILABLE'),
          503,
          elapsed,
        );
      }

      let parsed: unknown = null;
      if (raw.trim()) {
        try {
          parsed = JSON.parse(raw);
        } catch {
          if (!response.ok) {
            const code = httpCodeForStatus(response.status);
            throw new AiAnalysisError(code, safeMessageForCode(code), response.status, elapsed);
          }
          throw invalidResponse(elapsed);
        }
      }

      if (!response.ok) {
        const bodyCode = isRecord(parsed) ? sanitizeErrorCode(parsed.error_code) : null;
        const code = bodyCode ?? httpCodeForStatus(response.status);
        throw new AiAnalysisError(code, safeMessageForCode(code), response.status, elapsed);
      }

      if (parsed == null) throw invalidResponse(elapsed);
      return validateAiAnalysisResponse(parsed, expectations, elapsed);
    } catch (error) {
      if (error instanceof AiAnalysisError) throw error;
      const elapsed = Date.now() - startedAt;
      if (controller.signal.aborted) {
        throw new AiAnalysisError('TIMEOUT', safeMessageForCode('TIMEOUT'), 504, elapsed);
      }
      throw new AiAnalysisError(
        'AI_UNAVAILABLE',
        safeMessageForCode('AI_UNAVAILABLE'),
        503,
        elapsed,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
