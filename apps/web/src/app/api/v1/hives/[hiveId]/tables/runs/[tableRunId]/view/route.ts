import { type NextRequest } from "next/server";

import { jsonWithCorrelation, readJsonBody, withApiRoute } from "@/server/observability/with-api-route";
import { requireApiSupabaseClient } from "@/server/supabase/server-client";
import { saveTableRunView } from "@/server/tables/tables";

type RouteContext = {
  params: Promise<{ hiveId: string; tableRunId: string }>;
};

export async function PUT(request: NextRequest, context: RouteContext): Promise<Response> {
  const run = withApiRoute("tables", "saveTableRunView", async ({ correlationId, request }) => {
    const { hiveId, tableRunId } = await context.params;
    const client = await requireApiSupabaseClient(correlationId, "Sign in to change this table.");
    const rawBody = await readJsonBody(request, correlationId);
    const saved = await saveTableRunView(client, { hiveId, tableRunId, rawBody, correlationId });
    return jsonWithCorrelation(saved.body, saved.status, correlationId);
  });
  return run(request);
}
