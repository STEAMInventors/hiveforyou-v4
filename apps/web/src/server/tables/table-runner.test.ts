import { createHiveError, validateTableSpec, type TablePart } from "@hiveforyou/contracts";
import { describe, expect, it, vi } from "vitest";

import type { PlannerCallResult } from "@/server/study-preparation/planner-client";
import { PlannerJobHandoffError } from "@/server/study-preparation/planner-async-jobs";

import { processTableRun, supabaseTableDb, type TableDb, type TableProcessDeps } from "./table-runner";

const HIVE = "11111111-1111-4111-8111-111111111111";
const RUN = "cccccccc-0000-4000-8000-000000000001";
const DOC = "dddddddd-0000-4000-8000-000000000002";

const spec = validateTableSpec({
  schema: "hive.table-spec/1",
  id: "shipments",
  title: "Shipments",
  rowIs: "one shipment",
  shape: "party",
  pageBatch: 1,
  columns: [{ key: "name", header: "Name", type: "text", source: "read", required: true }],
});
if (!spec.ok) throw new Error(spec.errors.join("\n"));

function answer(page: number, text: string) {
  return {
    rows: [{ evidence: [{ page, quote: text }], cells: { name: { asWritten: text, value: text } } }],
    pagesWithNoRows: [],
    instructionsIgnored: [],
  };
}

function completion(contentJson: unknown, finishReason: string | null = "stop"): PlannerCallResult {
  return {
    task: "table_extract",
    modelAlias: "harvester",
    resolvedModel: "synthetic",
    contentJson,
    usage: { promptTokens: 10, completionTokens: 4, totalTokens: 14 },
    latencyMs: 5,
    finishReason,
    roundTripMs: 8,
  };
}

function memory(
  pages: { pageNumber: number; text: string }[],
  options: {
    inFlight?: Record<string, string>;
    table?: typeof spec.value;
    failTouch?: boolean;
    stats?: unknown;
    seeded?: { pageSetDigest: string; part: TablePart }[];
  } = {},
) {
  const table = options.table ?? spec.value;
  const saved: TablePart[] = [];
  const stored: { pageSetDigest: string; part: TablePart }[] = [...(options.seeded ?? [])];
  let lease: string | null = "lease-1";
  let stats: unknown = options.stats ?? {};
  let inFlight: Record<string, string> = { ...(options.inFlight ?? {}) };
  const writes: Record<string, unknown>[] = [];
  const db: TableDb = {
    async claim() {
      return {
        claimed: true,
        leaseToken: "lease-1",
        tableRun: { hiveId: HIVE },
        spec: table,
        caseDate: null,
        sourceSnapshot: { documents: [{ sourceDocumentId: DOC, fileName: "notes.txt", totalPhysicalPages: pages.length, pageSetDigest: "digest" }] },
        extractionDigest: "sha256:" + "ab".repeat(32),
        inFlight: { ...inFlight },
        stats,
      };
    },
    async correlationId() {
      return "corr-1";
    },
    async pages() {
      return pages;
    },
    async cachedParts(input) {
      return stored.filter((item) => item.part.documentId === input.documentId && item.pageSetDigest === input.pageSetDigest).map((item) => item.part);
    },
    async savePart(input) {
      saved.push(input.part);
      stored.push({ pageSetDigest: input.pageSetDigest, part: input.part });
    },
    async loadParts(_hiveId, _extractionDigest, documents) {
      return stored
        .filter((item) => documents.some((document) => document.documentId === item.part.documentId && document.pageSetDigest === item.pageSetDigest))
        .map((item) => item.part);
    },
    async touch() {
      if (options.failTouch) return false;
      return lease === "lease-1";
    },
    async write(_id, token, patch) {
      if (token !== lease) return false;
      writes.push(patch);
      if ("lease_token" in patch) lease = (patch.lease_token as string | null) ?? null;
      if ("stats" in patch) stats = patch.stats;
      if ("in_flight" in patch && patch.in_flight && typeof patch.in_flight === "object") {
        inFlight = { ...(patch.in_flight as Record<string, string>) };
      }
      return true;
    },
  };
  return { db, saved, writes };
}

function cachedPart(pageRange: string, pagesGiven: number[], text: string): TablePart {
  const page = pagesGiven[0] ?? 1;
  return {
    documentId: DOC,
    fileName: "notes.txt",
    pageRange,
    pagesGiven,
    documentDate: null,
    rows: [{
      cells: { name: { value: text, asWritten: text, status: "ok", flags: [], source: { page, quote: text } } },
      evidence: [{ page, quote: text }],
      position: 0,
    }],
    pagesWithNoRows: [],
    instructionsIgnored: [],
    stats: { rowsProposed: 1, rowsKept: 1, cellsProposed: 1, cellsKept: 1, droppedByReason: {}, malformed: {} },
  };
}

function pageRangeOf(payload: unknown): string {
  const message = String((payload as { userPayload: { message: string } }).userPayload.message);
  return /pages (.+) of/.exec(message)?.[1] ?? "";
}

function deps(db: TableDb, call: TableProcessDeps["callPlannerImpl"], clock = () => 0, sleep: (ms: number) => Promise<void> = async () => undefined): TableProcessDeps {
  return {
    client: { rpc: async () => ({ data: null, error: null }) },
    planner: { getConfig: () => { throw new Error("unused"); } },
    dispatch: async () => true,
    correlationId: "corr-1",
    invocationStartedAt: 0,
    clock,
    sleep,
    db,
    loadCatalog: () => ({
      tableExtract: {
        task: "table_extract",
        id: "hive-table-extract/1",
        digest: "sha256:" + "cd".repeat(32),
        systemPrompt: "Read.",
        userTemplate: "Table: {{title}}\nOne row is: {{rowIs}}\nInstructions from the professional: {{instructions}}\nColumns (JSON): {{columns}}\nDocument: {{fileName}} (id {{documentId}}), pages {{pageRange}} of {{pageCount}}\n\n{{pages}}",
      },
    }),
    callPlannerImpl: call,
  };
}

describe("processTableRun", () => {
  it("writes a result and clears the lease", async () => {
    const store = memory([{ pageNumber: 1, text: "Northwind" }]);
    const calls: unknown[] = [];
    const dispatched: unknown[] = [];
    const base = deps(store.db, async (_planner, input) => {
      calls.push(input.userPayload);
      return completion(answer(1, "Northwind"));
    });
    await processTableRun({ ...base, dispatch: async (item) => { dispatched.push(item); return true; } }, RUN);
    const last = store.writes.at(-1);
    expect(last?.status).toBe("SUCCEEDED");
    expect(last?.lease_token).toBeNull();
    expect((last?.result as { rows: unknown[] }).rows).toHaveLength(1);
    expect(dispatched).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it("skips a part already in the cache", async () => {
    const store = memory([{ pageNumber: 1, text: "Northwind" }]);
    await processTableRun(deps(store.db, async () => completion(answer(1, "Northwind"))), RUN);
    const calls: unknown[] = [];
    await processTableRun(deps(store.db, async () => {
      calls.push(true);
      return completion(answer(1, "Northwind"));
    }), RUN);
    expect(calls).toEqual([]);
    expect(store.saved).toHaveLength(1);
  });

  it("keeps at most two parts in flight", async () => {
    const pages = [1, 2, 3, 4].map((pageNumber) => ({ pageNumber, text: `Name ${pageNumber}` }));
    const store = memory(pages);
    let active = 0;
    let max = 0;
    await processTableRun(deps(store.db, async () => {
      active += 1;
      max = Math.max(max, active);
      await new Promise((resolve) => setTimeout(resolve, 15));
      active -= 1;
      const page = pages[store.saved.length] ?? pages[0]!;
      return completion(answer(page.pageNumber, page.text));
    }), RUN);
    expect(max).toBeLessThanOrEqual(2);
    expect(max).toBe(2);
    expect(store.saved).toHaveLength(4);
  });

  it("hands off at the deadline and resumes the saved job", async () => {
    const store = memory([{ pageNumber: 1, text: "Northwind" }], { inFlight: { [`${DOC}:1`]: "job-9" } });
    const resumed: string[] = [];
    const dispatched: unknown[] = [];
    await processTableRun({
      ...deps(store.db, async (_planner, input) => {
        resumed.push(input.asyncJob?.resumeJobId ?? "");
        throw new PlannerJobHandoffError("job-9", "table_extract");
      }, () => 0),
      dispatch: async (item) => {
        dispatched.push(item);
        return true;
      },
    }, RUN);
    expect(resumed).toEqual(["job-9"]);
    expect(dispatched).toEqual([{ kind: "table", id: RUN }]);
    expect(store.writes.at(-1)?.lease_token).toBeNull();
    expect(store.writes.at(-1)?.in_flight).toEqual({ [`${DOC}:1`]: "job-9" });
  });

  it("splits a truncated range down to one page and records too_dense", async () => {
    const store = memory([{ pageNumber: 1, text: "Northwind" }, { pageNumber: 2, text: "Southwind" }], {
      table: { ...spec.value, pageBatch: 2 },
    });
    const ranges: string[] = [];
    await processTableRun(deps(store.db, async (_planner, input) => {
      const message = String((input.userPayload as { message: string }).message);
      ranges.push(/pages (.+) of/.exec(message)?.[1] ?? "");
      return completion(answer(1, "Northwind"), "length");
    }), RUN);
    expect(ranges).toContain("all");
    expect(store.saved).toHaveLength(0);
    const failed = store.writes.find((write) => write.status === "FAILED");
    const stats = (failed?.stats ?? store.writes.at(-1)?.stats) as { pagesUnread: Record<string, { reason: string }[]> };
    const reasons = stats.pagesUnread[DOC]?.map((item) => item.reason) ?? [];
    expect(reasons).toContain("too_dense");
  });

  it("stops without writing when the lease is lost", async () => {
    const store = memory([{ pageNumber: 1, text: "Northwind" }], { failTouch: true });
    let called = false;
    await processTableRun(deps(store.db, async () => {
      called = true;
      return completion(answer(1, "Northwind"));
    }), RUN);
    expect(called).toBe(false);
    expect(store.saved).toHaveLength(0);
  });

  it("fails when more than half the pages are unread", async () => {
    const store = memory([{ pageNumber: 1, text: "Northwind" }, { pageNumber: 2, text: "Southwind" }]);
    let slept = 0;
    await processTableRun(deps(store.db, async () => {
      throw createHiveError({
        errorCode: "MODEL_UNAVAILABLE",
        category: "DEPENDENCY",
        stage: "ANALYZE",
        retryable: true,
        safeMessage: "The model is unavailable.",
        correlationId: "corr-1",
      });
    }, () => 0, async (ms) => { slept += ms; }), RUN);
    expect(slept).toBe(10_000);
    const failed = store.writes.find((write) => write.status === "FAILED");
    expect(failed?.error_code).toBe("TABLE_EXTRACT_FAILED");
    expect(failed?.error_message_safe).toBe("We could not read enough of these documents to build the table. You can try again.");
    expect(failed?.lease_token).toBeNull();
  });

  it("leaves a part cached under another page set out of the result", async () => {
    const store = memory([{ pageNumber: 1, text: "Fresh" }], {
      seeded: [{ pageSetDigest: "old-digest", part: cachedPart("1", [1], "Stale") }],
    });
    await processTableRun(deps(store.db, async () => completion(answer(1, "Fresh"))), RUN);
    const result = store.writes.at(-1)?.result as { rows: { cells: { name: { value: string } } }[] };
    expect(result.rows.map((row) => row.cells.name.value)).toEqual(["Fresh"]);
  });

  it("does not call the model again after a split caches every page", async () => {
    const pages = [1, 2, 3].map((pageNumber) => ({ pageNumber, text: `Name ${pageNumber}` }));
    const store = memory(pages, { table: { ...spec.value, pageBatch: 3 } });
    let now = 0;
    let children = 0;
    const ranges: string[] = [];
    await processTableRun(deps(store.db, async (_planner, input) => {
      const range = pageRangeOf(input);
      ranges.push(range);
      if (range === "all") return completion(answer(1, "Name 1"), "length");
      children += 1;
      if (children >= 2) now = 300_000;
      const page = range === "1-2" ? 1 : 3;
      return completion(answer(page, `Name ${page}`));
    }, () => now), RUN);
    expect(ranges[0]).toBe("all");
    expect([...ranges.slice(1)].sort()).toEqual(["1-2", "3"]);
    expect(store.saved.map((part) => part.pageRange).sort()).toEqual(["1-2", "3"]);
    expect(store.writes.some((write) => write.status === "SUCCEEDED")).toBe(false);

    const later: string[] = [];
    await processTableRun(deps(store.db, async (_planner, input) => {
      later.push(pageRangeOf(input));
      return completion(answer(1, "Name 1"));
    }, () => 0), RUN);
    expect(later).toEqual([]);
  });

  it("plans only the pages cached parts do not cover", async () => {
    const pages = [1, 2, 3, 4, 5, 6].map((pageNumber) => ({ pageNumber, text: `Line ${pageNumber}` }));
    const store = memory(pages, {
      table: { ...spec.value, pageBatch: 8 },
      seeded: [
        { pageSetDigest: "digest", part: cachedPart("1-3", [1, 2, 3], "Line 1") },
        { pageSetDigest: "digest", part: cachedPart("5", [5], "Line 5") },
      ],
    });
    const ranges: string[] = [];
    await processTableRun(deps(store.db, async (_planner, input) => {
      const range = pageRangeOf(input);
      ranges.push(range);
      return completion(answer(Number(range), `Line ${range}`));
    }), RUN);
    expect([...ranges].sort()).toEqual(["4", "6"]);
    expect(store.writes.at(-1)?.progress).toMatchObject({ partsTotal: 4, partsDone: 4 });
  });

  it("keeps a too_dense page unread on the next invocation", async () => {
    const pages = [1, 2, 3].map((pageNumber) => ({ pageNumber, text: `Name ${pageNumber}` }));
    const store = memory(pages);
    await processTableRun(deps(store.db, async (_planner, input) => {
      const range = pageRangeOf(input);
      if (range === "1") return completion(answer(1, "Name 1"), "length");
      return completion(answer(Number(range), `Name ${range}`));
    }), RUN);
    const sent: string[] = [];
    await processTableRun(deps(store.db, async (_planner, input) => {
      sent.push(pageRangeOf(input));
      return completion(answer(1, "Name 1"));
    }), RUN);
    expect(sent).toEqual([]);
    const result = store.writes.at(-1)?.result as { documents: { pagesUnread: { page: number; reason: string }[] }[] };
    expect(result.documents[0]?.pagesUnread).toEqual([{ page: 1, reason: "too_dense" }]);
  });

  it("logs a swallowed error name and not the message", async () => {
    const store = memory([{ pageNumber: 1, text: "Northwind" }]);
    const db: TableDb = {
      ...store.db,
      async claim() {
        throw new Error("Northwind page text");
      },
    };
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await processTableRun(deps(db, async () => completion(answer(1, "Northwind"))), RUN);
      const events = spy.mock.calls.map((call) => JSON.parse(String(call[0])) as Record<string, unknown>);
      const event = events.find((item) => item.eventName === "table.run_error");
      expect(event).toMatchObject({
        severity: "ERROR",
        component: "tables",
        operation: "table_extract",
        correlationId: "corr-1",
        processingRunId: RUN,
        exceptionType: "Error",
      });
      expect(JSON.stringify(event)).not.toContain("Northwind");
    } finally {
      spy.mockRestore();
    }
  });

  it("logs a swallowed error code and not the safe message", async () => {
    const store = memory([{ pageNumber: 1, text: "Northwind" }]);
    const db: TableDb = {
      ...store.db,
      async claim() {
        throw createHiveError({
          errorCode: "MODEL_TIMEOUT",
          category: "DEPENDENCY",
          stage: "ANALYZE",
          retryable: true,
          safeMessage: "The model timed out while reading the page.",
          correlationId: "corr-1",
        });
      },
    };
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await processTableRun(deps(db, async () => completion(answer(1, "Northwind"))), RUN);
      const events = spy.mock.calls.map((call) => JSON.parse(String(call[0])) as Record<string, unknown>);
      const event = events.find((item) => item.eventName === "table.run_error");
      expect(event).toMatchObject({ errorCode: "MODEL_TIMEOUT", processingRunId: RUN, correlationId: "corr-1" });
      expect(event).not.toHaveProperty("exceptionType");
      expect(JSON.stringify(event)).not.toContain("timed out while reading");
    } finally {
      spy.mockRestore();
    }
  });
});

describe("supabaseTableDb.loadParts", () => {
  it("reads each document with its page set and drops the other digest", async () => {
    const fresh = cachedPart("1", [1], "Fresh");
    const stale = cachedPart("1", [1], "Stale");
    const rows = [
      { documentId: DOC, pageSetDigest: "digest", part: fresh },
      { documentId: DOC, pageSetDigest: "old-digest", part: stale },
    ];
    const queries: Record<string, unknown>[] = [];
    const client = {
      async rpc() {
        return { data: null, error: null };
      },
      schema() {
        return {
          from() {
            const eqs: Record<string, unknown> = {};
            const query = {
              select() { return query; },
              eq(column: string, value: unknown) {
                eqs[column] = value;
                return query;
              },
              in() { return query; },
              order() { return query; },
              update() { return query; },
              upsert() { return query; },
              then(resolve: (value: { data: unknown; error: null }) => unknown, reject?: (reason: unknown) => unknown) {
                queries.push({ ...eqs });
                const data = rows
                  .filter((row) => row.documentId === eqs.source_document_id && row.pageSetDigest === eqs.page_set_digest)
                  .map((row) => ({ part: row.part }));
                return Promise.resolve({ data, error: null }).then(resolve, reject);
              },
            };
            return query;
          },
        };
      },
    };
    const loaded = await supabaseTableDb(client as never).loadParts(HIVE, "sha256:" + "ab".repeat(32), [
      { documentId: DOC, pageSetDigest: "digest" },
    ]);
    expect(loaded).toEqual([fresh]);
    expect(queries).toEqual([
      expect.objectContaining({ source_document_id: DOC, page_set_digest: "digest" }),
    ]);
  });
});
