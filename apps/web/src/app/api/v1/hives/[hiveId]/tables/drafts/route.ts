import { type NextRequest } from "next/server";

import { createHiveError } from "@hiveforyou/contracts";

import { jsonWithCorrelation, readJsonBody, withApiRoute } from "@/server/observability/with-api-route";
import { loadPlannerServiceConfig } from "@/server/study-preparation/planner-client";
import { requireAuthenticatedUser } from "@/server/supabase/server-client";
import { draftTableSpec } from "@/server/tables/table-drafts";

/** One model call, plus one retry, inside the 150 second client budget. */
export const maxDuration = 180;

type RouteContext = {
  params: Promise<{ hiveId: string }>;
};

export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  const run = withApiRoute("tables", "draftTableSpec", async ({ correlationId, request: current }) => {
    const { hiveId } = await context.params;
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) {
      throw createHiveError({
        errorCode: "UNAUTHENTICATED",
        category: "SECURITY",
        stage: "SHELL",
        retryable: false,
        safeMessage: "Sign in to draft a table.",
        correlationId,
        diagnosticReason: auth.diagnosticReason,
      });
    }
    const rawBody = await readJsonBody(current, correlationId);
    const drafted = await draftTableSpec(
      auth.client,
      { hiveId, rawBody, correlationId, userId: auth.userId },
      { planner: { getConfig: () => loadPlannerServiceConfig(process.env, correlationId), fetchFn: fetch } },
    );
    return jsonWithCorrelation(drafted.body, drafted.status, correlationId);
  });
  return run(request);
}
