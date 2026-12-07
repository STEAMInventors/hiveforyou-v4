import {
  TABLE_ENGINE_VERSION,
  extractionDigest,
  isValidUuid,
  normalizeTableView,
  specDigest,
  validateTableSpec,
  type TableSpec,
} from "@hiveforyou/contracts";

import { emitStructuredEvent } from "@/server/observability/logger";
import { loadPromptCatalog, type PromptCatalog } from "@/server/study-preparation/prompt-catalog";

const BODY_MAX_BYTES = 64 * 1024;
const VIEW_MAX_BYTES = 256 * 1024;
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

function readBody(rawBody: unknown): { spec: unknown; caseDate: string | null; requestId: string; fromTableRunId: string | null } | TableRouteResult {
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
  let fromTableRunId: string | null = null;
  if (body.fromTableRunId != null && body.fromTableRunId !== "") {
    if (typeof body.fromTableRunId !== "string" || !isValidUuid(body.fromTableRunId)) {
      return fail(400, { error: "The table request is not valid." });
    }
    fromTableRunId = body.fromTableRunId.trim().toLowerCase();
  }
  return { spec: body.spec, caseDate: body.caseDate, requestId: body.requestId.trim().toLowerCase(), fromTableRunId };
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
  if (parsed.fromTableRunId && tableRunId) {
    await carryTableView(client, {
      hiveId: input.hiveId,
      tableRunId,
      fromTableRunId: parsed.fromTableRunId,
      spec,
      correlationId: input.correlationId,
    });
  }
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
  const payload = data as { tableRun?: unknown; result?: unknown; spec?: unknown; view?: unknown; viewVersion?: unknown; needsDispatch?: boolean } | null;
  const validated = payload?.spec ? validateTableSpec(payload.spec) : null;
  const view = validated?.ok ? normalizeTableView(payload?.view, validated.value) : null;
  const viewVersion = typeof payload?.viewVersion === "number" ? payload.viewVersion : 0;
  return {
    status: 200,
    body: {
      tableRun: payload?.tableRun ?? null,
      result: payload?.result ?? null,
      spec: payload?.spec ?? null,
      view,
      viewVersion,
    },
    created: false,
    tableRunId: input.tableRunId,
    needsDispatch: payload?.needsDispatch === true,
  };
}

export async function saveTableRunView(
  client: RpcClient,
  input: { hiveId: string; tableRunId: string; rawBody: unknown; correlationId: string },
): Promise<TableRouteResult> {
  if (!isValidUuid(input.hiveId) || !isValidUuid(input.tableRunId)) return fail(400, { error: "The table request is not valid." });
  if (JSON.stringify(input.rawBody ?? null).length > VIEW_MAX_BYTES) return fail(400, { error: "Request body is too large." });
  if (!input.rawBody || typeof input.rawBody !== "object" || Array.isArray(input.rawBody)) {
    return fail(400, { error: "The table request is not valid." });
  }
  const body = input.rawBody as Record<string, unknown>;
  if (!("view" in body) || typeof body.viewVersion !== "number" || !Number.isInteger(body.viewVersion)) {
    return fail(400, { error: "The table request is not valid." });
  }
  const loaded = await getTableRun(client, { hiveId: input.hiveId, tableRunId: input.tableRunId, correlationId: input.correlationId });
  if (loaded.status !== 200) return fail(loaded.status, loaded.body);
  const validated = validateTableSpec(loaded.body.spec);
  if (!validated.ok) return fail(400, { errors: validated.errors });
  const view = normalizeTableView(body.view, validated.value);
  const saved = await client.rpc("save_table_run_view", {
    p_hive_id: input.hiveId,
    p_table_run_id: input.tableRunId,
    p_view: view,
    p_expected_version: body.viewVersion,
  });
  if (saved.error) {
    const message = rpcMessage(saved.error);
    if (message.includes("view_conflict")) {
      const current = await getTableRun(client, { hiveId: input.hiveId, tableRunId: input.tableRunId, correlationId: input.correlationId });
      return {
        status: 409,
        body: { view: current.body.view ?? null, viewVersion: current.body.viewVersion ?? 0 },
        created: false,
        tableRunId: input.tableRunId,
        needsDispatch: false,
      };
    }
    if (message.includes("hive_not_found") || message.includes("table_run_not_found")) {
      return fail(404, { error: "We could not find that table." });
    }
    return fail(500, { error: "Could not save the table. Please try again." });
  }
  const payload = saved.data as { view?: unknown; viewVersion?: number } | null;
  const returned = normalizeTableView(payload?.view ?? view, validated.value);
  const pickCells = Object.values(returned.picks).reduce((sum, row) => sum + Object.keys(row).length, 0);
  emitStructuredEvent({
    eventName: "table.view_saved",
    severity: "INFO",
    timestamp: new Date().toISOString(),
    component: "tables",
    operation: "save_view",
    correlationId: input.correlationId,
    hiveId: input.hiveId,
    processingRunId: input.tableRunId,
    status: "ok",
    outputCount: returned.columns.length,
    componentCount: returned.excludedRows.length,
    rejectedUnits: pickCells,
  });
  return {
    status: 200,
    body: { view: returned, viewVersion: typeof payload?.viewVersion === "number" ? payload.viewVersion : body.viewVersion + 1 },
    created: false,
    tableRunId: input.tableRunId,
    needsDispatch: false,
  };
}

async function carryTableView(
  client: RpcClient,
  input: { hiveId: string; tableRunId: string; fromTableRunId: string; spec: TableSpec; correlationId: string },
): Promise<void> {
  if (input.fromTableRunId === input.tableRunId) return;
  const current = await getTableRun(client, {
    hiveId: input.hiveId,
    tableRunId: input.tableRunId,
    correlationId: input.correlationId,
  });
  if (current.status !== 200 || current.body.viewVersion !== 0) return;
  const source = await getTableRun(client, {
    hiveId: input.hiveId,
    tableRunId: input.fromTableRunId,
    correlationId: input.correlationId,
  });
  if (source.status !== 200 || !source.body.view) return;
  const adapted = normalizeTableView(source.body.view, input.spec);
  const saved = await client.rpc("save_table_run_view", {
    p_hive_id: input.hiveId,
    p_table_run_id: input.tableRunId,
    p_view: adapted,
    p_expected_version: 0,
  });
  if (saved.error && !rpcMessage(saved.error).includes("view_conflict")) return;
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
