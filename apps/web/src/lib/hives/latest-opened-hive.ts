import type { Hive } from "@hiveforyou/contracts";

import { isHiveDeletionPending } from "./hive-deletion-state";

/**
 * The hive the person opened most recently, using the same last-activity instant
 * the hive list uses (`hiveLastActivity`: updated time, or a later accepted study).
 */
export function latestOpenedHive<T extends Pick<Hive, "id" | "deletingAt">>(
  hives: readonly T[],
  activityAt: (hive: T) => string,
): T | null {
  const open = hives.filter((hive) => !isHiveDeletionPending(hive));
  let best: T | null = null;
  let bestTime = Number.NEGATIVE_INFINITY;
  for (const hive of open) {
    const time = Date.parse(activityAt(hive));
    const value = Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY;
    if (!best || value > bestTime) {
      best = hive;
      bestTime = value;
    }
  }
  return best;
}
