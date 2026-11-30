import { hiveHomePath, MY_HIVES_PATH } from "@/lib/hive-routes";
import { fetchMyProfile } from "@/lib/auth/profile";
import { isHiveDeletionPending } from "@/lib/hives/hive-deletion-state";
import { requestCorrelationId } from "@/server/auth/action-support";
import { loadFirm } from "@/server/firm/load-firm";
import { landingPathForPracticeAreas } from "@/server/examples/catalog-examples";
import type { AuthenticatedSession } from "@/server/supabase/server-client";

import { listHivesViaEdge } from "./hive-edge-gateway";

/** Where a signed-in person goes from `/`: the hive they opened last, or the start screen when they have none. */
export async function signedInLandingPath(auth: Extract<AuthenticatedSession, { ok: true }>): Promise<string> {
  const { profile, error: profileError } = await fetchMyProfile(auth.client);
  if (profileError || !profile) {
    return MY_HIVES_PATH;
  }

  try {
    const correlationId = await requestCorrelationId();
    const { hives } = await listHivesViaEdge(auth.client, correlationId);
    const live = hives.filter((hive) => !isHiveDeletionPending(hive));
    if (live.length === 0) {
      if (profile.startingView === "clients") {
        const firm = await loadFirm(auth.client);
        return landingPathForPracticeAreas(firm?.firm?.practiceAreas ?? []);
      }
      return MY_HIVES_PATH;
    }

    const marked = profile.lastOpenedHiveId
      ? live.find((hive) => hive.id === profile.lastOpenedHiveId)
      : undefined;
    if (marked) return hiveHomePath(marked.id);

    const latest = [...live].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
    return latest ? hiveHomePath(latest.id) : MY_HIVES_PATH;
  } catch {
    return MY_HIVES_PATH;
  }
}
