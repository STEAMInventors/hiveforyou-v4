import { createHiveError, validateTableSpec, type TablePart } from "@hiveforyou/contracts";
import { describe, expect, it } from "vitest";

import type { PlannerCallResult } from "@/server/study-preparation/planner-client";
import { PlannerJobHandoffError } from "@/server/study-preparation/planner-async-jobs";

import { processTableRun, type TableDb, type TableProcessDeps } from "./table-runner";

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
  options: { inFlight?: Record<string, string>; table?: typeof spec.value; failTouch?: boolean } = {},
) {
  const table = options.table ?? spec.value;
  const saved: TablePart[] = [];
  let lease: string | null = "lease-1";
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
        inFlight: options.inFlight ?? {},
        stats: {},
      };
    },
    async correlationId() {
      return "corr-1";
    },
    async pages() {
      return pages;
    },
    async cachedParts() {
      return saved;
    },
    async savePart(input) {
      saved.push(input.part);
    },
    async loadParts() {
      return saved;
    },
    async touch() {
      if (options.failTouch) return false;
      return lease === "lease-1";
    },
    async write(_id, token, patch) {
      if (token !== lease) return false;
      writes.push(patch);
      if ("lease_token" in patch) lease = (patch.lease_token as string | null) ?? null;
      return true;
    },
  };
  return { db, saved, writes };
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
});
