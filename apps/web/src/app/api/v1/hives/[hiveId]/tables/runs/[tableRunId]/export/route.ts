import { type NextRequest } from "next/server";

import { CORRELATION_HEADER } from "@/server/observability/correlation";
import { jsonWithCorrelation, withApiRoute } from "@/server/observability/with-api-route";
import { requireApiSupabaseClient } from "@/server/supabase/server-client";
import { exportTableRun } from "@/server/tables/table-export";

type RouteContext = {
  params: Promise<{ hiveId: string; tableRunId: string }>;
};

export async function GET(request: NextRequest, context: RouteContext): Promise<Response> {
  const run = withApiRoute("tables", "exportTableRun", async ({ correlationId }) => {
    const { hiveId, tableRunId } = await context.params;
    const client = await requireApiSupabaseClient(correlationId, "Sign in to export this table.");
    const format = new URL(request.url).searchParams.get("format") ?? "";
    const exported = await exportTableRun(client, { hiveId, tableRunId, format, correlationId });
    if (!exported.bytes || !exported.headers) return jsonWithCorrelation(exported.body, exported.status, correlationId);
    const payload = new Uint8Array(exported.bytes.byteLength);
    payload.set(exported.bytes);
    return new Response(payload, {
      status: exported.status,
      headers: { ...exported.headers, [CORRELATION_HEADER]: correlationId },
    });
  });
  return run(request);
}
