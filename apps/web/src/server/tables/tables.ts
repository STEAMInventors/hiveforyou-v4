import {
  TABLE_ENGINE_VERSION,
  extractionDigest,
  isValidUuid,
  specDigest,
  validateTableSpec,
  type TableSpec,
} from "@hiveforyou/contracts";

import { loadPromptCatalog, type PromptCatalog } from "@/server/study-preparation/prompt-catalog";

const BODY_MAX_BYTES = 64 * 1024;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

type RpcClient = {
  rpc(
    fn: string,
    args?: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { message?: string } | null }>;
};

export type TableRouteResult = {
  readonly status: number;
  readonly body: Record<string, unknown>;
  readonly created: boolean;
  readonly tableRunId: string | null;
  readonly needsDispatch: boolean;
};

function fail(status: number, body: Record<string, unknown>): TableRouteResult {
  return { status, body, created: false, tableRunId: null, needsDispatch: false };
}

function rpcMessage(error: { message?: string } | null): string {
  return (error?.message ?? "").toLowerCase();
}

function mapStartError(message: string): TableRouteResult | null {
  if (message.includes("hive_not_found")) return fail(404, { error: "We could not find that Hive." });
  if (message.includes("no_documents")) return fail(409, { error: "Add documents to this hive first." });
  if (message.includes("idempotency_conflict")) return fail(409, { error: "This request was already used." });
  if (message.includes("invalid_request") || message.includes("auth_required")) return fail(400, { error: "The table request is not valid." });
  return null;
}

function readBody(rawBody: unknown): { spec: unknown; caseDate: string | null; requestId: string } | TableRouteResult {
  if (JSON.stringify(rawBody).length > BODY_MAX_BYTES) return fail(400, { error: "Request body is too large." });
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) return fail(400, { error: "The table request is not valid." });
  const body = rawBody as Record<string, unknown>;
  if (!("spec" in body) || !body.spec || typeof body.spec !== "object" || Array.isArray(body.spec)) {
    return fail(400, { error: "The table request is not valid." });
  }
  if (body.caseDate !== null && (typeof body.caseDate !== "string" || !DATE_RE.test(body.caseDate) || Number.isNaN(Date.parse(`${body.caseDate}T00:00:00Z`)))) {
    return fail(400, { error: "The table request is not valid." });
  }
  if (typeof body.requestId !== "string" || !isValidUuid(body.requestId)) return fail(400, { error: "The table request is not valid." });
  return { spec: body.spec, caseDate: body.caseDate, requestId: body.requestId.trim().toLowerCase() };
}

export async function startTableRun(
  client: RpcClient,
  input: { hiveId: string; rawBody: unknown; correlationId: string },
  catalog: Pick<PromptCatalog, "tableExtract"> = loadPromptCatalog(),
): Promise<TableRouteResult> {
  if (!isValidUuid(input.hiveId)) return fail(400, { error: "The table request is not valid." });
  const parsed = readBody(input.rawBody);
  if ("status" in parsed) return parsed;
  const validated = validateTableSpec(parsed.spec);
  if (!validated.ok) return fail(400, { errors: validated.errors });
  const spec: TableSpec = validated.value;
  if (spec.caseDate?.required && parsed.caseDate === null) {
    return fail(400, { error: `This table needs the ${spec.caseDate.label}.` });
  }
  const { data, error } = await client.rpc("start_table_run", {
    p_hive_id: input.hiveId,
    p_spec: spec,
    p_spec_digest: specDigest(spec),
    p_extraction_digest: extractionDigest(spec, catalog.tableExtract.digest),
    p_engine_version: TABLE_ENGINE_VERSION,
    p_case_date: parsed.caseDate,
    p_request_id: parsed.requestId,
    p_correlation_id: input.correlationId,
  });
  if (error) return mapStartError(rpcMessage(error)) ?? fail(500, { error: "Could not start the table. Please try again." });
  const payload = data as { tableRun?: { id?: string }; created?: boolean; cached?: boolean } | null;
  const tableRunId = payload?.tableRun?.id ?? null;
  return {
    status: 202,
    body: { tableRun: payload?.tableRun ?? null, created: payload?.created === true, cached: payload?.cached === true },
    created: payload?.created === true,
    tableRunId,
    needsDispatch: false,
  };
}

export async function getTableRun(
  client: RpcClient,
  input: { hiveId: string; tableRunId: string; correlationId: string },
): Promise<TableRouteResult> {
  if (!isValidUuid(input.hiveId) || !isValidUuid(input.tableRunId)) return fail(400, { error: "The table request is not valid." });
  const { data, error } = await client.rpc("get_table_run", {
    p_hive_id: input.hiveId,
    p_table_run_id: input.tableRunId,
  });
  if (error) {
    const message = rpcMessage(error);
    if (message.includes("hive_not_found") || message.includes("table_run_not_found")) {
      return fail(404, { error: "We could not find that table." });
    }
    return fail(500, { error: "Could not load the table. Please try again." });
  }
  const payload = data as { tableRun?: unknown; result?: unknown; spec?: unknown; needsDispatch?: boolean } | null;
  return {
    status: 200,
    body: { tableRun: payload?.tableRun ?? null, result: payload?.result ?? null, spec: payload?.spec ?? null },
    created: false,
    tableRunId: input.tableRunId,
    needsDispatch: payload?.needsDispatch === true,
  };
}

export async function listTableRuns(
  client: RpcClient,
  input: { hiveId: string; correlationId: string },
): Promise<TableRouteResult> {
  if (!isValidUuid(input.hiveId)) return fail(400, { error: "The table request is not valid." });
  const { data, error } = await client.rpc("list_table_runs", { p_hive_id: input.hiveId, p_limit: 20 });
  if (error) {
    const message = rpcMessage(error);
    if (message.includes("hive_not_found") || message.includes("auth_required")) {
      return fail(404, { error: "We could not find that Hive." });
    }
    return fail(500, { error: "Could not load tables. Please try again." });
  }
  const tableRuns = Array.isArray(data) ? data : [];
  return { status: 200, body: { tableRuns }, created: false, tableRunId: null, needsDispatch: false };
}
