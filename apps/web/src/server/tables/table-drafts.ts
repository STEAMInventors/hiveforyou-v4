import {
  isValidUuid,
  validateTableSpec,
  type TableSpec,
} from "@hiveforyou/contracts";

import { emitStructuredEvent } from "@/server/observability/logger";
import { callPlanner, type PlannerDeps } from "@/server/study-preparation/planner-client";
import { PlannerJobHandoffError } from "@/server/study-preparation/planner-async-jobs";
import { loadPromptCatalog, type PromptCatalog } from "@/server/study-preparation/prompt-catalog";
import { listDocumentReads } from "@/server/source-documents/document-reads";
import {
  createLiveHiveVaultUploadAdapterDeps,
  listHiveSourceDocumentsWithV3Vault,
} from "@/server/source-documents/hive-vault-upload-adapter";

import type { TableRouteResult } from "./tables";
import { renderTableSpecUserMessage, type TableSpecDocumentLine } from "./render-table-spec";

const BODY_MAX_BYTES = 64 * 1024;
const DRAFT_DEADLINE_MS = 165_000;
const DRAFT_RESERVE_MS = 10_000;
const DRAFT_FIRST_CAP_MS = 150_000;
const DRAFT_RETRY_MIN_LEFT_MS = 30_000;
const DRAFT_SCHEMA = "hive.table-spec-draft/1";
const TIMEOUT_MESSAGE = "Drafting took too long. Please try again.";
const UNAVAILABLE_MESSAGE = "Drafting is not available right now. Please try again.";
const INVALID_MESSAGE = "We could not turn that into a table. Try saying what one row is and which columns you need.";
const NOT_A_TABLE = "Describe what one row is and which columns you need, or paste the header row from your software.";

type RpcClient = {
  rpc(
    fn: string,
    args?: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { message?: string } | null }>;
};

export type DraftPlanner = Pick<PlannerDeps, "getConfig" | "fetchFn">;

type DraftCall = typeof callPlanner;

function fail(status: number, body: Record<string, unknown>): TableRouteResult {
  return { status, body, created: false, tableRunId: null, needsDispatch: false };
}

function errorCode(error: unknown): string | null {
  if (error && typeof error === "object" && "errorCode" in error && typeof (error as { errorCode: unknown }).errorCode === "string") {
    return (error as { errorCode: string }).errorCode;
  }
  return null;
}

function isTimeout(error: unknown): boolean {
  if (error instanceof PlannerJobHandoffError) return true;
  if (errorCode(error) === "MODEL_TIMEOUT") return true;
  const message = error instanceof Error ? error.message : "";
  return /time\s*out|timed out|took too long/i.test(message);
}

function readDraftBody(rawBody: unknown): { request: string; currentSpec: unknown; requestId: string } | TableRouteResult {
  const encoded = JSON.stringify(rawBody ?? null);
  if (encoded.length > BODY_MAX_BYTES) return fail(400, { error: "Request body is too large." });
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) return fail(400, { error: "The table request is not valid." });
  const body = rawBody as Record<string, unknown>;
  if (typeof body.request !== "string") return fail(400, { error: "The table request is not valid." });
  const request = body.request.trim();
  if (request.length < 1 || request.length > 2000) return fail(400, { error: "The table request is not valid." });
  if (body.currentSpec !== null && (typeof body.currentSpec !== "object" || Array.isArray(body.currentSpec))) {
    return fail(400, { error: "The table request is not valid." });
  }
  if (typeof body.requestId !== "string" || !isValidUuid(body.requestId)) return fail(400, { error: "The table request is not valid." });
  return { request, currentSpec: body.currentSpec, requestId: body.requestId.trim().toLowerCase() };
}

function notesOf(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const notes: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    notes.push(trimmed.slice(0, 300));
    if (notes.length === 4) break;
  }
  return notes;
}

function logDraft(input: {
  correlationId: string;
  hiveId: string;
  requestId: string;
  status: string;
  attempt: number;
  documentCount: number;
  promptTokens: number;
  completionTokens: number;
  durationMs: number;
  errorCount?: number;
}): void {
  emitStructuredEvent({
    eventName: "table.draft_finished",
    severity: input.status === "ok" ? "INFO" : "WARN",
    timestamp: new Date().toISOString(),
    component: "tables",
    operation: "table_spec",
    correlationId: input.correlationId,
    hiveId: input.hiveId,
    processingRunId: input.requestId,
    status: input.status,
    attempt: input.attempt,
    componentCount: input.documentCount,
    inputCount: input.promptTokens,
    outputCount: input.completionTokens,
    totalCount: input.promptTokens + input.completionTokens,
    durationMs: input.durationMs,
    ...(input.errorCount !== undefined ? { rejectedUnits: input.errorCount } : {}),
  });
}

export async function listDraftDocuments(
  client: RpcClient,
  input: { hiveId: string; correlationId: string; userId: string },
): Promise<TableSpecDocumentLine[]> {
  const deps = createLiveHiveVaultUploadAdapterDeps(client as never, input.correlationId);
  const listed = await listHiveSourceDocumentsWithV3Vault(deps, {
    ownerUserId: input.userId,
    hiveId: input.hiveId,
    correlationId: input.correlationId,
  });
  const reads = await listDocumentReads(client as never, { hiveId: input.hiveId, correlationId: input.correlationId });
  const pages = new Map<string, { attempt: number; pages: number }>();
  for (const read of reads.documentReads) {
    if (read.totalPhysicalPages == null) continue;
    const key = read.sourceDocumentId.toLowerCase();
    const current = pages.get(key);
    if (!current || read.attemptNumber >= current.attempt) {
      pages.set(key, { attempt: read.attemptNumber, pages: read.totalPhysicalPages });
    }
  }
  const lines: TableSpecDocumentLine[] = [];
  for (const document of listed.sourceDocuments) {
    if (document.readStatus === "PENDING" || document.readStatus === "FAILED") continue;
    const pageCount = pages.get(document.sourceDocumentId.toLowerCase())?.pages ?? 0;
    lines.push({ fileName: document.fileName, pageCount });
  }
  return lines;
}

async function draftOnce(
  call: DraftCall,
  deps: DraftPlanner,
  input: {
    catalog: PromptCatalog;
    message: string;
    correlationId: string;
    requestId: string;
    timeoutMs: number;
  },
) {
  return call(deps, {
    prompt: input.catalog.tableSpec,
    userPayload: { message: input.message },
    correlationId: input.correlationId,
    processingRunId: input.requestId,
    forceAsyncJob: true,
    timeoutMs: input.timeoutMs,
  });
}

export async function draftTableSpec(
  client: RpcClient,
  input: { hiveId: string; rawBody: unknown; correlationId: string; userId: string },
  deps: { planner: DraftPlanner; callPlanner?: DraftCall; documents?: TableSpecDocumentLine[]; catalog?: PromptCatalog; now?: () => number },
): Promise<TableRouteResult> {
  if (!isValidUuid(input.hiveId)) return fail(400, { error: "The table request is not valid." });
  const parsed = readDraftBody(input.rawBody);
  if ("status" in parsed) return parsed;

  const membership = await client.rpc("list_table_runs", { p_hive_id: input.hiveId, p_limit: 1 });
  if (membership.error) {
    const message = (membership.error.message ?? "").toLowerCase();
    if (message.includes("hive_not_found") || message.includes("auth_required")) {
      return fail(404, { error: "We could not find that Hive." });
    }
    return fail(500, { error: "Could not draft a table. Please try again." });
  }

  let currentSpec: TableSpec | null = null;
  if (parsed.currentSpec !== null) {
    const validated = validateTableSpec(parsed.currentSpec);
    if (!validated.ok) return fail(400, { errors: validated.errors });
    currentSpec = validated.value;
  }

  const clock = deps.now ?? Date.now;
  const startedAt = clock();
  const timeLeft = () => DRAFT_DEADLINE_MS - (clock() - startedAt);
  const budget = (cap: number | null) => {
    const available = timeLeft() - DRAFT_RESERVE_MS;
    return cap == null ? available : Math.min(cap, available);
  };
  const catalog = deps.catalog ?? loadPromptCatalog();
  const documents = deps.documents ?? (await listDraftDocuments(client, {
    hiveId: input.hiveId,
    correlationId: input.correlationId,
    userId: input.userId,
  }));
  const message = renderTableSpecUserMessage(catalog.tableSpec.userTemplate, {
    request: parsed.request,
    currentSpec,
    documents,
  });
  const plan = deps.callPlanner ?? callPlanner;

  const run = async (userMessage: string, attempt: number, timeoutMs: number) => {
    try {
      const result = await draftOnce(plan, deps.planner, {
        catalog,
        message: userMessage,
        correlationId: input.correlationId,
        requestId: parsed.requestId,
        timeoutMs,
      });
      return { ok: true as const, result, attempt };
    } catch (error) {
      logDraft({
        correlationId: input.correlationId,
        hiveId: input.hiveId,
        requestId: parsed.requestId,
        status: "error",
        attempt,
        documentCount: documents.length,
        promptTokens: 0,
        completionTokens: 0,
        durationMs: 0,
      });
      if (isTimeout(error)) return { ok: false as const, status: 503, error: TIMEOUT_MESSAGE };
      return { ok: false as const, status: 503, error: UNAVAILABLE_MESSAGE };
    }
  };

  const firstBudget = budget(DRAFT_FIRST_CAP_MS);
  if (firstBudget <= 0) return fail(422, { error: INVALID_MESSAGE });
  const first = await run(message, 1, firstBudget);
  if (!first.ok) return fail(first.status, { error: first.error });

  const interpreted = interpretDraft(first.result.contentJson);
  if (interpreted.kind === "not_table") {
    logDraft({
      correlationId: input.correlationId,
      hiveId: input.hiveId,
      requestId: parsed.requestId,
      status: "rejected",
      attempt: 1,
      documentCount: documents.length,
      promptTokens: first.result.usage.promptTokens ?? 0,
      completionTokens: first.result.usage.completionTokens ?? 0,
      durationMs: first.result.roundTripMs,
      errorCount: 1,
    });
    return fail(422, { error: interpreted.error });
  }
  if (interpreted.kind === "ok") {
    logDraft({
      correlationId: input.correlationId,
      hiveId: input.hiveId,
      requestId: parsed.requestId,
      status: "ok",
      attempt: 1,
      documentCount: documents.length,
      promptTokens: first.result.usage.promptTokens ?? 0,
      completionTokens: first.result.usage.completionTokens ?? 0,
      durationMs: first.result.roundTripMs,
    });
    return { status: 200, body: { spec: interpreted.spec, notes: interpreted.notes }, created: false, tableRunId: null, needsDispatch: false };
  }

  if (timeLeft() < DRAFT_RETRY_MIN_LEFT_MS) return fail(422, { error: INVALID_MESSAGE });
  const shown = interpreted.errors.slice(0, 20).map((error) => `- ${error}`).join("\n");
  const retryMessage = `${message}\n\nYour spec failed these checks. Fix them and return the whole object again:\n${shown}`;
  const second = await run(retryMessage, 2, budget(null));
  if (!second.ok) return fail(second.status, { error: second.error });
  const again = interpretDraft(second.result.contentJson);
  logDraft({
    correlationId: input.correlationId,
    hiveId: input.hiveId,
    requestId: parsed.requestId,
    status: again.kind === "ok" ? "ok" : "rejected",
    attempt: 2,
    documentCount: documents.length,
    promptTokens: (first.result.usage.promptTokens ?? 0) + (second.result.usage.promptTokens ?? 0),
    completionTokens: (first.result.usage.completionTokens ?? 0) + (second.result.usage.completionTokens ?? 0),
    durationMs: first.result.roundTripMs + second.result.roundTripMs,
    ...(again.kind === "ok" ? {} : { errorCount: again.kind === "invalid" ? again.errors.length : 1 }),
  });
  if (again.kind === "ok") {
    return { status: 200, body: { spec: again.spec, notes: again.notes }, created: false, tableRunId: null, needsDispatch: false };
  }
  if (again.kind === "not_table") return fail(422, { error: again.error });
  return fail(422, { error: INVALID_MESSAGE });
}

function interpretDraft(content: unknown):
  | { kind: "ok"; spec: TableSpec; notes: string[] }
  | { kind: "not_table"; error: string }
  | { kind: "invalid"; errors: string[] } {
  if (!content || typeof content !== "object" || Array.isArray(content)) {
    return { kind: "invalid", errors: ["draft: must be an object"] };
  }
  const record = content as Record<string, unknown>;
  if (record.schema !== DRAFT_SCHEMA) return { kind: "invalid", errors: ["schema: must be hive.table-spec-draft/1"] };
  const notes = notesOf(record.notes);
  if (record.spec === null) return { kind: "not_table", error: notes[0] ?? NOT_A_TABLE };
  const validated = validateTableSpec(record.spec);
  if (!validated.ok) return { kind: "invalid", errors: validated.errors };
  return { kind: "ok", spec: validated.value, notes };
}
