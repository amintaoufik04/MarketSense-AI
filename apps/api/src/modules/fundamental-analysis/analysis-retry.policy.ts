export const RETRYABLE_ANALYSIS_ERROR_CODES = [
  'TIMEOUT',
  'RATE_LIMITED',
  'PROVIDER_ERROR',
  'AI_SERVICE_UNAVAILABLE',
  'AI_UNAVAILABLE',
  'NETWORK_ERROR',
  'ABANDONED',
] as const;

export const PERMANENT_ANALYSIS_ERROR_CODES = [
  'AUTH_ERROR',
  'MODEL_NOT_FOUND',
  'INVALID_REQUEST',
  'NOT_CONFIGURED',
  'AI_NOT_CONFIGURED',
  'INVALID_RESPONSE',
  'INVALID_MODEL_OUTPUT',
  'EMPTY_RESPONSE',
  'INTERNAL_ERROR',
] as const;

const retryable = new Set<string>(RETRYABLE_ANALYSIS_ERROR_CODES);

export function isRetryableAnalysisError(code: string): boolean {
  return retryable.has(code);
}

export type RetryDelayInput = {
  errorCode: string;
  attemptCount: number;
  maxAttempts: number;
  now?: Date;
  baseDelayMs?: number;
  maxDelayMs?: number;
};

export function computeRetryAt(input: RetryDelayInput): string | null {
  if (!isRetryableAnalysisError(input.errorCode)) return null;
  if (input.attemptCount >= input.maxAttempts) return null;

  const baseDelayMs = input.baseDelayMs ?? 60_000;
  const maxDelayMs = input.maxDelayMs ?? 30 * 60_000;
  const exponent = Math.max(0, Math.min(10, input.attemptCount - 1));
  const delayMs = Math.min(maxDelayMs, baseDelayMs * 2 ** exponent);
  const now = input.now ?? new Date();
  return new Date(now.getTime() + delayMs).toISOString();
}
