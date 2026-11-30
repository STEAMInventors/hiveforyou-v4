import type { SupabaseClient } from "@supabase/supabase-js";

import { fetchMyProfile } from "./profile";
import { safeNextPath } from "./redirects";

export async function resolvePostSignInPath(
  supabase: SupabaseClient,
  next: string,
  options?: { startClients?: boolean },
): Promise<string> {
  const safeNext = safeNextPath(next, "/hives");
  const { profile, error } = await fetchMyProfile(supabase);
  if (error) {
    return safeNext;
  }
  if (options?.startClients && profile?.startingView !== "clients") {
    return `/setup?next=${encodeURIComponent(safeNext)}`;
  }
  if (!profile) {
    return safeNext;
  }
  return safeNext;
}