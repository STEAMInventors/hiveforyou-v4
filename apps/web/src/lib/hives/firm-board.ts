import type { Hive } from "@hiveforyou/contracts";

/** Firm staff see the three-pane board on a client hive. Own hives, and the client, keep the FL-4 board. */
export function showsFirmThreePane(hive: Hive): boolean {
  return hive.kind === "client" && Boolean(hive.firmId) && hive.membershipRole !== "client";
}

/** First word of a display name. Null, undefined, and blank input return null. */
export function personFirstName(name: string | null | undefined): string | null {
  const trimmed = name?.trim() ?? "";
  if (!trimmed) return null;
  const token = trimmed.split(/\s+/)[0];
  return token || null;
}
