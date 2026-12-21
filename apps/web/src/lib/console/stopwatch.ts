/** A stopwatch left running over lunch is not a measurement. */
export const STOPWATCH_LIMIT_MS = 3 * 60 * 60_000;

/**
 * The plain stopwatch for a case worked away from Avanti: from start to stop, no pauses, since
 * nothing on screen says when that work goes on. Minutes rounded, at least one; null when the
 * stopwatch ran too long to be believed or its start is not a time.
 */
export function stopwatchMinutes(startedAt: number, now: number): number | null {
  const elapsed = now - startedAt;
  if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > STOPWATCH_LIMIT_MS) return null;
  return Math.max(1, Math.round(elapsed / 60_000));
}
