import { validateTableSpec, type PlannerCompletion } from "@hiveforyou/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PlannerJobHandoffError } from "@/server/study-preparation/planner-async-jobs";
import type { PromptCatalog } from "@/server/study-preparation/prompt-catalog";

import { draftTableSpec } from "./table-drafts";

const HIVE = "11111111-1111-4111-8111-111111111111";
const REQUEST = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const catalog = {
  tableSpec: {
    task: "table_spec",
    id: "hive-table-spec/1",
    digest: "sha256:abc",
    systemPrompt: "system",
    userTemplate: "Request:\n{{request}}\nCurrent:\n{{currentSpec}}\nDocuments:\n{{documents}}",
  },
} as PromptCatalog;

const minimal = {
  schema: "hive.table-spec/1",
  id: "shipments",
  title: "Shipments",
  rowIs: "one shipment",
  shape: "party",
  columns: [{ key: "name", header: "Name", type: "text", source: "read", required: true }],
};

function completion(contentJson: unknown): PlannerCompletion & { roundTripMs: number } {
  return {
    task: "table_spec",
    modelAlias: "harvester",
    resolvedModel: null,
    contentJson,
    usage: { promptTokens: 10, completionTokens: 4, totalTokens: 14 },
    latencyMs: 20,
    finishReason: "stop",
    roundTripMs: 20,
  };
}

describe("draftTableSpec", () => {
  const rpc = vi.fn();
  const callPlanner = vi.fn();

  beforeEach(() => {
    rpc.mockReset();
    callPlanner.mockReset();
    vi.spyOn(console, "log").mockImplementation(() => {});
    rpc.mockResolvedValue({ data: [], error: null });
  });

  function draft(rawBody: unknown) {
    return draftTableSpec(
      { rpc },
      { hiveId: HIVE, rawBody, correlationId: REQUEST, userId: HIVE },
      {
        planner: { getConfig: () => ({ baseUrl: "http://planner", serviceToken: "t", timeoutMs: 1000 }) },
        callPlanner,
        documents: [{ fileName: "notes.pdf", pageCount: 2 }],
        catalog,
      },
    );
  }

  it("rejects a bad body and a spec that does not validate", async () => {
    expect((await draft({ request: "  ", currentSpec: null, requestId: REQUEST })).status).toBe(400);
    expect((await draft({ request: "rows", currentSpec: null, requestId: "nope" })).status).toBe(400);
    const bad = await draft({ request: "rows", currentSpec: { schema: "nope" }, requestId: REQUEST });
    expect(bad.status).toBe(400);
    expect(Array.isArray(bad.body.errors)).toBe(true);
    expect(callPlanner).not.toHaveBeenCalled();
  });

  it("answers 404 when the hive is not visible", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "hive_not_found" } });
    const result = await draft({ request: "one row per shipment", currentSpec: null, requestId: REQUEST });
    expect(result.status).toBe(404);
  });

  it("returns 422 with the first note when the draft is not a table", async () => {
    callPlanner.mockResolvedValue(completion({ schema: "hive.table-spec-draft/1", spec: null, notes: ["Say what one row is."] }));
    const result = await draft({ request: "hello", currentSpec: null, requestId: REQUEST });
    expect(result.status).toBe(422);
    expect(result.body.error).toBe("Say what one row is.");
    expect(callPlanner).toHaveBeenCalledTimes(1);
  });

  it("retries once and then returns 422 when the spec is still invalid", async () => {
    callPlanner.mockResolvedValue(completion({ schema: "hive.table-spec-draft/1", spec: { schema: "hive.table-spec/1" }, notes: [] }));
    const result = await draft({ request: "one row per shipment", currentSpec: null, requestId: REQUEST });
    expect(result.status).toBe(422);
    expect(result.body.error).toBe("We could not turn that into a table. Try saying what one row is and which columns you need.");
    expect(callPlanner).toHaveBeenCalledTimes(2);
    const second = String(callPlanner.mock.calls[1]?.[1].userPayload.message);
    expect(second).toContain("Your spec failed these checks.");
  });

  it("returns the validated spec and notes", async () => {
    callPlanner.mockResolvedValue(completion({
      schema: "hive.table-spec-draft/1",
      spec: minimal,
      notes: ["  Assumed a shipment is one row.  ", ""],
    }));
    const result = await draft({ request: "one row per shipment", currentSpec: null, requestId: REQUEST });
    expect(result.status).toBe(200);
    const validated = validateTableSpec(result.body.spec);
    expect(validated.ok).toBe(true);
    expect(result.body.notes).toEqual(["Assumed a shipment is one row."]);
    const logged = vi.mocked(console.log).mock.calls.map((call) => String(call[0])).join("\n");
    expect(logged).not.toContain("one row per shipment");
    expect(logged).not.toContain("Shipments");
  });

  it("maps a timeout to the long-draft message", async () => {
    callPlanner.mockRejectedValue(new PlannerJobHandoffError("job", "table_spec"));
    const result = await draft({ request: "one row per shipment", currentSpec: null, requestId: REQUEST });
    expect(result.status).toBe(503);
    expect(result.body.error).toBe("Drafting took too long. Please try again.");
  });

  it("maps other planner failures to unavailable", async () => {
    callPlanner.mockRejectedValue({ errorCode: "MODEL_UNAVAILABLE" });
    const result = await draft({ request: "one row per shipment", currentSpec: null, requestId: REQUEST });
    expect(result.status).toBe(503);
    expect(result.body.error).toBe("Drafting is not available right now. Please try again.");
  });

  it("gives the retry the time left minus 10 seconds", async () => {
    let now = 1_000_000;
    const timeouts: number[] = [];
    callPlanner.mockImplementation(async (_deps, input: { timeoutMs: number }) => {
      timeouts.push(input.timeoutMs);
      if (timeouts.length === 1) now += 100_000;
      return completion({ schema: "hive.table-spec-draft/1", spec: { schema: "hive.table-spec/1" }, notes: [] });
    });
    const result = await draftTableSpec(
      { rpc },
      { hiveId: HIVE, rawBody: { request: "one row per shipment", currentSpec: null, requestId: REQUEST }, correlationId: REQUEST, userId: HIVE },
      {
        planner: { getConfig: () => ({ baseUrl: "http://planner", serviceToken: "t", timeoutMs: 1000 }) },
        callPlanner,
        documents: [{ fileName: "notes.pdf", pageCount: 2 }],
        catalog,
        now: () => now,
      },
    );
    expect(result.status).toBe(422);
    expect(timeouts).toEqual([150_000, 55_000]);
    expect(result.body.error).toBe("We could not turn that into a table. Try saying what one row is and which columns you need.");
  });

  it("skips the retry when under 30 seconds are left", async () => {
    let now = 1_000_000;
    callPlanner.mockImplementation(async () => {
      now += 140_000;
      return completion({ schema: "hive.table-spec-draft/1", spec: { schema: "hive.table-spec/1" }, notes: [] });
    });
    const result = await draftTableSpec(
      { rpc },
      { hiveId: HIVE, rawBody: { request: "one row per shipment", currentSpec: null, requestId: REQUEST }, correlationId: REQUEST, userId: HIVE },
      {
        planner: { getConfig: () => ({ baseUrl: "http://planner", serviceToken: "t", timeoutMs: 1000 }) },
        callPlanner,
        documents: [{ fileName: "notes.pdf", pageCount: 2 }],
        catalog,
        now: () => now,
      },
    );
    expect(callPlanner).toHaveBeenCalledTimes(1);
    expect(result.status).toBe(422);
    expect(result.body.error).toBe("We could not turn that into a table. Try saying what one row is and which columns you need.");
  });
});
