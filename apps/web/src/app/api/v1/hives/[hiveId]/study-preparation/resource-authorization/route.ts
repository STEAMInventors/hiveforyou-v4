import { after, type NextRequest } from "next/server";

import { resolveAppOrigin } from "@/server/config/app-origin";
import { jsonWithCorrelation, readJsonBody, withApiRoute } from "@/server/observability/with-api-route";
import { loadPlannerServiceConfig } from "@/server/study-preparation/planner-client";
import { requireApiSupabaseClient } from "@/server/supabase/server-client";
import { processAnalysisRunSafely } from "@/server/workflow/analysis-workflow";
import { authorizeInvestigationResourceGrant } from "@/server/workflow/investigation-resource-authorization";
import { createWorkerDeps, requireWorkerDispatch } from "@/server/workflow/worker";

export const maxDuration = 300;

type RouteContext = {
  params: Promise<{ hiveId: string }>;
};

/** The owner grants one finite continuation. The same processing run resumes from its checkpoint. */
export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  const run = withApiRoute("studyPreparation", "authorizeInvestigationResourceGrant", async ({ correlationId, request }) => {
    const { hiveId } = await context.params;
    const client = await requireApiSupabaseClient(correlationId, "Sign in to continue your analysis.");
    const rawBody = await readJsonBody(request, correlationId);
    loadPlannerServiceConfig(process.env, correlationId);
    requireWorkerDispatch(process.env, correlationId);
    const deps = createWorkerDeps(process.env, {
      origin: resolveAppOrigin({ requestUrl: request.url }),
      correlationId,
    });
    const authorized = await authorizeInvestigationResourceGrant({
      userClient: client,
      serviceClient: deps.client,
      hiveId,
      rawBody,
      correlationId,
    });
    if (authorized.resumed) {
      after(() => processAnalysisRunSafely(deps, authorized.processingRunId));
    }
    return jsonWithCorrelation(
      {
        processingRunId: authorized.processingRunId,
        resumed: authorized.resumed,
        grantsRecorded: authorized.grantsRecorded,
      },
      authorized.resumed ? 202 : 200,
      correlationId,
    );
  });
  return run(request);
}
