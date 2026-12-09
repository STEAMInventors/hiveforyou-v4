import { createHiveError, isValidUuid } from "@hiveforyou/contracts";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { parsePeopleList } from "@/lib/people-list";
import { CORRELATION_HEADER } from "@/server/observability/correlation";
import { withApiRoute } from "@/server/observability/with-api-route";
import { loadPeopleActivity, loadPersonActivity, viewerSeesTeamNotes } from "@/server/hives/load-person-activity";
import { requireAuthenticatedUser } from "@/server/supabase/server-client";

type RouteContext = { params: Promise<{ hiveId: string }> };

export async function GET(request: NextRequest, context: RouteContext): Promise<Response> {
  const run = withApiRoute("hives", "listPersonActivity", async ({ correlationId }) => {
    const { hiveId } = await context.params;
    const trimmed = hiveId?.trim().toLowerCase() ?? "";
    if (!isValidUuid(trimmed)) {
      throw createHiveError({
        errorCode: "INVALID_REQUEST",
        category: "VALIDATION",
        stage: "SHELL",
        retryable: false,
        safeMessage: "Invalid Hive identifier.",
        correlationId,
        diagnosticReason: "invalid_hive_id",
      });
    }

    const auth = await requireAuthenticatedUser();
    if (!auth.ok) {
      throw createHiveError({
        errorCode: "UNAUTHENTICATED",
        category: "SECURITY",
        stage: "SHELL",
        retryable: false,
        safeMessage: "Sign in to continue.",
        correlationId,
        diagnosticReason: auth.diagnosticReason,
      });
    }

    const limitRaw = Number(request.nextUrl.searchParams.get("limit"));
    const limit = Number.isFinite(limitRaw) ? Math.min(50, Math.max(1, Math.floor(limitRaw))) : 3;
    const one = request.nextUrl.searchParams.get("userId")?.trim().toLowerCase() ?? "";

    const { data: hiveRow } = await auth.client.schema("hive").from("hives").select("kind, firm_id").eq("id", trimmed).maybeSingle();
    const { data: member } = await auth.client
      .schema("hive")
      .from("hive_members")
      .select("role")
      .eq("hive_id", trimmed)
      .eq("user_id", auth.userId)
      .maybeSingle();
    const hive = {
      kind: typeof hiveRow?.kind === "string" ? hiveRow.kind : null,
      firmId: typeof hiveRow?.firm_id === "string" ? hiveRow.firm_id : null,
    };
    const role = typeof member?.role === "string" ? member.role : null;
    const includeTeamNotes = viewerSeesTeamNotes(role, hive);

    if (one && isValidUuid(one)) {
      const events = await loadPersonActivity(auth.client, trimmed, one, limit, { includeTeamNotes });
      return NextResponse.json(
        { byUser: { [one]: events } },
        { status: 200, headers: { [CORRELATION_HEADER]: correlationId } },
      );
    }

    const { data, error } = await auth.client.rpc("list_hive_people", { p_hive_id: trimmed });
    if (error) {
      throw createHiveError({
        errorCode: "NOT_FOUND",
        category: "SECURITY",
        stage: "SHELL",
        retryable: false,
        safeMessage: "We could not find that Hive.",
        correlationId,
        diagnosticReason: "not_found",
      });
    }
    const ids = parsePeopleList(data).people.map((person) => person.userId);
    const byUser = await loadPeopleActivity(auth.client, trimmed, ids, limit, { includeTeamNotes });
    return NextResponse.json({ byUser }, { status: 200, headers: { [CORRELATION_HEADER]: correlationId } });
  });

  return run(request);
}
