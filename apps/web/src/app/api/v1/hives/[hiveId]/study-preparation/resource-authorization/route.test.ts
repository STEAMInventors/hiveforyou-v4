import { createHiveError } from "@hiveforyou/contracts";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nextServer = vi.hoisted(() => ({ after: vi.fn() }));
const auth = vi.hoisted(() => ({ requireApiSupabaseClient: vi.fn() }));
const grants = vi.hoisted(() => ({ authorizeInvestigationResourceGrant: vi.fn() }));
const planner = vi.hoisted(() => ({ loadPlannerServiceConfig: vi.fn() }));
const workflow = vi.hoisted(() => ({ processAnalysisRunSafely: vi.fn(async () => undefined) }));
const worker = vi.hoisted(() => ({
  createWorkerDeps: vi.fn(() => ({ kind: "worker-deps", client: { kind: "service" } })),
  requireWorkerDispatch: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: nextServer.after,
}));
vi.mock("@/server/supabase/server-client", () => auth);
vi.mock("@/server/workflow/investigation-resource-authorization", () => grants);
vi.mock("@/server/study-preparation/planner-client", () => planner);
vi.mock("@/server/workflow/analysis-workflow", () => workflow);
vi.mock("@/server/workflow/worker", () => worker);

import { POST } from "./route";

const CORRELATION_ID = "2eb8421a-b784-4bf8-ac2b-540299b61d13";
const HIVE_ID = "11111111-1111-4111-8111-111111111111";
const RUN_ID = "22222222-2222-4222-8222-222222222222";
const URL = `http://localhost/api/v1/hives/${HIVE_ID}/study-preparation/resource-authorization`;
const params = { params: Promise.resolve({ hiveId: HIVE_ID }) };

function post(body: unknown): NextRequest {
  return new NextRequest(URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-correlation-id": CORRELATION_ID },
    body: JSON.stringify(body),
  });
}

describe("/api/v1/hives/[hiveId]/study-preparation/resource-authorization", () => {
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    auth.requireApiSupabaseClient.mockResolvedValue({ kind: "user" });
    planner.loadPlannerServiceConfig.mockReturnValue({ baseUrl: "https://reader.test/planner", serviceToken: "s", timeoutMs: 1 });
    worker.requireWorkerDispatch.mockImplementation(() => undefined);
  });

  afterEach(() => {
    logSpy.mockRestore();
  });

  it("resumes the same run after the grant is recorded", async () => {
    grants.authorizeInvestigationResourceGrant.mockResolvedValue({
      processingRunId: RUN_ID,
      resumed: true,
      grantsRecorded: 1,
    });
    const res = await POST(post({ processingRunId: RUN_ID }), params);
    expect(res.status).toBe(202);
    expect(nextServer.after).toHaveBeenCalledTimes(1);
    await nextServer.after.mock.calls[0]![0]();
    expect(workflow.processAnalysisRunSafely).toHaveBeenCalledWith({ kind: "worker-deps", client: { kind: "service" } }, RUN_ID);
  });

  it("does not schedule a replayed grant", async () => {
    grants.authorizeInvestigationResourceGrant.mockResolvedValue({
      processingRunId: RUN_ID,
      resumed: false,
      grantsRecorded: 1,
    });
    const res = await POST(post({ processingRunId: RUN_ID }), params);
    expect(res.status).toBe(200);
    expect(nextServer.after).not.toHaveBeenCalled();
  });

  it("does not schedule a rejected grant", async () => {
    grants.authorizeInvestigationResourceGrant.mockRejectedValue(createHiveError({
      errorCode: "INVALID_REQUEST",
      category: "VALIDATION",
      stage: "ANALYZE",
      retryable: false,
      safeMessage: "That resource grant cannot continue this study. Your earlier study is unchanged.",
      correlationId: CORRELATION_ID,
      diagnosticReason: "resource_grant_rejected",
    }));
    const res = await POST(post({ processingRunId: RUN_ID }), params);
    expect(res.status).toBe(422);
    expect(nextServer.after).not.toHaveBeenCalled();
  });
});
