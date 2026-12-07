import {
  normalizeTableView,
  validateTableSpec,
  type ExtractedTable,
} from "@hiveforyou/contracts";

import { emitStructuredEvent } from "@/server/observability/logger";

import { buildSourcesCsv, buildTableCsv, buildWorkbook, contentDisposition, exportFileName } from "./table-export-build";
import { getTableRun, type TableRouteResult } from "./tables";

type RpcClient = {
  rpc(
    fn: string,
    args?: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { message?: string } | null }>;
};

export type TableExportResult = TableRouteResult & {
  bytes?: Uint8Array;
  headers?: Record<string, string>;
};

export { buildSourceRows, buildSourcesCsv, buildTableCsv, buildWorkbook, contentDisposition, exportFileName, sanitizeExportTitle, workbookSheetName } from "./table-export-build";

function fail(status: number, body: Record<string, unknown>): TableExportResult {
  return { status, body, created: false, tableRunId: null, needsDispatch: false };
}

export async function exportTableRun(
  client: RpcClient,
  input: { hiveId: string; tableRunId: string; format: string; correlationId: string },
): Promise<TableExportResult> {
  const format = input.format;
  if (format !== "csv" && format !== "sources" && format !== "xlsx") return fail(400, { error: "The table request is not valid." });
  const loaded = await getTableRun(client, { hiveId: input.hiveId, tableRunId: input.tableRunId, correlationId: input.correlationId });
  if (loaded.status !== 200) return fail(loaded.status, loaded.body);
  const run = loaded.body.tableRun;
  const status = run && typeof run === "object" && "status" in run ? String(run.status) : "";
  if (status !== "SUCCEEDED") return fail(409, { error: "This table is still building." });
  const validated = validateTableSpec(loaded.body.spec);
  if (!validated.ok || !loaded.body.result || typeof loaded.body.result !== "object") {
    return fail(500, { error: "Could not export the table. Please try again." });
  }
  const spec = validated.value;
  const result = loaded.body.result as ExtractedTable;
  const view = normalizeTableView(loaded.body.view, spec);
  const finishedAt = run && typeof run === "object" && "finishedAt" in run && typeof run.finishedAt === "string" ? run.finishedAt : "";
  const documentCount = run && typeof run === "object" && "documentCount" in run && typeof run.documentCount === "number"
    ? run.documentCount
    : result.documents.length;
  const table = buildTableCsv(spec, result, view);
  const ext = format === "xlsx" ? "xlsx" : "csv";
  const filename = exportFileName(spec.title, finishedAt, ext);
  const bytes = format === "csv"
    ? new TextEncoder().encode(table.csv)
    : format === "sources"
      ? new TextEncoder().encode(buildSourcesCsv(spec, table.applied, view.dateFormat, view.unpicked === "blank"))
      : await buildWorkbook({ spec, result, view, applied: table.applied, finishedAt, documentCount });
  const leftUnticked = table.applied.counts.unticked;
  const leftUnpicked = table.applied.rows.filter((row) => row.leftOutReason === "unpicked").length;
  emitStructuredEvent({
    eventName: "table.export",
    severity: "INFO",
    timestamp: new Date().toISOString(),
    component: "tables",
    operation: "export",
    correlationId: input.correlationId,
    hiveId: input.hiveId,
    processingRunId: input.tableRunId,
    status: format,
    outputCount: table.applied.counts.included,
    rejectedUnits: leftUnticked,
    componentCount: leftUnpicked,
  });
  const contentType = format === "xlsx"
    ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    : "text/csv; charset=utf-8";
  return {
    status: 200,
    body: {},
    created: false,
    tableRunId: input.tableRunId,
    needsDispatch: false,
    bytes,
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": contentDisposition(filename),
      "Cache-Control": "no-store",
    },
  };
}
