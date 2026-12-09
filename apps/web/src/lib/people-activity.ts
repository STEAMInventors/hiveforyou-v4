/** One thing a person did in this hive. `text` matches the Audit trail verb phrase. */
export type PersonActivityKind =
  | "document_added"
  | "intent_saved"
  | "message"
  | "request"
  | "request_update"
  | "team_note";

export type PersonActivityItem = {
  at: string;
  actorUserId: string;
  kind: PersonActivityKind;
  text: string;
  /** Request title, shown in the same weight as the prototype sample. */
  emphasis?: string;
};

const MON_D = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

function sameUser(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

/**
 * Newest first, only `userId`, team notes only when the viewer is on the professional team.
 * Never returns another person's events.
 */
export function personActivity(
  events: readonly PersonActivityItem[],
  userId: string,
  options: { limit: number; includeTeamNotes: boolean },
): PersonActivityItem[] {
  const limit = Math.max(0, options.limit);
  return events
    .filter((event) => sameUser(event.actorUserId, userId))
    .filter((event) => options.includeTeamNotes || event.kind !== "team_note")
    .filter((event) => Number.isFinite(Date.parse(event.at)))
    .sort((left, right) => Date.parse(right.at) - Date.parse(left.at))
    .slice(0, limit);
}

export function activitySentence(item: Pick<PersonActivityItem, "text" | "emphasis">): string {
  const phrase = item.emphasis ? `${item.text} ${item.emphasis}` : item.text;
  if (!phrase) return phrase;
  return phrase.charAt(0).toUpperCase() + phrase.slice(1);
}

/**
 * Activity as the viewer reads it. The actor is "You" when that person is the viewer.
 * `emphasis` stays separate so a request title can keep its weight.
 */
export function activityLead(
  item: Pick<PersonActivityItem, "actorUserId" | "kind" | "text" | "emphasis">,
  viewerId: string | null | undefined,
): { lead: string; emphasis?: string } {
  const viewer = viewerId?.trim().toLowerCase() ?? "";
  const you = viewer !== "" && item.actorUserId.toLowerCase() === viewer;
  if (you && item.text === "sent you a message") return { lead: "You sent a message" };
  if (you && item.text === "asked you for") return { lead: "You asked for", emphasis: item.emphasis };
  if (you) {
    const body = item.emphasis ? `${item.text} ${item.emphasis}` : item.text;
    const sentence = body.charAt(0).toLowerCase() + body.slice(1);
    return { lead: `You ${sentence}` };
  }
  if (item.text === "asked you for") return { lead: "Asked you for", emphasis: item.emphasis };
  return { lead: activitySentence({ text: item.text, emphasis: item.emphasis }) };
}

export function monD(iso: string | null | undefined, now = new Date()): string | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return null;
  const date = new Date(parsed);
  if (date.getFullYear() === now.getFullYear()) return MON_D.format(date);
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(date);
}

/** "today" / "yesterday" / "Mon D" for the Active line. */
export function activeWhen(iso: string | null | undefined, now = new Date()): string | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return null;
  const date = new Date(parsed);
  const start = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((start(now) - start(date)) / 86_400_000);
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  return monD(iso, now);
}

export function hiveSubjectFirstName(hiveName: string): string | null {
  const match = hiveName.trim().match(/^([^']+)'s\b/);
  const name = match?.[1]?.trim() ?? "";
  if (!name) return null;
  return name.split(/\s+/)[0] || null;
}

/** "Maya's" or "this hive's", for "all of … papers". */
export function hiveSubjectPossessive(hiveName: string): string {
  const first = hiveSubjectFirstName(hiveName);
  return first ? `${first}'s` : "this hive's";
}

export function personFirst(name: string): string {
  const token = name.trim().split(/\s+/)[0] ?? "";
  return token || name.trim();
}

export function initialsFrom(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  if (trimmed.includes("@")) {
    const local = trimmed.split("@")[0] ?? "";
    const bits = local.split(/[.\-_+]/).filter(Boolean);
    if (bits.length >= 2) return `${bits[0]?.[0] ?? ""}${bits[1]?.[0] ?? ""}`.toUpperCase();
    return local.slice(0, 2).toUpperCase() || "?";
  }
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return (parts[0] ?? "").slice(0, 2).toUpperCase();
  return `${parts[0]?.[0] ?? ""}${parts[parts.length - 1]?.[0] ?? ""}`.toUpperCase();
}
