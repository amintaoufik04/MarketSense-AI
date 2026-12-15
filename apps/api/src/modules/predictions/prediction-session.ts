/**
 * Trading session windows for XAUUSD fundamental predictions.
 *
 * Everything is expressed in UTC. A window is defined by the hour it opens and
 * the hour it closes on the UTC calendar day of the reference date. The data
 * cutoff for a session is its opening time on that UTC day: this is the anchor
 * used by the engine to prevent look-ahead bias.
 */

import type { PredictionSession } from './types/prediction.types';

export type SessionWindowDefinition = {
  session: PredictionSession;
  startHourUtc: number;
  endHourUtc: number;
};

export type ResolvedSessionWindow = {
  session: PredictionSession;
  /** ISO timestamp of the opening of the session (also the data cutoff). */
  windowStart: string;
  /** ISO timestamp of the closing of the session. */
  windowEnd: string;
  /** ISO timestamp before which every input analysis must have been produced. */
  dataCutoffAt: string;
};

export const SESSION_WINDOW_ORDER: readonly PredictionSession[] = [
  'ASIAN',
  'LONDON',
  'NEW_YORK',
];

export const DEFAULT_SESSION_WINDOWS: Record<PredictionSession, SessionWindowDefinition> = {
  ASIAN: { session: 'ASIAN', startHourUtc: 0, endHourUtc: 9 },
  LONDON: { session: 'LONDON', startHourUtc: 8, endHourUtc: 17 },
  NEW_YORK: { session: 'NEW_YORK', startHourUtc: 13, endHourUtc: 22 },
};

const MS_PER_HOUR = 3_600_000;

function toUtcMillis(value: Date | string): number {
  const millis = value instanceof Date ? value.getTime() : Date.parse(value);
  if (!Number.isFinite(millis)) {
    throw new TypeError('referenceDate must be a valid Date or ISO-8601 string');
  }
  return millis;
}

export function resolveSessionWindow(
  session: PredictionSession,
  referenceDate: Date | string,
  definition: SessionWindowDefinition = DEFAULT_SESSION_WINDOWS[session],
): ResolvedSessionWindow {
  const reference = new Date(toUtcMillis(referenceDate));
  const dayStartMs = Date.UTC(
    reference.getUTCFullYear(),
    reference.getUTCMonth(),
    reference.getUTCDate(),
  );

  const startMs = dayStartMs + definition.startHourUtc * MS_PER_HOUR;
  let endMs = dayStartMs + definition.endHourUtc * MS_PER_HOUR;
  if (endMs <= startMs) {
    endMs += 24 * MS_PER_HOUR;
  }

  return {
    session,
    windowStart: new Date(startMs).toISOString(),
    windowEnd: new Date(endMs).toISOString(),
    dataCutoffAt: new Date(startMs).toISOString(),
  };
}

export function resolveAllSessionWindows(
  referenceDate: Date | string,
  definitions: Record<PredictionSession, SessionWindowDefinition> = DEFAULT_SESSION_WINDOWS,
): ResolvedSessionWindow[] {
  return SESSION_WINDOW_ORDER.map((session) =>
    resolveSessionWindow(session, referenceDate, definitions[session]),
  );
}
