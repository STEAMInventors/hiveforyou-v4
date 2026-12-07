import { createHiveError, validateTableSpec } from "@hiveforyou/contracts";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const nextServer = vi.hoisted(() => ({ after: vi.fn() }));
const auth = vi.hoisted(() => ({ requireApiSupabaseClient: vi.fn() }));
const planner = vi.hoisted(() => ({ loadPlannerServiceConfig: vi.fn() }));
const runner = vi.hoisted(() => ({ processTableRun: vi.fn(async () => undefined) }));
const worker = vi.hoisted(() => ({
  createWorkerDeps: vi.fn(() => ({ dispatch: vi.fn(async () => true) })),
  requireWorkerDispatch: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: nextServer.after,
}));
vi.mock("@/server/supabase/server-client", () => auth);
vi.mock("@/server/study-preparation/planner-client", () => planner);
vi.mock("@/server/tables/table-runner", () => runner);
vi.mock("@/server/workflow/worker", () => worker);

import { GET as listRuns, POST } from "./route";
import { GET } from "./[tableRunId]/route";

const CORRELATION_ID = "2eb8421a-b784-4bf8-ac2b-540299b61d13";
const HIVE_ID = "11111111-1111-4111-8111-111111111111";
const RUN_ID = "cccccccc-0000-4000-8000-000000000001";
const REQUEST_ID = "dddddddd-0000-4000-8000-000000000002";

function post(body: unknown) {
  return new NextRequest(`http://localhost/api/v1/hives/${HIVE_ID}/tables/runs`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-correlation-id": CORRELATION_ID },
    body: JSON.stringify(body),
  });
}

describe("table run routes", () => {
  const rpc = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    auth.requireApiSupabaseClient.mockResolvedValue({ rpc });
    worker.requireWorkerDispatch.mockImplementation(() => undefined);
    worker.createWorkerDeps.mockReturnValue({ dispatch: vi.fn(async () => true) });
  });

  it("requires a signed-in user", async () => {
    auth.requireApiSupabaseClient.mockRejectedValue(
      createHiveError({
        errorCode: "UNAUTHENTICATED",
        category: "SECURITY",
        stage: "SHELL",
        retryable: false,
        safeMessage: "Sign in.",
        correlationId: CORRELATION_ID,
      }),
    );
    const res = await POST(post({}), { params: Promise.resolve({ hiveId: HIVE_ID }) });
    expect(res.status).toBe(401);
  });

  it("lists spec errors", async () => {
    const res = await POST(post({ spec: { schema: "nope" }, caseDate: null, requestId: REQUEST_ID }), {
      params: Promise.resolve({ hiveId: HIVE_ID }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.errors.join(" ")).toContain("schema");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("starts the run after the response when the row is created", async () => {
    rpc.mockResolvedValue({ data: { tableRun: { id: RUN_ID }, created: true, cached: false }, error: null });
    const spec = validateTableSpec({
      schema: "hive.table-spec/1",
      id: "shipments",
      title: "Shipments",
      rowIs: "one shipment",
      shape: "party",
      columns: [{ key: "name", header: "Name", type: "text", source: "read", required: true }],
    });
    if (!spec.ok) throw new Error(spec.errors.join("\n"));
    const res = await POST(post({ spec: spec.value, caseDate: null, requestId: REQUEST_ID }), {
      params: Promise.resolve({ hiveId: HIVE_ID }),
    });
    expect(res.status).toBe(202);
    expect(nextServer.after).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("start_table_run", expect.objectContaining({ p_hive_id: HIVE_ID }));
  });

  it("lists table runs for the hive", async () => {
    rpc.mockResolvedValue({ data: [{ id: RUN_ID, status: "SUCCEEDED" }], error: null });
    const res = await listRuns(new NextRequest(`http://localhost/api/v1/hives/${HIVE_ID}/tables/runs`, {
      headers: { "x-correlation-id": CORRELATION_ID },
    }), { params: Promise.resolve({ hiveId: HIVE_ID }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.tableRuns).toEqual([{ id: RUN_ID, status: "SUCCEEDED" }]);
    expect(rpc).toHaveBeenCalledWith("list_table_runs", { p_hive_id: HIVE_ID, p_limit: 20 });
  });

  it("dispatches when the run needs a worker", async () => {
    const dispatch = vi.fn(async () => true);
    worker.createWorkerDeps.mockReturnValue({ dispatch });
    rpc.mockResolvedValue({ data: { tableRun: { id: RUN_ID }, result: null, needsDispatch: true }, error: null });
    const res = await GET(new NextRequest(`http://localhost/api/v1/hives/${HIVE_ID}/tables/runs/${RUN_ID}`, {
      headers: { "x-correlation-id": CORRELATION_ID },
    }), { params: Promise.resolve({ hiveId: HIVE_ID, tableRunId: RUN_ID }) });
    expect(res.status).toBe(200);
    expect(dispatch).toHaveBeenCalledWith({ kind: "table", id: RUN_ID }, CORRELATION_ID);
  });
});
