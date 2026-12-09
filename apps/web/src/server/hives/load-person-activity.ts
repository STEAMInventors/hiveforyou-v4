import type { SupabaseClient } from "@supabase/supabase-js";

import { personActivity, type PersonActivityItem } from "@/lib/people-activity";
import { loadHiveConversation } from "@/server/hives/hive-conversation";

type Row = Record<string, unknown>;

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function rows(data: unknown): Row[] {
  if (!Array.isArray(data)) return [];
  return data.filter((row): row is Row => !!row && typeof row === "object");
}

async function selectRows(
  client: SupabaseClient,
  table: string,
  columns: string,
  hiveColumn: string,
  hiveId: string,
): Promise<Row[]> {
  try {
    const { data, error } = await client.schema("hive").from(table).select(columns).eq(hiveColumn, hiveId);
    if (error) return [];
    return rows(data);
  } catch {
    return [];
  }
}

/** Every attributable event in the hive. Team-note rows are omitted unless the viewer is on that team. */
export async function loadHiveActivityEvents(
  client: SupabaseClient,
  hiveId: string,
  includeTeamNotes: boolean,
): Promise<PersonActivityItem[]> {
  const events: PersonActivityItem[] = [];

  const documents = await selectRows(
    client,
    "source_documents",
    "created_at, uploaded_by_user_id, original_filename, deleted_at",
    "case_id",
    hiveId,
  );
  for (const row of documents) {
    if (row.deleted_at) continue;
    const actorUserId = text(row.uploaded_by_user_id);
    const at = text(row.created_at);
    const fileName = text(row.original_filename);
    if (!actorUserId || !at || !fileName) continue;
    events.push({ at, actorUserId, kind: "document_added", text: `added ${fileName}` });
  }

  const intents = await selectRows(client, "intent_requests", "created_at, owner_user_id, intent_text", "hive_id", hiveId);
  for (const row of intents) {
    const actorUserId = text(row.owner_user_id);
    const at = text(row.created_at);
    const intent = text(row.intent_text);
    if (!actorUserId || !at || !intent) continue;
    events.push({ at, actorUserId, kind: "intent_saved", text: `saved a question: ${intent.slice(0, 60)}` });
  }

  const conversation = await loadHiveConversation(client, hiveId, "people-activity", { channel: "people" });
  if (conversation.ok) {
    for (const message of conversation.page.messages) {
      if (message.authorKind !== "person" || !message.authorUserId) continue;
      events.push({
        at: message.createdAt,
        actorUserId: message.authorUserId,
        kind: "message",
        text: "sent you a message",
      });
    }
  }

  const requests = await selectRows(client, "requests", "created_at, created_by, title", "hive_id", hiveId);
  for (const row of requests) {
    const actorUserId = text(row.created_by);
    const at = text(row.created_at);
    const title = text(row.title);
    if (!actorUserId || !at || !title) continue;
    events.push({ at, actorUserId, kind: "request", text: "asked you for", emphasis: title });
  }

  try {
    const { data, error } = await client
      .schema("hive")
      .from("request_events")
      .select("created_at, actor_user_id, kind, from_state, requests!inner(hive_id)")
      .eq("requests.hive_id", hiveId);
    if (!error) {
      for (const row of rows(data)) {
        const actorUserId = text(row.actor_user_id);
        const at = text(row.created_at);
        const kind = text(row.kind);
        if (!actorUserId || !at) continue;
        if (kind === "reply" || kind === "response") {
          if (kind === "reply") continue;
          events.push({ at, actorUserId, kind: "request_update", text: "answered a request" });
          continue;
        }
        if (row.from_state == null) continue;
        events.push({ at, actorUserId, kind: "request_update", text: "updated a request" });
      }
    }
  } catch {
    // Request history stays out of the list when the join is unavailable.
  }

  if (includeTeamNotes) {
    const notes = await selectRows(client, "team_notes", "created_at, author_user_id", "hive_id", hiveId);
    for (const row of notes) {
      const actorUserId = text(row.author_user_id);
      const at = text(row.created_at);
      if (!actorUserId || !at) continue;
      events.push({ at, actorUserId, kind: "team_note", text: "added a team note" });
    }
  }

  return events;
}

export async function loadPersonActivity(
  client: SupabaseClient,
  hiveId: string,
  userId: string,
  limit: number,
  options: { includeTeamNotes: boolean },
): Promise<PersonActivityItem[]> {
  const events = await loadHiveActivityEvents(client, hiveId, options.includeTeamNotes);
  return personActivity(events, userId, { limit, includeTeamNotes: options.includeTeamNotes });
}

export async function loadPeopleActivity(
  client: SupabaseClient,
  hiveId: string,
  userIds: readonly string[],
  limit: number,
  options: { includeTeamNotes: boolean },
): Promise<Record<string, PersonActivityItem[]>> {
  const events = await loadHiveActivityEvents(client, hiveId, options.includeTeamNotes);
  const byUser: Record<string, PersonActivityItem[]> = {};
  for (const userId of userIds) {
    byUser[userId] = personActivity(events, userId, { limit, includeTeamNotes: options.includeTeamNotes });
  }
  return byUser;
}

/** Firm staff and a professional on the hive. A parent owner is not on this team. */
export function viewerSeesTeamNotes(role: string | null | undefined, hive: { kind?: string | null; firmId?: string | null }): boolean {
  if (role === "professional" || role === "firm") return true;
  return role === "owner" && hive.kind === "client" && Boolean(hive.firmId);
}
