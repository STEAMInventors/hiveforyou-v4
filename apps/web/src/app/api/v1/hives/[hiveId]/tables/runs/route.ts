import { after, type NextRequest } from "next/server";

import { resolveAppOrigin } from "@/server/config/app-origin";
import { jsonWithCorrelation, readJsonBody, withApiRoute } from "@/server/observability/with-api-route";
import { loadPlannerServiceConfig } from "@/server/study-preparation/planner-client";
import { requireApiSupabaseClient } from "@/server/supabase/server-client";
import { listTableRuns, startTableRun } from "@/server/tables/tables";
import { processTableRun } from "@/server/tables/table-runner";
import { createWorkerDeps, requireWorkerDispatch } from "@/server/workflow/worker";

/** Includes `after()` table reading. The runner hands off 45s before this. */
export const maxDuration = 300;

type RouteContext = {
  params: Promise<{ hiveId: string }>;
};

export async function GET(request: NextRequest, context: RouteContext): Promise<Response> {
  const run = withApiRoute("tables", "listTableRuns", async ({ correlationId }) => {
    const { hiveId } = await context.params;
    const client = await requireApiSupabaseClient(correlationId, "Sign in to see tables.");
    const listed = await listTableRuns(client, { hiveId, correlationId });
    return jsonWithCorrelation(listed.body, listed.status, correlationId);
  });
  return run(request);
}

export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  const invocationStartedAt = Date.now();
  const run = withApiRoute("tables", "startTableRun", async ({ correlationId, request }) => {
    const { hiveId } = await context.params;
    const client = await requireApiSupabaseClient(correlationId, "Sign in to build a table.");
    const rawBody = await readJsonBody(request, correlationId);
    loadPlannerServiceConfig(process.env, correlationId);
    requireWorkerDispatch(process.env, correlationId);
    const started = await startTableRun(client, { hiveId, rawBody, correlationId });
    if (started.created && started.tableRunId) {
      const deps = createWorkerDeps(process.env, {
        origin: resolveAppOrigin({ requestUrl: request.url }),
        correlationId,
        invocationStartedAt,
      });
      after(() => processTableRun(deps, started.tableRunId!));
    }
    return jsonWithCorrelation(started.body, started.status, correlationId);
  });
  return run(request);
}
