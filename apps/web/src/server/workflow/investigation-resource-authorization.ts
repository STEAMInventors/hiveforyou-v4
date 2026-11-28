/**
 * Records one explicit resource grant on a paused investigation and resumes that same run.
 * The worker does not grant. An empty, fractional, oversized, or too-small grant is not stored.
 */
import {
  authorizeStudyResources,
  createHiveError,
  isValidUuid,
  normalizeProcessingRun,
  readStudyResourceAuthorizations,
  readStudyResourceGrants,
  STUDY_AGENT_BUDGET,
  STUDY_RESOURCE_MAX_GRANTS,
  studyResourceGrant,
  type HiveError,
  type StudyResourceAuthorizationRecord,
  type StudyResourceGrant,
} from "@hiveforyou/contracts";
import {
  INVESTIGATION_WINDOW_PROGRESS_SCHEMA,
  type InvestigationWindowProgress,
} from "@hiveforyou/contracts/investigation";

import { emitStructuredEvent } from "@/server/observability/logger";
import type { DocumentPageRpcClient } from "@/server/source-documents/document-pages-persistence";

import { persistPackGuidedEngineMarker } from "./v5-pipeline-stages";

export type InvestigationResourceGrantResult = {
  readonly processingRunId: string;
  readonly resumed: boolean;
  readonly grantsRecorded: number;
};

function parsePayload(data: unknown): Record<string, unknown> | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  return data as Record<string, unknown>;
}

function rpcMessage(error: unknown): string {
  return typeof (error as { message?: unknown })?.message === "string"
    ? (error as { message: string }).message.toLowerCase()
    : "";
}

function grantError(
  errorCode: HiveError["errorCode"],
  category: HiveError["category"],
  safeMessage: string,
  diagnosticReason: string,
  correlationId: string,
): HiveError {
  return createHiveError({
    errorCode,
    category,
    stage: "ANALYZE",
    retryable: false,
    safeMessage,
    correlationId,
    diagnosticReason,
  });
}

function spentTokens(progress: InvestigationWindowProgress): { input: number; output: number } {
  return progress.windows.reduce(
    (sum, window) => ({
      input: sum.input + (typeof window.inputTokens === "number" && window.inputTokens > 0 ? window.inputTokens : 0),
      output: sum.output + (typeof window.outputTokens === "number" && window.outputTokens > 0 ? window.outputTokens : 0),
    }),
    { input: 0, output: 0 },
  );
}

function grantCoversNextTurn(progress: InvestigationWindowProgress, grant: StudyResourceGrant): boolean {
  const grants = [...readStudyResourceGrants(progress.resourceGrants), grant];
  if (grants.length > STUDY_RESOURCE_MAX_GRANTS) return false;
  const spent = spentTokens(progress);
  return authorizeStudyResources({
    spentInputTokens: spent.input,
    spentOutputTokens: spent.output,
    nextInputTokens: 1,
    nextOutputTokens: STUDY_AGENT_BUDGET.minTurnOutputTokens,
    grants,
  }).decision === "authorized";
}

function readCheckpoint(stageOutputs: unknown): { engine: string; progress: InvestigationWindowProgress } | null {
  if (!stageOutputs || typeof stageOutputs !== "object") return null;
  const pack = (stageOutputs as { domainPack?: unknown }).domainPack;
  if (!pack || typeof pack !== "object" || !("engine" in pack)) return null;
  const engine = (pack as { engine?: unknown }).engine;
  const windows = (pack as { investigationWindows?: unknown }).investigationWindows;
  if (typeof engine !== "string" || engine.trim() === "") return null;
  if (!windows || typeof windows !== "object") return null;
  const progress = windows as InvestigationWindowProgress;
  if (progress.schema !== INVESTIGATION_WINDOW_PROGRESS_SCHEMA || !Array.isArray(progress.windows)) return null;
  return { engine, progress };
}

function recordedGrant(records: readonly StudyResourceAuthorizationRecord[], requestId: string): StudyResourceAuthorizationRecord | null {
  return records.find((record) => record.requestId === requestId) ?? null;
}

async function releaseForResume(client: DocumentPageRpcClient, runId: string): Promise<void> {
  const { error } = await client.rpc("release_processing_run", {
    p_run_id: runId,
    p_status: "CANONICALIZING",
    p_delay_seconds: 0,
  });
  if (error) throw new Error(error.message ?? "release_processing_run failed");
}

function auditGrant(input: {
  correlationId: string;
  hiveId: string;
  runId: string;
  engine: string;
  grantsRecorded: number;
  cents: number;
  replayed: boolean;
}): void {
  emitStructuredEvent({
    eventName: "analysis.resource_grant_recorded",
    severity: "INFO",
    timestamp: new Date().toISOString(),
    component: "analysis",
    operation: "canonicalize",
    stage: "ANALYZE",
    correlationId: input.correlationId,
    hiveId: input.hiveId,
    processingRunId: input.runId,
    diagnosticReason: "investigation_resource_authorization",
    status: input.replayed ? "replayed" : "recorded",
    errorDetail: `grants=${input.grantsRecorded};cents=${input.cents};engine=${input.engine};replayed=${input.replayed ? "yes" : "no"}`,
  });
}

/**
 * Owner-only continuation of one paused investigation.
 * The same request id returns the grant already stored and does not add another.
 */
export async function authorizeInvestigationResourceGrant(input: {
  userClient: DocumentPageRpcClient;
  serviceClient: DocumentPageRpcClient;
  hiveId: string;
  rawBody: unknown;
  correlationId: string;
}): Promise<InvestigationResourceGrantResult> {
  const { correlationId } = input;
  const hiveId = input.hiveId.trim().toLowerCase();
  if (!isValidUuid(hiveId)) {
    throw grantError("INVALID_REQUEST", "VALIDATION", "The study could not be continued.", "resource_grant_rejected", correlationId);
  }
  const body = input.rawBody && typeof input.rawBody === "object" ? (input.rawBody as Record<string, unknown>) : null;
  const processingRunId = typeof body?.processingRunId === "string" ? body.processingRunId.trim().toLowerCase() : "";
  const requestId = typeof body?.requestId === "string" ? body.requestId.trim().toLowerCase() : "";
  if (!isValidUuid(processingRunId) || !isValidUuid(requestId)) {
    throw grantError("INVALID_REQUEST", "VALIDATION", "The study could not be continued.", "resource_grant_rejected", correlationId);
  }

  const hiveCall = await input.userClient.rpc("get_hive", { p_hive_id: hiveId });
  if (hiveCall.error) {
    const message = rpcMessage(hiveCall.error);
    if (message.includes("auth_required")) {
      throw grantError("UNAUTHENTICATED", "SECURITY", "Sign in to continue this study.", "resource_grant_unauthorized", correlationId);
    }
    throw grantError("NOT_FOUND", "SECURITY", "We could not find that Hive.", "resource_grant_unauthorized", correlationId);
  }
  const hive = parsePayload(hiveCall.data);
  if (hive?.isOwner !== true) {
    throw grantError("ACCESS_DENIED", "SECURITY", "Only the Hive owner can continue this study.", "resource_grant_unauthorized", correlationId);
  }

  const loaded = await input.serviceClient.rpc("get_study_preparation_inputs", { p_run_id: processingRunId });
  if (loaded.error) {
    throw grantError(
      "PERSISTENCE_FAILED",
      "PERSISTENCE",
      "The study could not be continued. Your earlier study is unchanged.",
      "workflow_state_patch_failed",
      correlationId,
    );
  }
  const payload = parsePayload(loaded.data);
  const run = normalizeProcessingRun(payload?.processingRun);
  if (!run || run.id !== processingRunId || run.hiveId !== hiveId) {
    throw grantError("NOT_FOUND", "SECURITY", "That study run is not on this Hive.", "resource_grant_unauthorized", correlationId);
  }
  const checkpoint = readCheckpoint(payload?.stageOutputs);
  if (!checkpoint) {
    throw grantError(
      "INVALID_REQUEST",
      "VALIDATION",
      "This study is not waiting for a resource grant. Your earlier study is unchanged.",
      "resource_grant_rejected",
      correlationId,
    );
  }
  const records = readStudyResourceAuthorizations(checkpoint.progress.resourceAuthorizations);
  const grants = readStudyResourceGrants(checkpoint.progress.resourceGrants);
  const prior = recordedGrant(records, requestId);
  if (prior) {
    const resumed = run.status === "CANONICALIZING";
    if (resumed) await releaseForResume(input.serviceClient, processingRunId);
    auditGrant({
      correlationId,
      hiveId,
      runId: processingRunId,
      engine: checkpoint.engine,
      grantsRecorded: records.length,
      cents: prior.estimatedUsdCents,
      replayed: true,
    });
    return { processingRunId, resumed, grantsRecorded: records.length };
  }
  if (run.status !== "CANONICALIZING" || checkpoint.progress.awaitingResourceAuthorization !== true) {
    throw grantError(
      "INVALID_REQUEST",
      "VALIDATION",
      "This study is not waiting for a resource grant. Your earlier study is unchanged.",
      records.length > 0 || grants.length > 0 ? "resource_grant_duplicate" : "resource_grant_rejected",
      correlationId,
    );
  }
  const grant = studyResourceGrant(body?.grant);
  if (!grant || grants.length >= STUDY_RESOURCE_MAX_GRANTS || !grantCoversNextTurn(checkpoint.progress, grant)) {
    throw grantError(
      "INVALID_REQUEST",
      "VALIDATION",
      "That resource grant cannot continue this study. Your earlier study is unchanged.",
      "resource_grant_rejected",
      correlationId,
    );
  }
  const nextRecords = [...records, { requestId, ...grant }];
  const nextProgress: InvestigationWindowProgress = {
    ...checkpoint.progress,
    resourceGrants: [...grants, grant],
    resourceAuthorizations: nextRecords,
    awaitingResourceAuthorization: false,
  };
  const saved = await persistPackGuidedEngineMarker(input.serviceClient, processingRunId, {
    correlationId,
    hiveId,
    expectedStatus: "CANONICALIZING",
    engine: checkpoint.engine,
    investigationWindows: nextProgress,
    current: { engine: checkpoint.engine, investigationWindows: checkpoint.progress },
  });
  if (!saved) {
    throw grantError(
      "PERSISTENCE_FAILED",
      "PERSISTENCE",
      "The study could not be continued. Your earlier study is unchanged.",
      "workflow_state_patch_failed",
      correlationId,
    );
  }
  await releaseForResume(input.serviceClient, processingRunId);
  auditGrant({
    correlationId,
    hiveId,
    runId: processingRunId,
    engine: checkpoint.engine,
    grantsRecorded: nextRecords.length,
    cents: grant.estimatedUsdCents,
    replayed: false,
  });
  return { processingRunId, resumed: true, grantsRecorded: nextRecords.length };
}
