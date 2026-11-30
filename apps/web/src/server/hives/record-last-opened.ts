"use server";

import { isValidUuid } from "@hiveforyou/contracts";

import { createServerSupabaseClient } from "@/server/supabase/server-client";

/** Writes the marker when a hive page opens. The database has no trigger for this. */
export async function recordLastOpenedHive(hiveId: string): Promise<void> {
  if (!isValidUuid(hiveId)) return;
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return;
  await supabase.rpc("record_last_opened_hive", { p_hive_id: hiveId });
}
