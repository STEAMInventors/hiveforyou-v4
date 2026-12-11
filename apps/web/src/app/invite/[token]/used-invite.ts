import type { InvitationLookup } from "@hiveforyou/contracts";

/** A used link opens the hive only when lookup says this viewer accepted it. */
export function usedInviteOpensHive(
  lookup: Pick<InvitationLookup, "status" | "acceptedByViewer" | "role" | "hiveId">,
): boolean {
  return lookup.status === "used" && lookup.acceptedByViewer === true && Boolean(lookup.role) && Boolean(lookup.hiveId);
}
