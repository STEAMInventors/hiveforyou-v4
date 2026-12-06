import { type NextRequest } from "next/server";

import { resolveAppOrigin } from "@/server/config/app-origin";
import { jsonWithCorrelation, withApiRoute } from "@/server/observability/with-api-route";
import { requireApiSupabaseClient } from "@/server/supabase/server-client";
import { getTableRun } from "@/server/tables/tables";
import { createWorkerDeps, requireWorkerDispatch } from "@/server/workflow/worker";

type RouteContext = {
  params: Promise<{ hiveId: string; tableRunId: string }>;
};

export async function GET(request: NextRequest, context: RouteContext): Promise<Response> {
  const invocationStartedAt = Date.now();
  const run = withApiRoute("tables", "getTableRun", async ({ correlationId, request }) => {
    const { hiveId, tableRunId } = await context.params;
    const client = await requireApiSupabaseClient(correlationId, "Sign in to see this table.");
    const loaded = await getTableRun(client, { hiveId, tableRunId, correlationId });
    if (loaded.needsDispatch) {
      requireWorkerDispatch(process.env, correlationId);
      const deps = createWorkerDeps(process.env, {
        origin: resolveAppOrigin({ requestUrl: request.url }),
        correlationId,
        invocationStartedAt,
      });
      await deps.dispatch({ kind: "table", id: tableRunId }, correlationId);
    }
    return jsonWithCorrelation(loaded.body, loaded.status, correlationId);
  });
  return run(request);
}
