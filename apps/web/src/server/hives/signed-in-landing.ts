import { hiveHomePath, MY_HIVES_PATH } from "@/lib/hive-routes";
import { fetchMyProfile } from "@/lib/auth/profile";
import { hiveLastActivity } from "@/lib/hives/clients-home-queue";
import { isHiveDeletionPending } from "@/lib/hives/hive-deletion-state";
import { latestOpenedHive } from "@/lib/hives/latest-opened-hive";
import { requestCorrelationId } from "@/server/auth/action-support";
import type { AuthenticatedSession } from "@/server/supabase/server-client";

import { listHivesViaEdge } from "./hive-edge-gateway";
import { type HiveSummary, loadHiveOverview } from "./hive-summary";

/** Where a signed-in person goes from `/`: their latest hive, or the start screen when they have none. */
export async function signedInLandingPath(auth: Extract<AuthenticatedSession, { ok: true }>): Promise<string> {
  const { profile, error: profileError } = await fetchMyProfile(auth.client);
  if (profileError || !profile) {
    return `/welcome?next=${encodeURIComponent("/")}`;
  }

  try {
    const correlationId = await requestCorrelationId();
    const { hives } = await listHivesViaEdge(auth.client, correlationId);
    const live = hives.filter((hive) => !isHiveDeletionPending(hive));
    if (live.length === 0) return MY_HIVES_PATH;

    const summaries: Record<string, HiveSummary | undefined> = {};
    await Promise.all(
      live.map(async (hive) => {
        try {
          const overview = await loadHiveOverview(auth.client, { hiveId: hive.id, correlationId });
          summaries[hive.id] = overview.summary;
        } catch {
          summaries[hive.id] = undefined;
        }
      }),
    );

    const latest = latestOpenedHive(live, (hive) => hiveLastActivity(hive, summaries[hive.id]));
    return latest ? hiveHomePath(latest.id) : MY_HIVES_PATH;
  } catch {
    return MY_HIVES_PATH;
  }
}
