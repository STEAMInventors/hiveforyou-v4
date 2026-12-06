import {
  assembleTable,
  planTableParts,
  renderPageRange,
  selectNonOverlappingParts,
  validateTableAnswer,
  validateTableSpec,
  verifyTableAnswer,
  type ExtractedTable,
  type TablePart,
} from "@hiveforyou/contracts";
import type { HiveError } from "@hiveforyou/contracts";

import { emitStructuredEvent } from "@/server/observability/logger";
import { callPlanner as defaultCallPlanner, type PlannerCallResult, type PlannerDeps } from "@/server/study-preparation/planner-client";
import { PlannerJobHandoffError } from "@/server/study-preparation/planner-async-jobs";
import { loadPromptCatalog } from "@/server/study-preparation/prompt-catalog";
import type { DocumentReadRpcClient } from "@/server/source-documents/document-reads";
import type { Dispatch } from "@/server/workflow/dispatch";

import { renderTableExtractUserMessage } from "./render-table-extract";

const MAX_DURATION_MS = 300_000;
const HANDOFF_MARGIN_MS = 45_000;
const CONCURRENCY = 2;
const MAX_CALLS = 300;
const TRUNCATION_REASON = "model_output_truncated";

const RETRY_NOTE = (reason: string) =>
  `\n\nYour previous answer could not be used (${reason}). Return only the JSON object described in the instructions, with no text before or after it.`;

type PageText = { pageNumber: number; text: string };

type SnapshotDocument = {
  sourceDocumentId: string;
  fileName: string;
  totalPhysicalPages: number;
  pageSetDigest: string;
};

type RunPatch = Record<string, unknown>;

export type TableDb = {
  claim(tableRunId: string): Promise<Record<string, unknown> | null>;
  correlationId(tableRunId: string): Promise<string | null>;
  pages(documentId: string, pageSetDigest: string): Promise<PageText[]>;
  cachedParts(input: { hiveId: string; extractionDigest: string; documentId: string; pageSetDigest: string }): Promise<TablePart[]>;
  savePart(input: {
    hiveId: string;
    documentId: string;
    pageSetDigest: string;
    extractionDigest: string;
    pageRange: string;
    part: TablePart;
    modelAlias: string | null;
  }): Promise<void>;
  loadParts(
    hiveId: string,
    extractionDigest: string,
    documents: readonly { documentId: string; pageSetDigest: string }[],
  ): Promise<TablePart[]>;
  touch(tableRunId: string, leaseToken: string): Promise<boolean>;
  write(tableRunId: string, leaseToken: string, patch: RunPatch): Promise<boolean>;
};

type Query = PromiseLike<{ data: unknown; error: { message?: string } | null }> & {
  select: (columns?: string) => Query;
  eq: (column: string, value: unknown) => Query;
  in: (column: string, values: readonly string[]) => Query;
  order: (column: string, options?: { ascending?: boolean }) => Query;
  update: (patch: RunPatch) => Query;
  upsert: (row: RunPatch, options?: { onConflict?: string; ignoreDuplicates?: boolean }) => Query;
};

type HiveSchema = { from: (table: string) => Query };

type TableClient = DocumentReadRpcClient & { schema: (name: string) => HiveSchema };

export type TableProcessDeps = {
  readonly client: DocumentReadRpcClient;
  readonly planner: PlannerDeps;
  readonly dispatch: Dispatch;
  readonly correlationId?: string;
  readonly invocationStartedAt?: number;
  readonly clock?: () => number;
  readonly loadCatalog?: () => { tableExtract: { id: string; digest: string; systemPrompt: string; task: "table_extract"; userTemplate: string } };
  readonly sleep?: (ms: number) => Promise<void>;
  readonly callPlannerImpl?: typeof defaultCallPlanner;
  readonly db?: TableDb;
};

type WorkPart = {
  documentId: string;
  fileName: string;
  pageSetDigest: string;
  totalPages: number;
  pageRange: string;
  pages: PageText[];
};

type CallStat = {
  documentId: string;
  pageRange: string;
  attempt: number;
  outcome: string;
  inputTokens: number | null;
  outputTokens: number | null;
  latencyMs: number;
  finishReason: string | null;
  modelAlias: string | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function hiveError(error: unknown): HiveError | null {
  if (!error || typeof error !== "object" || !("errorCode" in error)) return null;
  return error as HiveError;
}

function rangeOf(pages: readonly PageText[]): string {
  const first = pages[0]!.pageNumber;
  const last = pages[pages.length - 1]!.pageNumber;
  return first === last ? String(first) : `${first}-${last}`;
}

function rowsOf(data: unknown): Record<string, unknown>[] {
  return Array.isArray(data) ? data.flatMap((item) => (asRecord(item) ? [item] : [])) : [];
}

export function supabaseTableDb(client: TableClient): TableDb {
  const hive = () => client.schema("hive");
  async function readCachedParts(input: {
    hiveId: string;
    extractionDigest: string;
    documentId: string;
    pageSetDigest: string;
  }): Promise<TablePart[]> {
    const { data, error } = await hive()
      .from("table_extract_parts")
      .select("part")
      .eq("hive_id", input.hiveId)
      .eq("extraction_digest", input.extractionDigest)
      .eq("source_document_id", input.documentId)
      .eq("page_set_digest", input.pageSetDigest);
    if (error) return [];
    return rowsOf(data).flatMap((row) => (asRecord(row.part) ? [row.part as TablePart] : []));
  }
  return {
    async claim(tableRunId) {
      const { data, error } = await client.rpc("claim_table_run", { p_table_run_id: tableRunId });
      if (error) return null;
      return asRecord(data);
    },
    async correlationId(tableRunId) {
      const { data, error } = await hive().from("table_runs").select("correlation_id").eq("id", tableRunId);
      if (error) return null;
      const row = rowsOf(data)[0];
      return typeof row?.correlation_id === "string" ? row.correlation_id : null;
    },
    async pages(documentId, pageSetDigest) {
      const { data, error } = await hive()
        .from("document_pages")
        .select("page_number, page_text")
        .eq("source_document_id", documentId)
        .eq("page_set_digest", pageSetDigest)
        .order("page_number", { ascending: true });
      if (error) return [];
      return rowsOf(data).flatMap((row) => {
        const pageNumber = row.page_number;
        if (typeof pageNumber !== "number") return [];
        return [{ pageNumber, text: typeof row.page_text === "string" ? row.page_text : "" }];
      });
    },
    async cachedParts(input) {
      return readCachedParts(input);
    },
    async savePart(input) {
      await hive().from("table_extract_parts").upsert(
        {
          hive_id: input.hiveId,
          source_document_id: input.documentId,
          page_set_digest: input.pageSetDigest,
          extraction_digest: input.extractionDigest,
          page_range: input.pageRange,
          part: input.part,
          stats: input.part.stats,
          model_alias: input.modelAlias,
        },
        { onConflict: "hive_id,extraction_digest,source_document_id,page_set_digest,page_range", ignoreDuplicates: true },
      );
    },
    async loadParts(hiveId, extractionDigest, documents) {
      const parts: TablePart[] = [];
      for (const document of documents) {
        parts.push(...await readCachedParts({
          hiveId,
          extractionDigest,
          documentId: document.documentId,
          pageSetDigest: document.pageSetDigest,
        }));
      }
      return parts;
    },
    async touch(tableRunId, leaseToken) {
      const { data, error } = await hive()
        .from("table_runs")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", tableRunId)
        .eq("lease_token", leaseToken)
        .select("id");
      return !error && rowsOf(data).length > 0;
    },
    async write(tableRunId, leaseToken, patch) {
      const { data, error } = await hive()
        .from("table_runs")
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("id", tableRunId)
        .eq("lease_token", leaseToken)
        .select("id");
      return !error && rowsOf(data).length > 0;
    },
  };
}

function unreadFromStats(
  stats: Record<string, unknown> | null,
  documents: readonly SnapshotDocument[],
): Map<string, { page: number; reason: string }[]> {
  const unread = new Map<string, { page: number; reason: string }[]>();
  for (const document of documents) unread.set(document.sourceDocumentId, []);
  const raw = asRecord(stats?.pagesUnread);
  if (!raw) return unread;
  const allowed = new Set(documents.map((document) => document.sourceDocumentId));
  for (const [documentId, value] of Object.entries(raw)) {
    if (!allowed.has(documentId) || !Array.isArray(value)) continue;
    const list = unread.get(documentId)!;
    const seen = new Set<number>();
    for (const item of value) {
      const row = asRecord(item);
      if (!row || typeof row.page !== "number" || !Number.isInteger(row.page) || typeof row.reason !== "string") continue;
      if (seen.has(row.page)) continue;
      seen.add(row.page);
      list.push({ page: row.page, reason: row.reason });
    }
  }
  return unread;
}

function failureLog(error: unknown): { errorCode: string } | { exceptionType: string } {
  const coded = hiveError(error);
  if (coded && /^[A-Z][A-Z0-9_]*$/.test(coded.errorCode)) return { errorCode: coded.errorCode };
  const name = error instanceof Error ? error.name : "";
  return { exceptionType: name || "Unknown" };
}

function documentsOf(snapshot: unknown): SnapshotDocument[] {
  const record = asRecord(snapshot);
  const documents = Array.isArray(record?.documents) ? record.documents : [];
  return documents.flatMap((item) => {
    const row = asRecord(item);
    if (!row || typeof row.sourceDocumentId !== "string" || typeof row.fileName !== "string") return [];
    const total = typeof row.totalPhysicalPages === "number" ? row.totalPhysicalPages : 0;
    const digest = typeof row.pageSetDigest === "string" ? row.pageSetDigest : "";
    return [{ sourceDocumentId: row.sourceDocumentId, fileName: row.fileName, totalPhysicalPages: total, pageSetDigest: digest }];
  });
}

export async function processTableRun(deps: TableProcessDeps, tableRunId: string): Promise<void> {
  const db = deps.db ?? supabaseTableDb(deps.client as unknown as TableClient);
  const clock = deps.clock ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const plan = deps.callPlannerImpl ?? defaultCallPlanner;
  let correlationId = deps.correlationId ?? "";
  try {
    const claimed = await db.claim(tableRunId);
    if (!claimed || claimed.claimed !== true || typeof claimed.leaseToken !== "string") return;
    const leaseToken = claimed.leaseToken;
    const tableRun = asRecord(claimed.tableRun);
    const hiveId = typeof tableRun?.hiveId === "string" ? tableRun.hiveId : "";
    const correlationFromRun = await db.correlationId(tableRunId);
    if (correlationFromRun) correlationId = correlationFromRun;
    const validated = validateTableSpec(claimed.spec);
    if (!validated.ok || !hiveId) {
      await finish(db, tableRunId, leaseToken, "TABLE_SPEC_INVALID", "This table spec is not valid.", null, claimed);
      return;
    }
    const spec = validated.value;
    const catalog = (deps.loadCatalog ?? loadPromptCatalog)();
    const caseDate = typeof claimed.caseDate === "string" ? claimed.caseDate.slice(0, 10) : null;
    const documents = documentsOf(claimed.sourceSnapshot);
    const extractionDigest = typeof claimed.extractionDigest === "string" ? claimed.extractionDigest : "";
    const inFlight: Record<string, string> = { ...(asRecord(claimed.inFlight) as Record<string, string> | null ?? {}) };
    const calls: CallStat[] = [];
    const priorStats = asRecord(claimed.stats);
    if (Array.isArray(priorStats?.calls)) {
      for (const item of priorStats.calls) {
        const row = asRecord(item);
        if (row) calls.push(row as CallStat);
      }
    }
    let partsFromCache = typeof priorStats?.partsFromCache === "number" ? priorStats.partsFromCache : 0;
    let partsRun = typeof priorStats?.partsRun === "number" ? priorStats.partsRun : 0;
    const unread = unreadFromStats(priorStats, documents);
    const covered = new Map<string, Set<number>>();
    for (const document of documents) covered.set(document.sourceDocumentId, new Set());
    const queue: WorkPart[] = [];
    let partsTotal = 0;
    let partsDone = 0;
    const startedAt = deps.invocationStartedAt ?? clock();
    const handoffAt = startedAt + MAX_DURATION_MS - HANDOFF_MARGIN_MS;
    let lost = false;

    const statsBody = () => ({
      calls: calls.slice(-MAX_CALLS),
      pagesUnread: Object.fromEntries([...unread].map(([id, pages]) => [id, pages])),
      partsFromCache,
      partsRun,
    });
    const progressBody = () => ({
      documentsTotal: documents.length,
      documentsDone: documents.filter((document) => documentDone(document)).length,
      partsTotal,
      partsDone,
    });
    function documentDone(document: SnapshotDocument): boolean {
      const pages = new Set<number>();
      for (const page of covered.get(document.sourceDocumentId) ?? []) {
        if (page >= 1 && page <= document.totalPhysicalPages) pages.add(page);
      }
      for (const item of unread.get(document.sourceDocumentId) ?? []) {
        if (item.page >= 1 && item.page <= document.totalPhysicalPages) pages.add(item.page);
      }
      return document.totalPhysicalPages > 0 && pages.size >= document.totalPhysicalPages && !queue.some((part) => part.documentId === document.sourceDocumentId);
    }
    async function persist(extra: RunPatch = {}): Promise<boolean> {
      if (lost) return false;
      const ok = await db.write(tableRunId, leaseToken, { ...extra, in_flight: inFlight, progress: progressBody(), stats: statsBody() });
      if (!ok) lost = true;
      return ok;
    }
    function cover(part: WorkPart): void {
      const set = covered.get(part.documentId);
      for (const page of part.pages) set?.add(page.pageNumber);
    }
    function markUnread(part: WorkPart, reason: string): void {
      const list = unread.get(part.documentId);
      if (!list) return;
      for (const page of part.pages) {
        if (!list.some((item) => item.page === page.pageNumber)) list.push({ page: page.pageNumber, reason });
      }
      delete inFlight[`${part.documentId}:${part.pageRange}`];
      partsDone += 1;
    }
    function enqueue(part: WorkPart): void {
      partsTotal += 1;
      queue.push(part);
    }

    const cachedByDoc = new Map<string, Map<string, TablePart>>();
    for (const document of documents) {
      const cached = await db.cachedParts({
        hiveId,
        extractionDigest,
        documentId: document.sourceDocumentId,
        pageSetDigest: document.pageSetDigest,
      });
      cachedByDoc.set(document.sourceDocumentId, new Map(cached.map((part) => [part.pageRange, part])));
      const coveredPages = covered.get(document.sourceDocumentId)!;
      for (const part of cached) {
        for (const page of part.pagesGiven) {
          if (Number.isInteger(page)) coveredPages.add(page);
        }
        partsFromCache += 1;
        partsTotal += 1;
        partsDone += 1;
      }
      const loaded = await db.pages(document.sourceDocumentId, document.pageSetDigest);
      const byNumber = new Map(loaded.map((page) => [page.pageNumber, page]));
      const missing = unread.get(document.sourceDocumentId)!;
      for (let page = 1; page <= document.totalPhysicalPages; page += 1) {
        if (!byNumber.has(page) && !missing.some((item) => item.page === page)) missing.push({ page, reason: "missing" });
      }
      const skip = new Set<number>([...coveredPages, ...missing.map((item) => item.page)]);
      const present = [...byNumber.values()].filter((page) => !skip.has(page.pageNumber));
      for (const planned of planTableParts(present, spec.pageBatch)) {
        enqueue({
          documentId: document.sourceDocumentId,
          fileName: document.fileName,
          pageSetDigest: document.pageSetDigest,
          totalPages: document.totalPhysicalPages,
          pageRange: planned.pageRange,
          pages: planned.pages,
        });
      }
    }

    let handedOff = false;
    const runPart = async (part: WorkPart): Promise<"done" | "handoff" | "lost"> => {
      const partKey = `${part.documentId}:${part.pageRange}`;
      let resumeJobId: string | undefined = inFlight[partKey];
      let note = "";
      let parseRetries = 0;
      let timeoutRetries = 0;
      let unavailableRetries = 0;
      let attempt = 0;
      const base = renderTableExtractUserMessage(catalog.tableExtract.userTemplate, spec, {
        fileName: part.fileName,
        documentId: part.documentId,
        pageRange: renderPageRange({ pageRange: part.pageRange, pages: part.pages }, part.totalPages),
        pageCount: part.totalPages,
        pages: part.pages,
      });
      const split = (reason: "too_dense" | "unreadable_answer"): "done" => {
        delete inFlight[partKey];
        if (part.pages.length <= 1) {
          markUnread(part, reason);
          return "done";
        }
        const mid = Math.ceil(part.pages.length / 2);
        const halves = [part.pages.slice(0, mid), part.pages.slice(mid)];
        partsTotal += 1;
        const pending: WorkPart[] = [];
        for (const pages of halves) {
          const child: WorkPart = { ...part, pages, pageRange: rangeOf(pages) };
          const hit = cachedByDoc.get(child.documentId)?.get(child.pageRange);
          if (hit) {
            partsFromCache += 1;
            partsDone += 1;
            cover(child);
          } else pending.push(child);
        }
        for (const child of pending.reverse()) queue.unshift(child);
        return "done";
      };
      for (;;) {
        if (!(await db.touch(tableRunId, leaseToken))) return "lost";
        attempt += 1;
        let result: PlannerCallResult;
        try {
          result = await plan(deps.planner, {
            prompt: catalog.tableExtract,
            userPayload: { message: base + note },
            correlationId,
            processingRunId: tableRunId,
            forceAsyncJob: true,
            asyncJob: {
              ...(resumeJobId ? { resumeJobId } : {}),
              onJobSubmitted: async (jobId: string) => {
                inFlight[partKey] = jobId;
                resumeJobId = jobId;
                if (!(await persist())) throw new PlannerJobHandoffError(jobId, "table_extract");
              },
              resolveRemainingMs: () => handoffAt - clock(),
            },
          });
        } catch (error) {
          if (error instanceof PlannerJobHandoffError) {
            inFlight[partKey] = error.jobId;
            return "handoff";
          }
          const coded = hiveError(error);
          const code: string = coded?.errorCode ?? "";
          const diagnostic = coded?.diagnosticReason ?? "";
          record(part, attempt, code || "error", null, null, 0, null);
          if (code === "MODEL_OUTPUT_INVALID" && diagnostic === TRUNCATION_REASON) return split("too_dense");
          if (code === "MODEL_TIMEOUT") {
            if (part.pages.length > 1) return split("unreadable_answer");
            if (timeoutRetries < 1) {
              timeoutRetries += 1;
              continue;
            }
            markUnread(part, "timeout");
            return "done";
          }
          if (code === "MODEL_UNAVAILABLE" || code === "DEPENDENCY_UNAVAILABLE") {
            if (unavailableRetries < 1) {
              unavailableRetries += 1;
              await sleep(5_000);
              continue;
            }
            markUnread(part, "model_unavailable");
            return "done";
          }
          if (parseRetries < 1) {
            parseRetries += 1;
            note = RETRY_NOTE(diagnostic || "unreadable");
            continue;
          }
          return split("unreadable_answer");
        }
        resumeJobId = undefined;
        record(part, attempt, "answered", result.usage.promptTokens, result.usage.completionTokens, result.roundTripMs, result.finishReason, result.modelAlias);
        if (result.finishReason === "length" || result.finishReason === "max_tokens") return split("too_dense");
        const answer = validateTableAnswer(result.contentJson, spec, part.pages.map((page) => page.pageNumber));
        if (!answer.ok) {
          if (parseRetries < 1) {
            parseRetries += 1;
            note = RETRY_NOTE("unreadable");
            continue;
          }
          return split("unreadable_answer");
        }
        const verified = verifyTableAnswer(answer.value, spec, part.pages.map((page) => ({ pageNumber: page.pageNumber, text: page.text })), {
          id: part.documentId,
          fileName: part.fileName,
        }, part.pageRange, answer.malformed);
        if (!(await db.touch(tableRunId, leaseToken))) return "lost";
        await db.savePart({
          hiveId,
          documentId: part.documentId,
          pageSetDigest: part.pageSetDigest,
          extractionDigest,
          pageRange: part.pageRange,
          part: verified.part,
          modelAlias: result.modelAlias,
        });
        delete inFlight[partKey];
        cover(part);
        partsDone += 1;
        partsRun += 1;
        cachedByDoc.get(part.documentId)?.set(part.pageRange, verified.part);
        emitStructuredEvent({
          eventName: "table.part_finished",
          severity: "INFO",
          timestamp: new Date(clock()).toISOString(),
          component: "tables",
          operation: "table_extract",
          correlationId,
          hiveId,
          processingRunId: tableRunId,
          sourceDocumentId: part.documentId,
          pageRange: part.pageRange,
          attempt,
          inputCount: result.usage.promptTokens ?? 0,
          outputCount: result.usage.completionTokens ?? 0,
          durationMs: result.roundTripMs,
          status: "ok",
        });
        return "done";
      }
    };

    function record(
      part: WorkPart,
      attempt: number,
      outcome: string,
      inputTokens: number | null,
      outputTokens: number | null,
      latencyMs: number | null,
      finishReason: string | null,
      modelAlias: string | null = null,
    ): void {
      calls.push({
        documentId: part.documentId,
        pageRange: part.pageRange,
        attempt,
        outcome,
        inputTokens,
        outputTokens,
        latencyMs: latencyMs ?? 0,
        finishReason,
        modelAlias,
      });
      if (calls.length > MAX_CALLS) calls.splice(0, calls.length - MAX_CALLS);
    }

    let running = 0;
    await new Promise<void>((resolve) => {
      const kick = () => {
        if (lost || handedOff) {
          if (running === 0) resolve();
          return;
        }
        if (clock() >= handoffAt) {
          if (running === 0) {
            handedOff = true;
            resolve();
          }
          return;
        }
        while (running < CONCURRENCY && queue.length > 0 && clock() < handoffAt) {
          const part = queue.shift()!;
          running += 1;
          void runPart(part).then((outcome) => {
            if (outcome === "handoff") handedOff = true;
            if (outcome === "lost") lost = true;
          }).finally(() => {
            running -= 1;
            if (!lost && !handedOff) void persist();
            kick();
          });
        }
        if (running === 0 && queue.length === 0) resolve();
      };
      kick();
    });

    if (lost) return;
    if (handedOff || (clock() >= handoffAt && queue.length > 0)) {
      const released = await db.write(tableRunId, leaseToken, {
        in_flight: inFlight,
        progress: progressBody(),
        stats: statsBody(),
        lease_token: null,
        lease_expires_at: null,
      });
      if (released) await deps.dispatch({ kind: "table", id: tableRunId }, correlationId);
      return;
    }
    if (!(await persist())) return;
    const loaded = await db.loadParts(hiveId, extractionDigest, documents.map((document) => ({
      documentId: document.sourceDocumentId,
      pageSetDigest: document.pageSetDigest,
    })));
    const selected = selectNonOverlappingParts(loaded);
    for (const document of documents) {
      const have = new Set(selected.filter((part) => part.documentId === document.sourceDocumentId).flatMap((part) => part.pagesGiven));
      const list = unread.get(document.sourceDocumentId)!;
      for (let page = 1; page <= document.totalPhysicalPages; page += 1) {
        if (!have.has(page) && !list.some((item) => item.page === page)) list.push({ page, reason: "missing" });
      }
    }
    const failedPages: Record<string, { page: number; reason: string }[]> = Object.fromEntries(unread);
    const table = assembleTable(
      spec,
      caseDate,
      documents.map((document) => ({ documentId: document.sourceDocumentId, fileName: document.fileName, totalPages: document.totalPhysicalPages })),
      selected,
      failedPages,
    );
    const totalPages = documents.reduce((sum, document) => sum + document.totalPhysicalPages, 0);
    const unreadPages = [...unread.values()].reduce((sum, pages) => sum + pages.length, 0);
    if (totalPages > 0 && unreadPages * 2 > totalPages) {
      await finish(db, tableRunId, leaseToken, "TABLE_EXTRACT_FAILED", "We could not read enough of these documents to build the table. You can try again.", null, claimed, statsBody(), progressBody());
      return;
    }
    await finish(db, tableRunId, leaseToken, null, null, table, claimed, statsBody(), progressBody());
  } catch (error) {
    emitStructuredEvent({
      eventName: "table.run_error",
      severity: "ERROR",
      timestamp: new Date().toISOString(),
      component: "tables",
      operation: "table_extract",
      correlationId,
      processingRunId: tableRunId,
      ...failureLog(error),
    });
  }
}

async function finish(
  db: TableDb,
  tableRunId: string,
  leaseToken: string,
  errorCode: string | null,
  errorMessage: string | null,
  result: ExtractedTable | null,
  claimed: Record<string, unknown>,
  stats?: unknown,
  progress?: unknown,
): Promise<void> {
  const now = new Date().toISOString();
  await db.write(tableRunId, leaseToken, {
    status: errorCode ? "FAILED" : "SUCCEEDED",
    result,
    error_code: errorCode,
    error_message_safe: errorMessage,
    finished_at: now,
    lease_token: null,
    lease_expires_at: null,
    in_flight: {},
    ...(stats ? { stats } : { stats: claimed.stats ?? {} }),
    ...(progress ? { progress } : {}),
  });
}
