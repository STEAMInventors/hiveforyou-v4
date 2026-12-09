"use server";

import type { Feature } from "@hiveforyou/contracts";
import { isFeature } from "@hiveforyou/contracts";

import { requireAuthenticatedUser } from "@/server/supabase/server-client";

import { entitlement } from "./entitlement";

/** Client seam for actions that happen in the browser, such as Print or save as PDF. */
export async function checkEntitlementAction(feature: string): Promise<{ allowed: boolean }> {
  if (!isFeature(feature)) return { allowed: true };
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return { allowed: true };
  return entitlement({ id: auth.userId }, feature as Feature);
}
