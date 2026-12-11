import { hashInviteToken } from "@/server/hives/invite-token";
import { hiveDocumentsPath, hiveHomePath } from "@/lib/hive-routes";

type RpcError = { message?: string } | null;

type RpcClient = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: RpcError }>;
};

export type AcceptedHiveInvitation = {
  hiveId: string;
  role: "client" | "professional" | "member";
  memberState: string;
};

export class InvitationJoinFailed extends Error {
  readonly hiveId: string;

  constructor(hiveId: string) {
    super("join_failed");
    this.name = "InvitationJoinFailed";
    this.hiveId = hiveId;
  }
}

export function invitationLandingPath(role: string, hiveId: string): string {
  if (role === "client") return `${hiveDocumentsPath(hiveId)}?welcome=invited#requested`;
  return `${hiveHomePath(hiveId)}?welcome=shared`;
}

export const FIRM_JOIN_PATH = "/hives?queue=unassigned&welcome=joined";

function readAcceptance(data: unknown): AcceptedHiveInvitation | null {
  if (!data || typeof data !== "object") return null;
  const record = data as { hiveId?: unknown; role?: unknown; memberState?: unknown };
  const hiveId = typeof record.hiveId === "string" ? record.hiveId.trim() : "";
  const role = typeof record.role === "string" ? record.role.trim().toLowerCase() : "";
  const memberState = typeof record.memberState === "string" ? record.memberState.trim().toLowerCase() : "active";
  if (!hiveId || (role !== "client" && role !== "professional" && role !== "member")) return null;
  return { hiveId, role, memberState };
}

/** Accepts a hive invitation and activates a pending professional, the same steps as the accept route. */
export async function acceptHiveInvitation(client: RpcClient, token: string): Promise<AcceptedHiveInvitation> {
  const { data, error } = await client.rpc("accept_invitation", {
    p_token_hash: hashInviteToken(token),
  });
  if (error) throw error;
  const accepted = readAcceptance(data);
  if (!accepted) throw new Error("invitation_rejected");
  if (accepted.role === "professional" && accepted.memberState === "pending") {
    const activated = await client.rpc("activate_professional_membership", { p_hive_id: accepted.hiveId });
    if (activated.error) throw new InvitationJoinFailed(accepted.hiveId);
    return { ...accepted, memberState: "active" };
  }
  return accepted;
}

export async function acceptFirmInvitation(client: RpcClient, token: string): Promise<unknown> {
  const { data, error } = await client.rpc("accept_firm_invitation", {
    p_token_hash: hashInviteToken(token),
  });
  if (error) throw error;
  return data;
}
