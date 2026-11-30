/** Cap on an artificial pause. A page that is already ready is not held. */
export const OPENING_HIVE_MAX_HOLD_MS = 1200;

export const OPENING_COOKIE = "hive.opening";

/**
 * How long to keep "Opening your hive…" after the next page can paint.
 * Zero when that page is ready. Otherwise at most 1.2 seconds.
 */
export function openingHoldMs(pageReady: boolean): number {
  return pageReady ? 0 : OPENING_HIVE_MAX_HOLD_MS;
}
