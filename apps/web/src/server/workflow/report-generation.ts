import {
  buildFailureDiagnostic,
  buildUnexpectedExceptionDiagnostics,
  buildWriterCanonicalFindingsProjection,
  type CanonicalFindingResolution,
  classifyFailure,
  type AudienceConfiguration,
  audienceRoleLabel,
  buildReport,
  createHiveError,
  type DomainProposal,
  estimateWriterAgentUsd,
  formatWriterAgentBudgetDiagnosticField,
  type HiveError,
  type IntentAnalysis,
  type IntentIntelligence,
  type InvestigationPlan,
  normalizeReportRun,
  type ReportAudience,
  type ReportRun,
  type ReportRunStatus,
  resolveCanonicalFindings,
  type SourceSnapshot,
  type StageMetric,
  type StudyAgentMessage,
  type StudyAgentTurnRequest,
  type StudyClaim,
  studyClaimCatalog,
  type VerifiedStudy,
  WRITER_AGENT_BUDGET,
  WRITER_EDITORIAL_TOOLS,
  type WriterAgentBudgetDimension,
  WriterAgentLedger,
  type WriterPresentationPlan,
  type WriterReport,
  type WriterSemanticReviewer,
  buildSemanticReviewRepairMessage,
  reviewWriterReportSemantics,
  semanticReviewHasBlockingFindings,
  buildStudyViewSources,
  type CanonicalStudy,
  CANONICAL_STUDY_SCHEMA,
  DOC_EXTRACTION_SCHEMA,
  type DocExtraction,
  anchorIssuerFromExtractions,
  type StudyViewReferencedDocument,
  type StudyViewContext,
  type WriteFactRecord,
  buildWriteAudienceText,
  computePlannerCallTimeoutMs,
  estimateInputTokensFromUtf8Bytes,
  expectedOutputTokens,
  invocationRemainingMs,
  V5_CLIENT_TASK_TIMEOUT_MS,
} from "@hiveforyou/contracts";

import { emitStructuredEvent } from "@/server/observability/logger";
import { resolveStudyWritePack } from "@/server/pipeline/pack-loader";
import {
  persistReportRunProgressEstimate,
  refreshReportRunProgressEstimateInWorker,
} from "@/server/pipeline/progress-estimate-persistence";
import { loadPipelineThroughput } from "@/server/pipeline/pipeline-throughput";
import {
  buildWritePayload,
  factRecordsFromExtractions,
  type WriteCallRecord,
  writeStudyView,
} from "@/server/pipeline/write-runner";
import type { DocumentPageRpcClient } from "@/server/source-documents/document-pages-persistence";
import { callStudyAgentTurn, type PlannerDeps } from "@/server/study-preparation/planner-client";
import { loadPromptCatalog, type PromptCatalog, sha256Digest } from "@/server/study-preparation/prompt-catalog";
import { canonicalJson } from "@/server/study-preparation/study-prompt-builder";

import type { Dispatch } from "./dispatch";
import { createWriterSemanticReviewer } from "./writer-semantic-reviewer";

/**
 * Application-orchestrated Writer (D-041, D-045, D-047) with three logical responsibilities:
 *   A. Presentation planning: determines priority findings, narrative organization/headings,
 *      summary/detail level, approved A2UI components, and supporting verified claim IDs.
 *   B. Content generation: generates audience-specific narrative content and A2UI composition
 *      via application-controlled structured generation (`compose_writer_report`) and targeted
 *      unit correction (`apply_writer_correction`), while retaining compatibility with segmented
 *      section/unit tool calls (`set_report_outline`, `record_section`, `record_scenario`,
 *      `record_view_component`, `finish_report`).
 *   C. Validation and compilation: `WriterCompiler` (`WriterAgentLedger`) and `buildReport()`
 *      verify claim IDs and claim-kind compatibility, enforce source provenance and numerical
 *      grounding, resolve scenario calculations deterministically, bind A2UI components from
 *      authorized Canonical Study records, and persist the validated report against its exact
 *      accepted Study revision.
 */

export const REPORT_RETRY_BACKOFF_SECONDS = 30;

/**
 * Every route that runs `processReportRun` / `processReportRunSafely` (including work started with
 * `after()`) sets `export const maxDuration` to this many seconds:
 * `POST /api/v1/hives/[hiveId]/reports`, `POST /api/v1/hives/[hiveId]/study-preparation`, and
 * `POST /api/internal/workflow`. `after()` shares that budget from the start of the invocation.
 */
export const REPORT_ROUTE_MAX_DURATION_SECONDS = 300;

/** The write HTTP call aborts this long before `maxDuration`, leaving time to store a FAILED metric. */
export const WRITE_CLIENT_TIMEOUT_MARGIN_MS = 30_000;

export function writeClientDeadlineMs(invocationStartedAt: number): number {
  return invocationStartedAt + REPORT_ROUTE_MAX_DURATION_SECONDS * 1000 - WRITE_CLIENT_TIMEOUT_MARGIN_MS;
}

const NUDGE_MESSAGE =
  "No tool was called. Call submit_editorial_plan with your compact EditorialPlan (or patch_editorial_plan to repair rejected editorial units).";

function buildTruncationRecoveryMessage(ledger: WriterAgentLedger): string {
  if (ledger.hasEditorialPlanDraft) {
    const preserved =
      ledger.acceptedSectionIds.length > 0
        ? ` Sections [${ledger.acceptedSectionIds.join(", ")}] are already accepted and preserved.`
        : "";
    return `Your previous tool call exceeded the 8000-token single-turn output limit and was cut off.${preserved} Call patch_editorial_plan with only the editorial fields that still need repair. Do not resend accepted sections.`;
  }
  if (ledger.completedSectionCount > 0) {
    return `Your previous tool call exceeded the 8000-token single-turn output limit and was cut off. Sections [${ledger.acceptedSectionIds.join(", ")}] are already accepted and preserved. Call apply_writer_correction with ONLY the remaining unrecorded units (such as scenarios and view components) in a compact batch.`;
  }
  return "Your previous tool call exceeded the 8000-token single-turn output limit and was cut off before any unit could be recorded. Call submit_editorial_plan with a compact EditorialPlan that selects verified Study claim IDs for documented content and A2UI layouts instead of repeating full source text or cell JSON.";
}

export type ReportGenerationDeps = {
  readonly client: DocumentPageRpcClient;
  readonly planner: PlannerDeps;
  /** Independent frontier semantic reviewer; defaults to `createWriterSemanticReviewer` when omitted. */
  readonly semanticReviewer?: WriterSemanticReviewer;
  readonly dispatch?: Dispatch;
  readonly loadCatalog?: () => PromptCatalog;
  readonly now?: () => Date;
  readonly clock?: () => number;
  /** `Date.now()` when the route invocation started, so the write call ends 30s before `maxDuration`. */
  readonly invocationStartedAt?: number;
};

export type GenerationInputs = {
  reportRun: ReportRun;
  verified: VerifiedStudy;
  audienceConfiguration: AudienceConfiguration;
  coverageComplete: boolean;
  intentDecomposition?: IntentAnalysis | null;
  domainProposal: DomainProposal | null;
  intentIntelligence?: IntentIntelligence | null;
  investigationPlan?: InvestigationPlan | null;
  sourceSnapshot: SourceSnapshot | null;
  intents: { id: string; intentText: string; audience?: string | null }[];
};

export type WriterAgentTotals = {
  rounds: number;
  roundsAllowed: number;
  toolCalls: number;
  rejectedUnits: number;
  sectionsRecorded: number;
  viewComponentsRecorded: number;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  roundTripMs: number;
  modelAlias: string | null;
  resolvedModel: string | null;
  finishReason: string | null;
};

export class WriterAgentFailure extends Error {
  constructor(
    readonly hiveError: HiveError,
    readonly totals: WriterAgentTotals,
  ) {
    super(hiveError.diagnosticReason ?? hiveError.errorCode);
  }
}

export type WriterAgentInput = {
  readonly planner: PlannerDeps;
  readonly reportRunId: string;
  readonly hiveId?: string;
  readonly attempt?: number;
  readonly correlationId: string;
  readonly audience: ReportAudience;
  readonly prompt: { readonly id: string; readonly digest: string; readonly systemPrompt: string };
  readonly userPayload: Record<string, unknown>;
  readonly claims: readonly StudyClaim[];
  readonly fileNames: ReadonlyMap<string, string>;
  readonly canonicalFindings?: CanonicalFindingResolution | null;
  readonly asOf?: string | Date | null;
  /** Epoch ms by which the last turn must have returned; validation and persistence follow. */
  readonly deadline: number;
  readonly clock?: () => number;
  readonly semanticReviewer: WriterSemanticReviewer;
};

const MODEL_OUTPUT_MESSAGE = "The report draft didn't pass our checks. You can generate it again.";
const STOPPED_MESSAGE = "The report stopped before it finished. You can generate it again.";

function parsePayload(data: unknown): Record<string, unknown> | null {
  const payload = typeof data === "string" ? (JSON.parse(data) as unknown) : data;
  return payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Record<string, unknown>) : null;
}

async function rpc(client: DocumentPageRpcClient, fn: string, args: Record<string, unknown>) {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(error.message ?? `${fn} failed`);
  return parsePayload(data);
}

function isHiveError(value: unknown): value is HiveError {
  return (
    !!value &&
    typeof value === "object" &&
    typeof (value as { errorCode?: unknown }).errorCode === "string" &&
    typeof (value as { retryable?: unknown }).retryable === "boolean"
  );
}

function reportError(
  input: Pick<HiveError, "errorCode" | "retryable" | "safeMessage" | "correlationId" | "diagnosticReason" | "diagnosticField"> & {
    category?: HiveError["category"];
    operationId?: string;
    cause?: unknown;
  },
): HiveError {
  return createHiveError({ category: "MODEL", stage: "ANALYZE", ...input });
}

function unexpectedReportFailure(correlationId: string, cause: unknown): HiveError {
  const { diagnosticField } = buildUnexpectedExceptionDiagnostics(cause);
  return reportError({
    errorCode: "INTERNAL_ERROR",
    category: "INTERNAL",
    retryable: true,
    safeMessage: STOPPED_MESSAGE,
    correlationId,
    diagnosticReason: "unexpected_exception",
    ...(diagnosticField ? { diagnosticField } : {}),
    cause,
  });
}

function unexpectedExceptionObservability(error: HiveError | undefined) {
  if (!error || error.diagnosticReason !== "unexpected_exception") {
    return null;
  }
  return buildUnexpectedExceptionDiagnostics(error.cause ?? error);
}

function log(
  run: ReportRun,
  status: ReportRunStatus,
  startedAt: number,
  error?: HiveError,
  failureStage = "WRITING",
    metrics?: {
    readonly inputCount?: number | null;
    readonly outputCount?: number | null;
    readonly totalCount?: number | null;
    readonly componentCount?: number;
    readonly sectionCount?: number;
    readonly scenarioCount?: number;
    readonly rejectedUnits?: number;
    readonly rounds?: number;
  },
): void {
  const reason = error?.diagnosticReason ?? (error ? "unexpected_exception" : undefined);
  const unexpected = unexpectedExceptionObservability(error);
  const classified = error && reason ? classifyFailure({ stage: failureStage, diagnosticReason: reason, task: "writer" }) : null;
  emitStructuredEvent({
    eventName: `report.${status.toLowerCase()}`,
    severity: status === "FAILED" ? "ERROR" : "INFO",
    timestamp: new Date().toISOString(),
    component: classified?.component ?? "reports",
    operation: classified?.operation ?? `write_${run.audience.toLowerCase()}`,
    stage: "ANALYZE",
    correlationId: run.correlationId,
    hiveId: run.hiveId,
    processingRunId: run.id,
    attempt: run.attemptCount,
    audience: run.audience,
    status,
    durationMs: Date.now() - startedAt,
    task: "writer",
    ...(metrics?.inputCount != null ? { inputCount: metrics.inputCount } : {}),
    ...(metrics?.outputCount != null ? { outputCount: metrics.outputCount } : {}),
    ...(metrics?.totalCount != null ? { totalCount: metrics.totalCount } : {}),
    ...(metrics?.componentCount !== undefined ? { componentCount: metrics.componentCount } : {}),
    ...(metrics?.sectionCount !== undefined ? { sectionCount: metrics.sectionCount } : {}),
    ...(metrics?.scenarioCount !== undefined ? { scenarioCount: metrics.scenarioCount } : {}),
    ...(metrics?.rejectedUnits !== undefined ? { rejectedUnits: metrics.rejectedUnits } : {}),
    ...(metrics?.rounds !== undefined ? { rounds: metrics.rounds } : {}),
    ...(error
      ? {
          errorCode: error.errorCode,
          retryable: error.retryable,
          diagnosticReason: reason,
          ...(typeof error.diagnosticField === "string"
            ? { diagnosticField: error.diagnosticField }
            : unexpected?.diagnosticField
              ? { diagnosticField: unexpected.diagnosticField }
              : {}),
          ...(unexpected?.errorDetail ? { errorDetail: unexpected.errorDetail } : {}),
        }
      : {}),
  });
}

function logWriterRuntimeEvent(
  eventName:
    | "writer.start"
    | "writer.model.completed"
    | "writer.validation.completed"
    | "writer.correction.requested"
    | "writer.semantic_review.completed"
    | "writer.publication.completed",
  input: {
    readonly correlationId: string;
    readonly reportRunId: string;
    readonly hiveId?: string;
    readonly audience: ReportAudience;
    readonly attempt?: number;
    readonly durationMs: number;
    readonly inputCount?: number | null;
    readonly outputCount?: number | null;
    readonly componentCount?: number;
    readonly sectionCount?: number;
    readonly scenarioCount?: number;
    readonly rejectedUnits?: number;
    readonly rounds?: number;
    readonly errorCode?: string;
    readonly diagnosticReason?: string;
    readonly diagnosticField?: string;
    readonly findingCount?: number;
  },
): void {
  emitStructuredEvent({
    eventName,
    severity: input.errorCode || input.diagnosticReason ? "WARN" : "INFO",
    timestamp: new Date().toISOString(),
    component: "reports",
    operation: `write_${input.audience.toLowerCase()}`,
    stage: "ANALYZE",
    correlationId: input.correlationId,
    processingRunId: input.reportRunId,
    ...(input.hiveId ? { hiveId: input.hiveId } : {}),
    ...(input.attempt !== undefined ? { attempt: input.attempt } : {}),
    audience: input.audience,
    task: "writer",
    durationMs: Math.max(0, Math.trunc(input.durationMs)),
    ...(input.inputCount != null ? { inputCount: input.inputCount } : {}),
    ...(input.outputCount != null ? { outputCount: input.outputCount } : {}),
    ...(input.inputCount != null && input.outputCount != null
      ? { totalCount: input.inputCount + input.outputCount }
      : {}),
    ...(input.componentCount !== undefined ? { componentCount: input.componentCount } : {}),
    ...(input.sectionCount !== undefined ? { sectionCount: input.sectionCount } : {}),
    ...(input.scenarioCount !== undefined ? { scenarioCount: input.scenarioCount } : {}),
    ...(input.rejectedUnits !== undefined ? { rejectedUnits: input.rejectedUnits } : {}),
    ...(input.rounds !== undefined ? { rounds: input.rounds } : {}),
    ...(input.errorCode ? { errorCode: input.errorCode } : {}),
    ...(input.diagnosticReason ? { diagnosticReason: input.diagnosticReason } : {}),
    ...(input.diagnosticField ? { diagnosticField: input.diagnosticField } : {}),
  });
}

function reportDiagnostic(error: HiveError, attempt: number, stage = "WRITING") {
  const reason = error.diagnosticReason ?? "unexpected_exception";
  const unexpected = unexpectedExceptionObservability(error);
  const classified = classifyFailure({ stage, diagnosticReason: reason, task: "writer" });
  return buildFailureDiagnostic({
    ...classified,
    stage,
    errorCode: error.errorCode,
    diagnosticReason: reason,
    diagnosticField: error.diagnosticField ?? unexpected?.diagnosticField ?? null,
    retryable: error.retryable,
    attempt,
  });
}

function generationInputsFrom(payload: Record<string, unknown> | null): GenerationInputs {
  const reportRun = normalizeReportRun(payload?.reportRun);
  const revision = payload?.studyRevision as Record<string, unknown> | undefined;
  if (!reportRun || !revision || !revision.investigation || !revision.verification || !revision.audienceConfiguration) {
    throw new Error("unexpected_inputs_shape");
  }
  return {
    reportRun,
    verified: { investigation: revision.investigation, verification: revision.verification } as VerifiedStudy,
    audienceConfiguration: revision.audienceConfiguration as AudienceConfiguration,
    coverageComplete: revision.coverageComplete === true,
    intentDecomposition: (payload?.intentDecomposition ?? null) as IntentAnalysis | null,
    domainProposal: (payload?.domainProposal ?? null) as DomainProposal | null,
    intentIntelligence: (payload?.intentIntelligence ?? null) as IntentIntelligence | null,
    investigationPlan: (payload?.investigationPlan ?? null) as InvestigationPlan | null,
    sourceSnapshot: (payload?.sourceSnapshot ?? null) as SourceSnapshot | null,
    intents: Array.isArray(payload?.intents)
      ? (payload.intents as { id: string; intentText: string; audience?: string | null }[])
      : [],
  };
}

function fileNamesOf(snapshot: SourceSnapshot | null): Map<string, string> {
  return new Map((snapshot?.documents ?? []).map((document) => [document.sourceDocumentId.toLowerCase(), document.fileName]));
}

function referencedDocumentsFromExtractions(extractions: readonly DocExtraction[]): StudyViewReferencedDocument[] {
  const out: StudyViewReferencedDocument[] = [];
  for (const extraction of extractions) {
    const sourceDocumentId = extraction.documentId;
    for (const ref of extraction.referencedDocuments) {
      if (!Number.isInteger(ref.page) || ref.page < 1) continue;
      const description = typeof ref.description === "string" ? ref.description.trim() : "";
      if (description === "") continue;
      const quote = typeof ref.quote === "string" ? ref.quote : "";
      out.push({ sourceDocumentId, description, page: ref.page, quote });
    }
  }
  return out;
}

/** Inputs for `hive-write/1` on a `canonical-study-1` revision. */
export type StudyViewGenerationInputs = {
  readonly canonicalStudy: CanonicalStudy;
  readonly facts: WriteFactRecord[];
  readonly fileNames: Map<string, string>;
  readonly intent: string;
  readonly audience: string;
  readonly referencedDocuments: StudyViewReferencedDocument[];
  readonly anchorIssuer: string | null;
};

/** Fact ids the canonical study actually cites (spine, outside spine, conflicts, timeline). */
export function citedFactIds(study: CanonicalStudy): ReadonlySet<string> {
  const ids = new Set<string>();
  const add = (values: readonly string[] | undefined) => {
    for (const id of values ?? []) {
      if (id !== "") ids.add(id);
    }
  };
  for (const element of study.spine ?? []) {
    add(element.supportingFactIds);
    add(element.contradictingFactIds);
    add(element.updatingFactIds);
  }
  for (const item of study.outsideSpine ?? []) add(item.factIds);
  for (const conflict of study.conflicts ?? []) add(conflict.factIds);
  for (const entry of study.timeline ?? []) add(entry.factIds);
  return ids;
}

/** Write sees the canonical study and only the extracted facts that study cites. */
export function factsCitedByStudy(study: CanonicalStudy, facts: readonly WriteFactRecord[]): WriteFactRecord[] {
  const cited = citedFactIds(study);
  return facts.filter((fact) => cited.has(fact.id));
}

function isCanonicalStudyRevision(payload: Record<string, unknown> | null): boolean {
  return (payload?.studyRevision as { format?: unknown } | undefined)?.format === "canonical-study-1";
}

export function studyViewInputsFrom(
  payload: Record<string, unknown> | null,
  audience: ReportAudience,
): StudyViewGenerationInputs {
  const revision = payload?.studyRevision as Record<string, unknown> | undefined;
  const study = revision?.investigation as CanonicalStudy | undefined;
  if (!study || study.schema !== CANONICAL_STUDY_SCHEMA || !Array.isArray(study.documents)) {
    throw new Error("unexpected_inputs_shape");
  }
  const extractions = (Array.isArray(payload?.extractions) ? (payload.extractions as DocExtraction[]) : []).filter(
    (extraction) => extraction?.schema === DOC_EXTRACTION_SCHEMA && Array.isArray(extraction.facts),
  );
  const intents = Array.isArray(payload?.intents)
    ? (payload.intents as { intentText?: unknown; audience?: unknown }[])
    : [];
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const statedAudiences = [...new Set(intents.map((intent) => text(intent.audience)).filter((value) => value !== ""))];
  const statedAudience = statedAudiences.join("; ");
  const audienceConfiguration = payload?.studyRevision as { audienceConfiguration?: { pro?: { primaryRole?: unknown } } } | undefined;
  const professionalPerspective =
    audience === "PRO" && typeof audienceConfiguration?.audienceConfiguration?.pro?.primaryRole === "string"
      ? audienceConfiguration.audienceConfiguration.pro.primaryRole.trim()
      : "";
  return {
    canonicalStudy: study,
    facts: factsCitedByStudy(study, factRecordsFromExtractions(extractions)),
    fileNames: fileNamesOf((payload?.sourceSnapshot ?? null) as SourceSnapshot | null),
    intent: intents.map((intent) => text(intent.intentText)).filter((value) => value !== "").join("\n\n"),
    audience: buildWriteAudienceText(audience, {
      statedAudience: audience === "CUSTOMER" ? statedAudience : null,
      professionalPerspective: audience === "PRO" ? professionalPerspective || statedAudience : null,
    }),
    referencedDocuments: referencedDocumentsFromExtractions(extractions),
    anchorIssuer: anchorIssuerFromExtractions(study, extractions),
  };
}

function writeCallsMetric(base: StageMetric, calls: readonly WriteCallRecord[]): StageMetric {
  const sum = (pick: (call: WriteCallRecord) => number | null) => calls.reduce((total, call) => total + (pick(call) ?? 0), 0);
  const last = calls.at(-1);
  const promptTokens = sum((call) => call.inputTokens);
  const completionTokens = sum((call) => call.outputTokens);
  return {
    ...base,
    modelAliasRequested: [...calls].reverse().find((call) => call.modelAlias)?.modelAlias ?? null,
    resolvedModel: [...calls].reverse().find((call) => call.resolvedModel)?.resolvedModel ?? null,
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    latencyMs: sum((call) => call.latencyMs),
    plannerLatencyMs: sum((call) => call.roundTripMs),
    finishReason: last?.finishReason ?? null,
  };
}

/**
 * One writer call (retry only on unusable JSON) for a `canonical-study-1` revision, then the
 * code-built `hive.study-view/1` is saved with its citation index, per-call metrics and drop counts.
 * A pack write uses `hive-write/5` with the compiled voice. A write without a pack stays on `hive-write/1`.
 * The model call is an async planner job. Its id is kept on the run so a later claim can resume it.
 */
const WRITE_JOB_FINGERPRINT_PREFIX = "write-job:";

function writeJobIdFromFingerprint(fingerprint: string | null | undefined): string | null {
  if (!fingerprint?.startsWith(WRITE_JOB_FINGERPRINT_PREFIX)) return null;
  const id = fingerprint.slice(WRITE_JOB_FINGERPRINT_PREFIX.length).trim();
  return id !== "" ? id : null;
}

async function rememberWriteJob(
  client: ReportGenerationDeps["client"],
  reportRunId: string,
  jobId: string | null,
): Promise<void> {
  try {
    await persistReportRunProgressEstimate(client, {
      reportRunId,
      estimatedCompletionAtMs: jobId === null ? null : Date.now() + 600_000,
      estimateFingerprint: jobId === null ? null : WRITE_JOB_FINGERPRINT_PREFIX + jobId,
    });
  } catch {
    // A missing estimate RPC must not lose the report. The next claim starts a new job.
  }
}

async function processStudyViewReportRun(
  deps: ReportGenerationDeps,
  claimed: ReportRun,
  payload: Record<string, unknown> | null,
  startedAt: number,
  resumeWriteJobId: string | null,
): Promise<ReportRunStatus | null> {
  const now = deps.now ?? (() => new Date());
  const { correlationId, id: reportRunId, audience } = claimed;
  let current: ReportRunStatus = "WRITING";
  let metric: StageMetric | null = null;
  let handoffJobId: string | null = null;
  try {
    const inputs = studyViewInputsFrom(payload, audience);
    const catalog = (deps.loadCatalog ?? loadPromptCatalog)();
    const clock = deps.clock ?? (() => Date.now());
    const invocationStartedAt = deps.invocationStartedAt ?? startedAt;
    const writeThroughput = await loadPipelineThroughput(deps.client, "write", clock());
    const pack = resolveStudyWritePack(inputs.canonicalStudy, {
      correlationId,
      hiveId: claimed.hiveId,
      processingRunId: reportRunId,
      stage: "WRITE",
    });
    const usePack = pack != null && !pack.briefOnly;
    const writePrompt = usePack && catalog.writeV5 ? catalog.writeV5 : catalog.write;
    const baseMetric: StageMetric = {
      stage: "WRITING",
      attempt: claimed.attemptCount,
      promptId: writePrompt.id,
      promptDigest: writePrompt.digest,
      modelAliasRequested: null,
      startedAt: now().toISOString(),
    };
    const writePayload = buildWritePayload(
      inputs.canonicalStudy,
      inputs.facts,
      audience,
      inputs.audience,
      inputs.intent,
      usePack ? pack : null,
    );
    const expectedWriteOutput = expectedOutputTokens(
      estimateInputTokensFromUtf8Bytes(Buffer.byteLength(JSON.stringify(writePayload), "utf8")),
      writeThroughput.outputInputRatio,
    );
    const studyViewContext: StudyViewContext = {
      ...(inputs.referencedDocuments.length > 0 ? { referencedDocuments: inputs.referencedDocuments } : {}),
      ...(usePack && pack ? { pack } : {}),
      ...(inputs.anchorIssuer ? { anchorIssuer: inputs.anchorIssuer } : {}),
    };
    const result = await writeStudyView({
      planner: deps.planner,
      canonicalStudy: inputs.canonicalStudy,
      facts: inputs.facts,
      reportRole: audience,
      audience: inputs.audience,
      intent: inputs.intent,
      studyViewContext,
      pack: usePack ? pack : null,
      correlationId,
      runId: reportRunId,
      prompt: writePrompt,
      clock,
      deadlineMs: writeClientDeadlineMs(invocationStartedAt),
      resolvePlannerTimeoutMs: () =>
        computePlannerCallTimeoutMs({
          expectedOutputTokens: expectedWriteOutput,
          outputTokensPerSecond: writeThroughput.outputTokensPerSecond,
          taskMaxMs: V5_CLIENT_TASK_TIMEOUT_MS,
          remainingInvocationMs: invocationRemainingMs(clock(), invocationStartedAt),
        }),
      resumeJobId: resumeWriteJobId,
      onPlannerJobSubmitted: (jobId) => rememberWriteJob(deps.client, reportRunId, jobId),
    });
    for (const call of result.calls) {
      emitStructuredEvent({
        eventName: "pipeline.model.completed",
        severity: call.outcome === "ok" ? "INFO" : "WARN",
        timestamp: new Date().toISOString(),
        component: "pipeline",
        operation: "write",
        stage: "ANALYZE",
        correlationId,
        hiveId: claimed.hiveId,
        processingRunId: reportRunId,
        attempt: call.attempt,
        audience,
        task: "write",
        status: call.outcome,
        ...(call.inputTokens != null ? { inputCount: call.inputTokens } : {}),
        ...(call.outputTokens != null ? { outputCount: call.outputTokens } : {}),
        ...(call.latencyMs != null ? { durationMs: call.latencyMs } : {}),
        ...(call.finishReason ? { finishReason: call.finishReason } : {}),
        ...(call.resolvedModel ? { resolvedModel: call.resolvedModel } : {}),
        ...(call.diagnosticReason ? { diagnosticReason: call.diagnosticReason } : {}),
      });
    }
    metric = {
      ...writeCallsMetric(baseMetric, result.calls),
      promptId: result.prompt.id,
      promptDigest: result.prompt.digest,
      completedAt: now().toISOString(),
    };
    if (!result.ok) {
      handoffJobId = result.handoffJobId ?? null;
      metric = { ...metric, outcome: "FAILED", errorCode: result.error.errorCode, retryable: result.error.retryable };
      throw reportError({
        errorCode: result.error.errorCode,
        category: result.error.category,
        retryable: result.error.retryable,
        safeMessage: result.error.errorCode === "MODEL_OUTPUT_INVALID" ? MODEL_OUTPUT_MESSAGE : result.error.safeMessage,
        correlationId,
        ...(handoffJobId
          ? { diagnosticReason: "planner_job_handoff" }
          : result.error.diagnosticReason
            ? { diagnosticReason: result.error.diagnosticReason }
            : {}),
      });
    }
    metric = { ...metric, outcome: "SUCCEEDED" };

    const validating = await transitionReport(deps.client, reportRunId, "WRITING", "VALIDATING");
    if (!validating.applied) return validating.reportRun?.status ?? null;
    current = "VALIDATING";
    const saving = await transitionReport(deps.client, reportRunId, "VALIDATING", "SAVING", { stage_metric: metric });
    if (!saving.applied) return saving.reportRun?.status ?? null;
    current = "SAVING";

    const chipFileNames = new Map(inputs.fileNames);
    for (const document of inputs.canonicalStudy.documents) {
      const label = document.typeInPlainWords.trim();
      if (label !== "") chipFileNames.set(document.sourceDocumentId.toLowerCase(), label);
    }
    const sources = buildStudyViewSources(result.view, inputs.facts, chipFileNames);
    const lastOk = [...result.calls].reverse().find((call) => call.outcome === "ok");
    const saved = await rpc(deps.client, "save_report", {
      p_report_run_id: reportRunId,
      p_report: {
        title: (result.view.sections[0]?.heading ?? "Study").slice(0, 160),
        view: result.view,
        writer_output: {
          schema: "hive.write-run/1",
          audience,
          promptId: result.prompt.id,
          promptDigest: result.prompt.digest,
          voice: result.voice,
          calls: result.calls,
          drops: result.drops,
          malformed: result.malformed,
          sources,
        },
        scenario_analysis: {},
        writer_prompt_digest: result.prompt.digest,
        model_alias: metric.modelAliasRequested ?? null,
        resolved_model: lastOk?.resolvedModel ?? null,
      },
    });
    const done = normalizeReportRun(saved?.reportRun);
    const sectionCount = result.view.sections.length;
    if (done) {
      log(done, done.status, startedAt, undefined, "WRITING", {
        inputCount: metric.promptTokens,
        outputCount: metric.completionTokens,
        totalCount: metric.totalTokens,
        componentCount: result.view.blocks.length,
        sectionCount,
        rounds: result.calls.length,
      });
    }
    await rememberWriteJob(deps.client, reportRunId, null);
    return done?.status ?? "SUCCEEDED";
  } catch (error) {
    const hiveError = isHiveError(error) ? error : unexpectedReportFailure(correlationId, error);
    const status = await failReportRun(deps, claimed, current, hiveError, metric, startedAt);
    if (handoffJobId) await rememberWriteJob(deps.client, reportRunId, handoffJobId);
    return status;
  }
}

async function failReportRun(
  deps: ReportGenerationDeps,
  claimed: ReportRun,
  current: ReportRunStatus,
  hiveError: HiveError,
  metric: StageMetric | null,
  startedAt: number,
): Promise<ReportRunStatus | null> {
  const reportRunId = claimed.id;
  try {
    const diagnostic = reportDiagnostic(hiveError, claimed.attemptCount, metric?.stage ?? "WRITING");
    const failed = await transitionReport(deps.client, reportRunId, current, "FAILED", {
      error_code: hiveError.errorCode,
      error_message_safe: hiveError.safeMessage,
      retryable: hiveError.retryable,
      ...(metric && metric.outcome === "FAILED" ? { stage_metric: metric } : {}),
      ...(diagnostic ? { failure_diagnostic: diagnostic } : {}),
    });
    if (failed.reportRun) {
      await refreshReportRunProgressEstimateInWorker(deps.client, {
        reportRun: failed.reportRun,
        clock: deps.clock,
      }).catch(() => null);
      log(failed.reportRun, failed.reportRun.status, startedAt, hiveError, current, {
        inputCount: metric?.promptTokens,
        outputCount: metric?.completionTokens,
        totalCount: metric?.totalTokens,
      });
    }
    if (failed.applied && failed.retrying && deps.dispatch) {
      const attempts = failed.reportRun?.attemptCount ?? claimed.attemptCount;
      const delaySeconds = REPORT_RETRY_BACKOFF_SECONDS * Math.max(1, attempts);
      await deps.dispatch({ kind: "report", id: reportRunId }, claimed.correlationId, { delaySeconds });
    }
    return failed.reportRun?.status ?? null;
  } catch {
    // The lease lapses until it expires or another invocation claims the run.
    return null;
  }
}

function buildWriterStudyContext(inputs: Pick<GenerationInputs, "intentDecomposition" | "intentIntelligence" | "investigationPlan">) {
  const decomposition = inputs.intentDecomposition;
  const intelligence = inputs.intentIntelligence;
  const plan = inputs.investigationPlan;
  const reviewsByGoal = new Map(
    (Array.isArray(intelligence?.completenessReview) ? intelligence.completenessReview : []).map((review) => [
      review.goalId,
      review,
    ]),
  );
  const subjects = (Array.isArray(decomposition?.subjects) ? decomposition.subjects : []).map((subject) => ({
    name: subject.name,
    statedAs: subject.statedAs,
    intentRequestId: subject.intentRequestId,
  }));
  const goals = (Array.isArray(decomposition?.goals) ? decomposition.goals : []).map((goal) => {
    const review = reviewsByGoal.get(goal.goalId);
    const questions = (Array.isArray(goal.questions) ? goal.questions : []).map((question) => ({
      questionId: question.questionId,
      question: question.question,
      answerForm: question.answerForm,
      needsJudgment: question.needsJudgment,
      ...(Array.isArray(question.dependsOn) && question.dependsOn.length > 0 ? { dependsOn: question.dependsOn } : {}),
    }));
    const unclear = (Array.isArray(goal.unclear) ? goal.unclear : []).map((item) => ({
      unclearId: item.unclearId,
      about: item.about,
      askThePerson: item.askThePerson,
      ...(item.likelyReading ? { likelyReading: item.likelyReading } : {}),
      blocksAnswer: item.blocksAnswer,
    }));
    return {
      goalId: goal.goalId,
      intentRequestId: goal.intentRequestId,
      statedAs: goal.statedAs,
      goal: goal.goal,
      questions,
      ...(unclear.length > 0 ? { unclear } : {}),
      ...(review && Array.isArray(review.remainingLimits) && review.remainingLimits.length > 0
        ? { remainingLimits: review.remainingLimits }
        : {}),
    };
  });
  const reservedDecisions = (Array.isArray(decomposition?.reservedDecisions) ? decomposition.reservedDecisions : []).map(
    (decision) => ({
      questionId: decision.questionId,
      decision: decision.decision,
      decidedBy: decision.decidedBy ?? null,
    }),
  );
  const specialistQuestions = (Array.isArray(intelligence?.questions) ? intelligence.questions : []).map((question) => ({
    id: question.id,
    goalId: question.goalId,
    analysisQuestionIds: question.analysisQuestionIds,
    question: question.question,
    whyItMatters: question.whyItMatters,
    supportsOutcome: question.supportsOutcome,
    requiresJudgment: question.requiresJudgment,
    ...(question.judgmentBasis ? { judgmentBasis: question.judgmentBasis } : {}),
    ...(Array.isArray(question.dependsOn) && question.dependsOn.length > 0 ? { dependsOn: question.dependsOn } : {}),
  }));
  const investigationQuestions = (Array.isArray(plan?.questions) ? plan.questions : []).map((question) => ({
    id: question.id,
    goalId: question.goalId,
    specialistQuestionIds: question.specialistQuestionIds,
    establish: question.establish,
    answerType: question.answerType,
    deliverable: question.deliverable,
    ...(question.comparison ? { comparison: question.comparison } : {}),
    ...(question.chronology ? { chronology: question.chronology } : {}),
    ...(question.calculation ? { calculation: question.calculation } : {}),
    ...(question.evaluation ? { evaluation: question.evaluation } : {}),
    ...(Array.isArray(question.missingEvidenceConditions) && question.missingEvidenceConditions.length > 0
      ? { missingEvidenceConditions: question.missingEvidenceConditions }
      : {}),
    ...(Array.isArray(question.dependsOn) && question.dependsOn.length > 0 ? { dependsOn: question.dependsOn } : {}),
  }));
  return {
    ...(subjects.length > 0 ? { subjects } : {}),
    goals,
    ...(reservedDecisions.length > 0 ? { reservedDecisions } : {}),
    specialistQuestions,
    investigationQuestions,
  };
}

function buildWriterDocumentsPayload(
  verified: VerifiedStudy,
  fileNames: ReadonlyMap<string, string>,
) {
  const docs = verified.investigation.documents ?? [];
  const covByDoc = new Map(
    (verified.verification.documentCoverage ?? []).map((cov) => [cov.sourceDocumentId.toLowerCase(), cov]),
  );
  return docs.map((doc) => {
    const docId = doc.sourceDocumentId.toLowerCase();
    const cov = covByDoc.get(docId);
    const fileName = fileNames.get(docId) ?? "Document";
    return {
      sourceDocumentId: doc.sourceDocumentId,
      fileName,
      role: doc.role,
      roleReasoning: doc.roleReasoning,
      documentType: doc.documentType,
      ...(doc.titleAsPrinted !== undefined ? { titleAsPrinted: doc.titleAsPrinted } : {}),
      ...(doc.issuer !== undefined ? { issuer: doc.issuer } : {}),
      ...(doc.subjects !== undefined && doc.subjects.length > 0 ? { subjects: [...doc.subjects] } : {}),
      temporalStatus: doc.temporalStatus,
      ...(doc.effectivePeriod !== undefined ? { effectivePeriod: doc.effectivePeriod } : {}),
      declaredReadCoverage: doc.declaredReadCoverage,
      readCoverageStatus: cov?.readCoverageStatus ?? "PARTIAL_PAGES_READ",
      extractionCompletenessStatus: cov?.extractionCompletenessStatus ?? "UNVERIFIED_BY_READ_COVERAGE",
      pagesRead: [...doc.pagesRead],
      pagesCited: [...doc.pagesCited],
      findingCount: cov?.findingCount ?? 0,
    };
  });
}

/**
 * The Writer's user message (prompt `## User message shape`): validated claims (including structured
 * `DF…` document finding metadata), document inventory with roles/temporal status/coverage, bounded
 * upstream intent/domain/specialist/plan context, and bounded Gate 1 canonical finding resolution
 * advisory metadata only, never raw page text or redundant quote copies.
 */
export function buildWriterPayload(
  audience: ReportAudience,
  inputs: Omit<GenerationInputs, "reportRun"> & {
    readonly reportRun?: Pick<ReportRun, "createdAt"> | null;
  },
  claims: readonly StudyClaim[],
  canonicalFindings?: CanonicalFindingResolution | null,
): Record<string, unknown> {
  const config = inputs.audienceConfiguration;
  const profile = audience === "CUSTOMER" ? config.customer : config.pro;
  const fileNames = fileNamesOf(inputs.sourceSnapshot);
  const page = (ref: { sourceDocumentId: string; pageNumber: number }) =>
    `${fileNames.get(ref.sourceDocumentId.toLowerCase()) ?? "Document"} p.${ref.pageNumber}`;
  const considerations = (Array.isArray(inputs.investigationPlan?.domainBasis?.considerations)
    ? inputs.investigationPlan.domainBasis.considerations
    : []
  ).map((item) => item.text);
  const alternatives = (Array.isArray(inputs.domainProposal?.alternatives) ? inputs.domainProposal.alternatives : []).map(
    (alt) => ({
      label: alt.label,
      ...(alt.subdomain ? { subdomain: alt.subdomain } : {}),
      reasoning: alt.reasoning,
    }),
  );
  const resolvedCanonicalFindings =
    canonicalFindings ??
    resolveCanonicalFindings(inputs.verified, claims, {
      asOf: inputs.reportRun?.createdAt ?? null,
    });
  const documents = buildWriterDocumentsPayload(inputs.verified, fileNames);
  return {
    task: "writer",
    audience,
    audienceProfile: {
      role: audienceRoleLabel(audience, config),
      status: profile.status,
      tone: profile.tone,
      detailLevel: profile.detailLevel,
      guidance: audience === "CUSTOMER" ? (config.writerGuidance?.customer ?? []) : (config.writerGuidance?.pro ?? []),
      ...(audience === "PRO" && Array.isArray(config.pro?.alternativeRoles) && config.pro.alternativeRoles.length > 0
        ? { alternativeRoles: config.pro.alternativeRoles }
        : {}),
      ...(Array.isArray(config.studyGuidance) && config.studyGuidance.length > 0
        ? { studyGuidance: config.studyGuidance }
        : {}),
    },
    requests: inputs.intents.map((intent) => ({
      intentRequestId: intent.id,
      text: intent.intentText,
      ...(typeof intent.audience === "string" && intent.audience.trim() !== ""
        ? { statedAudience: intent.audience.trim() }
        : {}),
    })),
    domain: {
      label: inputs.domainProposal?.primary?.label ?? "Unknown",
      ...(inputs.domainProposal?.primary?.subdomain ? { subdomain: inputs.domainProposal.primary.subdomain } : {}),
      uncertain: inputs.domainProposal
        ? Boolean(
            inputs.domainProposal.ambiguous ||
              inputs.domainProposal.unknownDomain ||
              inputs.domainProposal.mixedDomain ||
              inputs.domainProposal.primary?.confidence === "LOW",
          )
        : true,
      ...(inputs.domainProposal?.primary?.reasoning ? { reasoning: inputs.domainProposal.primary.reasoning } : {}),
      ...(alternatives.length > 0 ? { alternatives } : {}),
      ...(Array.isArray(inputs.domainProposal?.ambiguityNotes) && inputs.domainProposal.ambiguityNotes.length > 0
        ? { ambiguityNotes: inputs.domainProposal.ambiguityNotes }
        : {}),
      ...(considerations.length > 0 ? { considerations } : {}),
    },
    studyContext: buildWriterStudyContext(inputs),
    documents,
    canonicalFindings: buildWriterCanonicalFindingsProjection(resolvedCanonicalFindings),
    coverage: {
      complete: inputs.coverageComplete,
      notes: (inputs.sourceSnapshot?.excluded ?? []).map((document) => `${document.fileName} was not read (${document.reason}).`),
      ...(Array.isArray(inputs.verified.investigation.coverageNotes) && inputs.verified.investigation.coverageNotes.length > 0
        ? { studyCoverageNotes: [...inputs.verified.investigation.coverageNotes] }
        : {}),
    },
    claims: claims.map((claim) => ({
      id: claim.id,
      kind: claim.kind,
      ...(claim.planQuestionId !== null ? { planQuestionId: claim.planQuestionId } : {}),
      ...(claim.questionIds && claim.questionIds.length > 0 ? { questionIds: [...claim.questionIds] } : {}),
      ...(claim.findingIds && claim.findingIds.length > 0 ? { findingIds: [...claim.findingIds] } : {}),
      ...(claim.documentFinding
        ? {
            documentFinding: {
              sourceDocumentId: claim.documentFinding.sourceDocumentId,
              fileName: fileNames.get(claim.documentFinding.sourceDocumentId.toLowerCase()) ?? "Document",
              category: claim.documentFinding.category,
              subject: claim.documentFinding.subject,
              attribute: claim.documentFinding.attribute,
              valueAsWritten: claim.documentFinding.valueAsWritten,
              modality: claim.documentFinding.modality,
              itemKey: claim.documentFinding.itemKey,
              ...(claim.documentFinding.dates.length > 0 ? { dates: [...claim.documentFinding.dates] } : {}),
              ...(claim.documentFinding.unit !== undefined && claim.documentFinding.unit !== null
                ? { unit: claim.documentFinding.unit }
                : {}),
              ...(claim.documentFinding.per !== undefined && claim.documentFinding.per !== null
                ? { per: claim.documentFinding.per }
                : {}),
              ...(claim.documentFinding.section !== undefined && claim.documentFinding.section !== null
                ? { section: claim.documentFinding.section }
                : {}),
              ...(claim.documentFinding.attributedTo !== undefined && claim.documentFinding.attributedTo !== null
                ? { attributedTo: claim.documentFinding.attributedTo }
                : {}),
              ...(claim.documentFinding.relatedFindingIds.length > 0
                ? { relatedFindingIds: [...claim.documentFinding.relatedFindingIds] }
                : {}),
            },
          }
        : {}),
      text: claim.text,
      ...(claim.refs.length > 0 ? { pages: [...new Set(claim.refs.map(page))] } : {}),
      ...(claim.answerStatus ? { answerStatus: claim.answerStatus } : {}),
      ...(claim.numericStatus ? { numericStatus: claim.numericStatus, computedValue: claim.computedValue ?? null } : {}),
      ...(claim.criterion ? { criterion: claim.criterion } : {}),
      ...(claim.criterionSource ? { criterionSource: claim.criterionSource } : {}),
    })),
  };
}

/**
 * Application-orchestrated Writer loop (D-045, D-047, V4-004K.3).
 * Uses `WRITER_EDITORIAL_TOOLS` (`submit_editorial_plan`, `patch_editorial_plan`) as the default
 * generation path for new CUSTOMER and PRO report runs without offering competing tool strategies
 * in the same model request, while `WriterAgentLedger` preserves legacy tool execution and
 * persisted report compatibility.
 */
export async function runWriterAgent(
  input: WriterAgentInput,
): Promise<{ report: WriterReport; presentationPlan: WriterPresentationPlan | null; totals: WriterAgentTotals }> {
  const clock = input.clock ?? Date.now;
  const startedAt = clock();
  const ledger = new WriterAgentLedger({
    reportRunId: input.reportRunId,
    audience: input.audience,
    claims: input.claims,
    fileNames: input.fileNames,
    canonicalFindings: input.canonicalFindings,
    asOf: input.asOf ?? input.canonicalFindings?.asOfDate ?? null,
  });
  const writerTools = [...WRITER_EDITORIAL_TOOLS];
  const messages: StudyAgentMessage[] = [{ role: "user", content: JSON.stringify(input.userPayload) }];
  const totals: WriterAgentTotals = {
    rounds: 0,
    roundsAllowed: WRITER_AGENT_BUDGET.maxRounds,
    toolCalls: 0,
    rejectedUnits: 0,
    sectionsRecorded: 0,
    viewComponentsRecorded: 0,
    promptTokens: 0,
    completionTokens: 0,
    latencyMs: 0,
    roundTripMs: 0,
    modelAlias: null,
    resolvedModel: null,
    finishReason: null,
  };
  const sync = () => {
    totals.toolCalls = ledger.toolCalls;
    totals.rejectedUnits = ledger.rejectedUnits;
    totals.sectionsRecorded = ledger.completedSectionCount;
    totals.viewComponentsRecorded = ledger.recordedViewComponentCount;
  };
  let semanticReviewRepairs = 0;
  const exhausted = (limit: WriterAgentBudgetDimension): never => {
    sync();
    throw new WriterAgentFailure(
      reportError({
        errorCode: "MODEL_OUTPUT_INVALID",
        category: "MODEL",
        retryable: false,
        safeMessage: MODEL_OUTPUT_MESSAGE,
        correlationId: input.correlationId,
        operationId: input.reportRunId,
        diagnosticReason: "writer_agent_budget_exhausted",
        diagnosticField: formatWriterAgentBudgetDiagnosticField({
          dimension: limit,
          roundsUsed: totals.rounds,
          roundsAllowed: totals.roundsAllowed,
          toolCalls: totals.toolCalls,
          rejectedUnits: totals.rejectedUnits,
          sectionsRecorded: totals.sectionsRecorded,
          viewComponentsRecorded: totals.viewComponentsRecorded,
        }),
      }),
      totals,
    );
  };

  while (!ledger.finished) {
    if (totals.rounds >= WRITER_AGENT_BUDGET.maxRounds) exhausted("rounds");
    if (ledger.toolCalls >= WRITER_AGENT_BUDGET.maxToolCalls) exhausted("tool_calls");
    const outputTokens = Math.min(
      WRITER_AGENT_BUDGET.turnOutputTokens,
      WRITER_AGENT_BUDGET.maxOutputTokens - totals.completionTokens,
    );
    if (outputTokens < WRITER_AGENT_BUDGET.minTurnOutputTokens) exhausted("output_tokens");

    const turnMs = Math.min(WRITER_AGENT_BUDGET.maxTurnMs, input.deadline - clock());
    if (turnMs < WRITER_AGENT_BUDGET.minTurnMs) exhausted("wall_clock");
    const request: Omit<StudyAgentTurnRequest, "contract_version"> = {
      task: "writer",
      prompt_id: input.prompt.id,
      prompt_digest: input.prompt.digest,
      system_prompt: input.prompt.systemPrompt,
      messages,
      tools: writerTools,
      max_output_tokens: outputTokens,
      timeout_seconds: Math.floor((turnMs - WRITER_AGENT_BUDGET.turnAbortMarginMs) / 1000),
    };
    const bytes = Buffer.byteLength(JSON.stringify(request), "utf8");
    if (bytes > WRITER_AGENT_BUDGET.maxRequestBytes) exhausted("request_bytes");
    const estimatedInput = totals.promptTokens + Math.ceil(bytes / 3);
    if (estimatedInput > WRITER_AGENT_BUDGET.maxInputTokens) exhausted("input_tokens");
    if (estimateWriterAgentUsd(estimatedInput, totals.completionTokens + outputTokens) > WRITER_AGENT_BUDGET.maxEstimatedUsd) {
      exhausted("estimated_cost");
    }

    let turn: Awaited<ReturnType<typeof callStudyAgentTurn>>;
    try {
      turn = await callStudyAgentTurn(input.planner, {
        request,
        abortMs: turnMs,
        correlationId: input.correlationId,
        processingRunId: input.reportRunId,
      });
    } catch (error) {
      if (isHiveError(error) && error.diagnosticReason === "model_output_truncated") {
        totals.rounds += 1;
        totals.promptTokens += Math.ceil(bytes / 3);
        totals.completionTokens += outputTokens;
        totals.finishReason = "length";
        ledger.noteInvalidTurn();
        sync();
        const remainingOutputTokens = WRITER_AGENT_BUDGET.maxOutputTokens - totals.completionTokens;
        const canRecoverInLoop =
          totals.rounds < WRITER_AGENT_BUDGET.maxRounds &&
          remainingOutputTokens >= WRITER_AGENT_BUDGET.minTurnOutputTokens &&
          input.deadline - clock() >= WRITER_AGENT_BUDGET.minTurnMs;
        if (canRecoverInLoop) {
          logWriterRuntimeEvent("writer.correction.requested", {
            correlationId: input.correlationId,
            reportRunId: input.reportRunId,
            hiveId: input.hiveId,
            audience: input.audience,
            attempt: input.attempt,
            durationMs: clock() - startedAt,
            outputCount: outputTokens,
            componentCount: ledger.recordedViewComponentCount,
            sectionCount: ledger.completedSectionCount,
            scenarioCount: ledger.recordedScenarioCount,
            rejectedUnits: ledger.rejectedUnits,
            rounds: totals.rounds,
            diagnosticReason: "model_output_truncated",
          });
          messages.push({ role: "assistant", content: null, tool_calls: [] });
          messages.push({ role: "user", content: buildTruncationRecoveryMessage(ledger) });
          continue;
        }
        throw new WriterAgentFailure(error, totals);
      }
      sync();
      if (isHiveError(error)) throw new WriterAgentFailure(error, totals);
      throw new WriterAgentFailure(
        reportError({
          errorCode: "MODEL_UNAVAILABLE",
          category: "DEPENDENCY",
          retryable: true,
          safeMessage: "The writing service is temporarily unavailable. We'll try again.",
          correlationId: input.correlationId,
          operationId: input.reportRunId,
          diagnosticReason: "planner_unavailable",
        }),
        totals,
      );
    }
    const turnInputTokens = turn.usage.promptTokens ?? Math.ceil(bytes / 3);
    const turnOutputTokens = turn.usage.completionTokens ?? outputTokens;
    totals.rounds += 1;
    totals.promptTokens += turnInputTokens;
    totals.completionTokens += turnOutputTokens;
    totals.latencyMs += turn.latencyMs;
    totals.roundTripMs += turn.roundTripMs;
    totals.modelAlias = turn.modelAlias;
    totals.resolvedModel = turn.resolvedModel ?? totals.resolvedModel;
    totals.finishReason = turn.finishReason;
    logWriterRuntimeEvent("writer.model.completed", {
      correlationId: input.correlationId,
      reportRunId: input.reportRunId,
      hiveId: input.hiveId,
      audience: input.audience,
      attempt: input.attempt,
      durationMs: turn.latencyMs,
      inputCount: turn.usage.promptTokens,
      outputCount: turn.usage.completionTokens,
      rounds: totals.rounds,
    });
    if (clock() > input.deadline) exhausted("wall_clock");

    messages.push({
      role: "assistant",
      content: turn.content,
      tool_calls: turn.toolCalls.map((call) => ({
        id: call.id,
        type: "function",
        function: { name: call.name, arguments: call.arguments },
      })),
    });
    if (turn.toolCalls.length === 0) {
      ledger.noteInvalidTurn();
      logWriterRuntimeEvent("writer.correction.requested", {
        correlationId: input.correlationId,
        reportRunId: input.reportRunId,
        hiveId: input.hiveId,
        audience: input.audience,
        attempt: input.attempt,
        durationMs: clock() - startedAt,
        rounds: totals.rounds,
        diagnosticReason: "model_content_missing",
      });
      messages.push({ role: "user", content: NUDGE_MESSAGE });
      continue;
    }
    ledger.beginTurn();
    let firstTurnErrorReason: string | undefined;
    let firstTurnErrorField: string | undefined;
    turn.toolCalls.forEach((call, index) => {
      const result =
        index >= WRITER_AGENT_BUDGET.maxCallsPerTurn
          ? ledger.decline(call, "too_many_calls", `At most ${WRITER_AGENT_BUDGET.maxCallsPerTurn} tool calls per turn.`)
          : ledger.finished
            ? ledger.decline(call, "report_finished", "The report is already finished.")
            : ledger.toolCalls >= WRITER_AGENT_BUDGET.maxToolCalls
              ? ledger.decline(call, "too_many_calls", `At most ${WRITER_AGENT_BUDGET.maxToolCalls} accepted tool calls per report.`)
              : ledger.execute(call);
      if (!result.ok && !firstTurnErrorReason) {
        try {
          const parsedErr = JSON.parse(result.content) as { error?: unknown; field?: unknown };
          if (typeof parsedErr.error === "string") firstTurnErrorReason = parsedErr.error;
          if (typeof parsedErr.field === "string") firstTurnErrorField = parsedErr.field;
        } catch {
          firstTurnErrorReason = "writer_output_shape";
        }
      }
      messages.push({ role: "tool", tool_call_id: result.toolCallId, content: result.content });
    });
    sync();
    if (!ledger.finished) {
      const toolResultById = new Map<string, string>();
      for (const msg of messages) {
        if (msg.role === "tool") {
          toolResultById.set(msg.tool_call_id, msg.content);
        }
      }
      const assistantIndices = messages
        .map((msg, idx) => (msg.role === "assistant" ? idx : -1))
        .filter((idx) => idx >= 0);
      const latestAssistantIndex = assistantIndices.at(-1) ?? -1;
      for (const idx of assistantIndices) {
        const msg = messages[idx];
        if (!msg || msg.role !== "assistant" || msg.tool_calls.length === 0) continue;
        const isLatestTurn = idx === latestAssistantIndex;
        messages[idx] = {
          ...msg,
          tool_calls: msg.tool_calls.map((tc) => ({
            ...tc,
            function: {
              ...tc.function,
              arguments: ledger.compactHistoricalCallArguments(
                { id: tc.id, name: tc.function.name, arguments: tc.function.arguments },
                {
                  resultContent: toolResultById.get(tc.id),
                  isLatestTurn,
                },
              ),
            },
          })),
        };
      }
    }
    if (!ledger.finished && firstTurnErrorReason) {
      logWriterRuntimeEvent("writer.correction.requested", {
        correlationId: input.correlationId,
        reportRunId: input.reportRunId,
        hiveId: input.hiveId,
        audience: input.audience,
        attempt: input.attempt,
        durationMs: clock() - startedAt,
        componentCount: ledger.recordedViewComponentCount,
        sectionCount: ledger.completedSectionCount,
        scenarioCount: ledger.recordedScenarioCount,
        rejectedUnits: ledger.rejectedUnits,
        rounds: totals.rounds,
        diagnosticReason: firstTurnErrorReason,
        diagnosticField: firstTurnErrorField,
      });
    }

    if (ledger.finished) {
      const semanticReview = await reviewWriterReportSemantics(ledger.assemble(), {
        audience: input.audience,
        claims: input.claims,
        externalReviewer: input.semanticReviewer,
      });
      if (!semanticReview.ok) {
        if (semanticReviewHasBlockingFindings(semanticReview.findings)) {
          if (semanticReviewRepairs >= WRITER_AGENT_BUDGET.maxSemanticReviewRepairs) {
            sync();
            throw new WriterAgentFailure(
              reportError({
                errorCode: "MODEL_OUTPUT_INVALID",
                category: "MODEL",
                retryable: false,
                safeMessage: MODEL_OUTPUT_MESSAGE,
                correlationId: input.correlationId,
                operationId: input.reportRunId,
                diagnosticReason: "writer_semantic_review_unresolved",
                diagnosticField: semanticReview.findings[0]?.field,
              }),
              totals,
            );
          }
          ledger.reopenForSemanticReview();
          semanticReviewRepairs += 1;
          sync();
          logWriterRuntimeEvent("writer.correction.requested", {
            correlationId: input.correlationId,
            reportRunId: input.reportRunId,
            hiveId: input.hiveId,
            audience: input.audience,
            attempt: input.attempt,
            durationMs: clock() - startedAt,
            componentCount: ledger.recordedViewComponentCount,
            sectionCount: ledger.completedSectionCount,
            scenarioCount: ledger.recordedScenarioCount,
            rejectedUnits: ledger.rejectedUnits,
            rounds: totals.rounds,
            diagnosticReason: "writer_semantic_review",
            diagnosticField: semanticReview.findings[0]?.field,
          });
          messages.push({ role: "user", content: buildSemanticReviewRepairMessage(semanticReview.findings) });
          continue;
        }
      }
      logWriterRuntimeEvent("writer.semantic_review.completed", {
        correlationId: input.correlationId,
        reportRunId: input.reportRunId,
        hiveId: input.hiveId,
        audience: input.audience,
        attempt: input.attempt,
        durationMs: clock() - startedAt,
        rejectedUnits: ledger.rejectedUnits,
        rounds: totals.rounds,
        findingCount: semanticReview.findings.length,
      });
    }
  }
  sync();
  return {
    report: ledger.assemble(),
    presentationPlan: ledger.currentPresentationPlan,
    totals,
  };
}

async function transitionReport(
  client: DocumentPageRpcClient,
  reportRunId: string,
  from: ReportRunStatus,
  to: "VALIDATING" | "SAVING" | "FAILED",
  details: Record<string, unknown> = {},
) {
  const payload = await rpc(client, "transition_report_run", {
    p_report_run_id: reportRunId,
    p_from_status: from,
    p_to_status: to,
    p_details: details,
  });
  return { applied: payload?.applied === true, retrying: payload?.retrying === true, reportRun: normalizeReportRun(payload?.reportRun) };
}

/** Runs one claimed Writer attempt. Returns the run's status afterwards, or null if not claimed. */
export async function processReportRun(deps: ReportGenerationDeps, reportRunId: string): Promise<ReportRunStatus | null> {
  const claim = await rpc(deps.client, "claim_report_run", { p_report_run_id: reportRunId });
  const claimed = normalizeReportRun(claim?.reportRun);
  if (claim?.claimed !== true || !claimed) return claimed?.status ?? null;

  const resumeWriteJobId = writeJobIdFromFingerprint(claimed.estimateFingerprint);
  if (!resumeWriteJobId) {
    await refreshReportRunProgressEstimateInWorker(deps.client, {
      reportRun: claimed,
      clock: deps.clock,
    }).catch(() => null);
  }

  const clock = deps.clock ?? Date.now;
  const startedAt = clock();
  const now = deps.now ?? (() => new Date());
  const { correlationId } = claimed;
  let current: ReportRunStatus = "WRITING";
  let metric: StageMetric | null = null;
  log(claimed, current, startedAt);
  logWriterRuntimeEvent("writer.start", {
    correlationId,
    reportRunId,
    hiveId: claimed.hiveId,
    audience: claimed.audience,
    attempt: claimed.attemptCount,
    durationMs: 0,
  });

  try {
    const payload = await rpc(deps.client, "get_report_generation_inputs", { p_report_run_id: reportRunId });
    if (isCanonicalStudyRevision(payload)) {
      return await processStudyViewReportRun(deps, claimed, payload, startedAt, resumeWriteJobId);
    }
    const inputs = generationInputsFrom(payload);
    const audience = claimed.audience;
    const claims = studyClaimCatalog(inputs.verified);
    const asOf = inputs.reportRun.createdAt || claimed.createdAt;
    const canonicalFindings = resolveCanonicalFindings(inputs.verified, claims, {
      asOf,
    });
    const fileNames = fileNamesOf(inputs.sourceSnapshot);
    const catalog = (deps.loadCatalog ?? loadPromptCatalog)();
    const baseMetric: StageMetric = {
      stage: "WRITING",
      attempt: claimed.attemptCount,
      promptId: catalog.writer.id,
      promptDigest: catalog.writer.digest,
      modelAliasRequested: null,
      startedAt: now().toISOString(),
    };
    const withTotals = (totals: WriterAgentTotals): StageMetric => ({
      ...baseMetric,
      modelAliasRequested: totals.modelAlias,
      resolvedModel: totals.resolvedModel,
      promptTokens: totals.promptTokens,
      completionTokens: totals.completionTokens,
      totalTokens: totals.promptTokens + totals.completionTokens,
      latencyMs: totals.latencyMs,
      plannerLatencyMs: totals.roundTripMs,
      finishReason: totals.finishReason,
      completedAt: now().toISOString(),
    });

    const writerDeadlineMs = startedAt + WRITER_AGENT_BUDGET.wallClockMs;
    const semanticReviewer =
      deps.semanticReviewer ??
      createWriterSemanticReviewer({
        planner: deps.planner,
        correlationId,
        reportRunId,
        deadlineMs: writerDeadlineMs,
        clock,
        loadCatalog: deps.loadCatalog ?? loadPromptCatalog,
      });

    let agentResult: Awaited<ReturnType<typeof runWriterAgent>>;
    try {
      agentResult = await runWriterAgent({
        planner: deps.planner,
        reportRunId,
        hiveId: claimed.hiveId,
        attempt: claimed.attemptCount,
        correlationId,
        audience,
        prompt: catalog.writer,
        userPayload: buildWriterPayload(audience, inputs, claims, canonicalFindings),
        claims,
        fileNames,
        canonicalFindings,
        asOf,
        deadline: startedAt + WRITER_AGENT_BUDGET.wallClockMs,
        clock,
        semanticReviewer,
      });
    } catch (error) {
      if (error instanceof WriterAgentFailure) {
        const { hiveError } = error;
        metric = {
          ...withTotals(error.totals),
          outcome: "FAILED",
          errorCode: hiveError.errorCode,
          retryable: hiveError.retryable,
        };
        throw hiveError;
      }
      throw error;
    }
    metric = withTotals(agentResult.totals);

    const validating = await transitionReport(deps.client, reportRunId, "WRITING", "VALIDATING");
    if (!validating.applied) return validating.reportRun?.status ?? null;
    current = "VALIDATING";

    const built = buildReport(agentResult.report, { audience, claims, fileNames, canonicalFindings, asOf });
    if (!built.ok) {
      metric = { ...metric, outcome: "FAILED", errorCode: "MODEL_OUTPUT_INVALID", retryable: false };
      throw reportError({
        errorCode: "MODEL_OUTPUT_INVALID",
        retryable: false,
        safeMessage: MODEL_OUTPUT_MESSAGE,
        correlationId,
        diagnosticReason: built.diagnosticReason,
        ...(built.diagnosticField ? { diagnosticField: built.diagnosticField } : {}),
      });
    }
    metric = { ...metric, outcome: "SUCCEEDED" };
    logWriterRuntimeEvent("writer.validation.completed", {
      correlationId,
      reportRunId,
      hiveId: claimed.hiveId,
      audience,
      attempt: claimed.attemptCount,
      durationMs: clock() - startedAt,
      inputCount: agentResult.totals.promptTokens,
      outputCount: agentResult.totals.completionTokens,
      componentCount: built.value.view.components.length,
      sectionCount: built.value.writerOutput.sections.length,
      scenarioCount: built.value.scenarioAnalysis.scenarios.length,
      rejectedUnits: agentResult.totals.rejectedUnits,
      rounds: agentResult.totals.rounds,
    });

    const saving = await transitionReport(deps.client, reportRunId, "VALIDATING", "SAVING", { stage_metric: metric });
    if (!saving.applied) return saving.reportRun?.status ?? null;
    current = "SAVING";

    const saved = await rpc(deps.client, "save_report", {
      p_report_run_id: reportRunId,
      p_report: {
        writer_output: built.value.writerOutput,
        scenario_analysis: built.value.scenarioAnalysis,
        view: built.value.view,
        writer_prompt_digest: sha256Digest(canonicalJson({ prompt: catalog.writer.digest, schema: catalog.writer.schemaDigest })),
        model_alias: agentResult.totals.modelAlias,
        resolved_model: agentResult.totals.resolvedModel,
      },
    });
    const done = normalizeReportRun(saved?.reportRun);
    const pubMetrics = {
      inputCount: agentResult.totals.promptTokens,
      outputCount: agentResult.totals.completionTokens,
      totalCount: agentResult.totals.promptTokens + agentResult.totals.completionTokens,
      componentCount: built.value.view.components.length,
      sectionCount: built.value.writerOutput.sections.length,
      scenarioCount: built.value.scenarioAnalysis.scenarios.length,
      rejectedUnits: agentResult.totals.rejectedUnits,
      rounds: agentResult.totals.rounds,
    };
    if (done) {
      await refreshReportRunProgressEstimateInWorker(deps.client, {
        reportRun: done,
        clock: deps.clock,
      }).catch(() => null);
      log(done, done.status, startedAt, undefined, "WRITING", pubMetrics);
    }
    logWriterRuntimeEvent("writer.publication.completed", {
      correlationId,
      reportRunId,
      hiveId: claimed.hiveId,
      audience,
      attempt: claimed.attemptCount,
      durationMs: clock() - startedAt,
      ...pubMetrics,
    });
    return done?.status ?? "SUCCEEDED";
  } catch (error) {
    const hiveError = isHiveError(error) ? error : unexpectedReportFailure(correlationId, error);
    return failReportRun(deps, claimed, current, hiveError, metric, startedAt);
  }
}

/** Never throws, so it is safe inside `after()`. */
export async function processReportRunSafely(deps: ReportGenerationDeps, reportRunId: string): Promise<void> {
  await processReportRun(deps, reportRunId).catch(() => null);
}
