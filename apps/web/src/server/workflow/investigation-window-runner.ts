/**
 * Fair investigation across windows.
 * Each turn sends the verified ledger, the open objectives, and the previous tool results.
 * An invocation resource limit pauses that step, and the same checkpoint continues on the next one.
 * An exhausted cumulative allowance keeps the checkpoint and does not hand off.
 * The ledger verifies every tool call. This runner does not accept a Study.
 */
import {
  authorizeStudyResources,
  createHiveError,
  estimateStudyAgentUsd,
  readStudyResourceGrants,
  STUDY_AGENT_BUDGET,
  STUDY_RESOURCE_MAX_GRANTS,
  studyResourceGrant,
  type HiveError,
  type StudyAgentMessage,
  type StudyAgentTurnRequest,
  type StudyResourceGrant,
  type CompiledDomainPack,
  type DocExtraction,
  type DomainInvestigationPlan,
  type AuthorizedDocument,
} from "@hiveforyou/contracts";
import {
  CoordinatedInvestigationLedger,
  INVESTIGATION_AGENT_TOOLS,
  INVESTIGATION_AGENT_TOOL_NAMES,
  applyWindowTurnOutcome,
  blockInvestigationWindow,
  buildInvestigationWindowContext,
  completeInvestigationWindow,
  investigationMarkAdvanced,
  investigationWindowsRemain,
  intentQuestionIds,
  diagnoseOutboundContent,
  diagnoseOutboundText,
  formatOutboundBoundaryField,
  outboundContentLeaksRecord,
  recordStringLeaks,
  type OutboundBoundaryDiagnostic,
  type OutboundPrivacyBoundary,
  planInvestigationWindows,
  presentDocumentKindIds,
  recordWindowTurn,
  resolvedObligationIds,
  resumeWindowProgress,
  retargetWindowDependents,
  selectNextInvestigationWindow,
  startWindowProgress,
  subdivideInvestigationWindow,
  type InvestigationLedgerMark,
  type InvestigationWindowPlan,
  type InvestigationWindowProgress,
  type PlannedInvestigationWindow,
} from "@hiveforyou/contracts/investigation";
import { PACK_GUIDED_STUDY_ENGINE_ID, studyEngineDiagnostic } from "./pack-guided-selection";
import {
  attestStaticPackProse,
  compileInvestigationPrompt,
  type CaseInvestigationSpecification,
  type EffectiveDomainPack,
  type PromptCapacityLimits,
} from "@hiveforyou/contracts/study-engine";

import { emitStructuredEvent } from "@/server/observability/logger";
import { callStudyAgentTurn, type PlannerDeps } from "@/server/study-preparation/planner-client";

export type InvestigationWindowRunResult =
  | {
      ok: true;
      progress: InvestigationWindowProgress;
      proposal: NonNullable<ReturnType<CoordinatedInvestigationLedger["assemble"]>>["proposal"];
      record: NonNullable<ReturnType<CoordinatedInvestigationLedger["assemble"]>>["record"];
    }
  | { ok: false; progress: InvestigationWindowProgress; error: HiveError; resumable: boolean };

function labelsOf(extraction: DocExtraction): string[] {
  return [extraction.fileName, extraction.document.documentType, extraction.document.titleAsPrinted, extraction.document.summary]
    .filter((value): value is string => typeof value === "string" && value.trim() !== "");
}

function sourceIdsFor(extractions: readonly DocExtraction[], definitions: CompiledDomainPack["definitions"], kindIds: readonly string[]): string[] {
  const wanted = new Set(kindIds);
  const ids: string[] = [];
  for (const extraction of extractions) {
    const matched = presentDocumentKindIds(definitions, labelsOf(extraction));
    if (matched.some((id) => wanted.has(id))) ids.push(extraction.documentId);
  }
  return [...new Set(ids)].sort();
}

function requiredQuestions(planWindows: readonly PlannedInvestigationWindow[], window: PlannedInvestigationWindow, intent: string): string[] {
  const first = planWindows.find((item) => item.executable);
  const intentIds = first?.windowId === window.windowId ? intentQuestionIds(intent) : [];
  return [...new Set([...window.questionIds, ...intentIds])];
}

function sameSubmission(left: { id: string; name: string; arguments: string }, right: { id: string; name: string; arguments: string }): boolean {
  return left.name === right.name && left.arguments === right.arguments && (left.id === right.id || left.arguments !== "");
}

/** Every tool result is checked. Search and page results are not a disclosure channel. */
export function investigationToolResultLeaksRecordText(
  content: string,
  pages: readonly { text: string }[],
  boundary?: Pick<OutboundPrivacyBoundary, "recordValues" | "recordOrigins" | "packVocabulary">,
): boolean {
  const privacy: OutboundPrivacyBoundary = {
    pages,
    recordValues: boundary?.recordValues,
    recordOrigins: boundary?.recordOrigins,
    packVocabulary: boundary?.packVocabulary,
  };
  return outboundContentLeaksRecord(content, privacy);
}

function contextHead(content: string): string {
  const marker = "\nPREVIOUS\n";
  const index = content.indexOf(marker);
  return index < 0 ? content : content.slice(0, index);
}

function visibleSemantic(value: string, privacy: OutboundPrivacyBoundary): string {
  const trimmed = value.trim();
  if (trimmed === "") return "";
  if (recordStringLeaks(trimmed, privacy)) return "";
  return trimmed;
}

function factSemanticsOf(extractions: readonly DocExtraction[], privacy: OutboundPrivacyBoundary) {
  const seen = new Set<string>();
  const rows: { extractionFactId: string; subject: string; attribute: string; category: string }[] = [];
  for (const extraction of extractions) {
    for (const fact of extraction.facts) {
      if (seen.has(fact.id)) continue;
      seen.add(fact.id);
      const subject = visibleSemantic(fact.subject, privacy);
      const attribute = visibleSemantic(fact.attribute, privacy);
      const category = visibleSemantic(fact.category, privacy);
      if (subject === "" && attribute === "" && category === "") continue;
      rows.push({ extractionFactId: fact.id, subject, attribute, category });
    }
  }
  return rows;
}

const DIAGNOSTIC_FIELD = /^[A-Za-z][A-Za-z0-9_.:/\[\]@+-]{0,127}$/;
const REASON = /^[a-z][a-z0-9_]{0,63}$/;

function counted(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : 0;
}

function studyTokenTotals(progress: InvestigationWindowProgress): { input: number; output: number } {
  return progress.windows.reduce(
    (sum, window) => ({ input: sum.input + window.inputTokens, output: sum.output + window.outputTokens }),
    { input: 0, output: 0 },
  );
}

/** Hive Core aggregate authorization. Invocation ceilings are a separate check. */
function aggregateAllows(progress: InvestigationWindowProgress, nextInputTokens: number, nextOutputTokens: number): boolean {
  const spent = studyTokenTotals(progress);
  return authorizeStudyResources({
    spentInputTokens: spent.input,
    spentOutputTokens: spent.output,
    nextInputTokens,
    nextOutputTokens,
    grants: readStudyResourceGrants(progress.resourceGrants),
  }).decision === "authorized";
}

/**
 * Records one explicit continuation only when the current allowance cannot cover another turn.
 * An automatic handoff does not call this. A grant above one allowance is ignored.
 */
function withGrant(progress: InvestigationWindowProgress, grant: unknown): InvestigationWindowProgress {
  const normalized: StudyResourceGrant | null = studyResourceGrant(grant);
  if (!normalized) return progress;
  const grants = readStudyResourceGrants(progress.resourceGrants);
  if (grants.length >= STUDY_RESOURCE_MAX_GRANTS) return progress;
  if (aggregateAllows(progress, 1, STUDY_AGENT_BUDGET.minTurnOutputTokens)) return progress;
  return { ...progress, resourceGrants: [...grants, normalized] };
}

function windowDiagnostic(
  pack: { identity: { packId: string; version: string } },
  progress: InvestigationWindowProgress,
  code: string,
  engineId: string = PACK_GUIDED_STUDY_ENGINE_ID,
): { field: string; sentence: string } {
  const counted = progress.windows.filter((window) => window.executable);
  const rows = counted.length > 0 ? counted : [...progress.windows];
  const done = rows.filter((window) => window.status === "complete" || window.status === "settled").length;
  const current = rows.find((window) => window.status === "running" || window.status === "paused" || window.status === "blocked");
  const labeled = studyEngineDiagnostic({
    engine: engineId,
    packVersion: pack.identity.version,
    stage: "CANONICALIZING",
    windowsComplete: done,
    windowsTotal: rows.length,
    code,
  });
  const sentence = `${labeled.sentence}${current ? ` ${current.windowId} is ${current.status}.` : ""}`;
  return { field: labeled.field, sentence };
}

function failure(input: {
  correlationId: string;
  runId: string;
  code: string;
  resumable: boolean;
  safeMessage: string;
  diagnosticField?: string;
}): HiveError {
  const field = input.diagnosticField && DIAGNOSTIC_FIELD.test(input.diagnosticField) ? input.diagnosticField : input.code;
  return createHiveError({
    errorCode: input.resumable ? "MODEL_TIMEOUT" : "MODEL_OUTPUT_INVALID",
    category: input.resumable ? "DEPENDENCY" : "MODEL",
    stage: "ANALYZE",
    retryable: input.resumable,
    safeMessage: input.safeMessage.slice(0, 280),
    correlationId: input.correlationId,
    operationId: input.runId,
    diagnosticReason: REASON.test(input.code) ? input.code : "investigation_incomplete",
    diagnosticField: DIAGNOSTIC_FIELD.test(field) ? field : "investigation_incomplete",
  });
}

function promptCapacity(result: { ok: boolean; capacity?: { code?: string } } | null): boolean {
  return !!result && result.ok === false && result.capacity?.code === "prompt_capacity";
}

function ledgerMark(
  window: PlannedInvestigationWindow,
  ledger: CoordinatedInvestigationLedger,
  index: number,
): InvestigationLedgerMark {
  const verified = ledger.verifiedProgress();
  const pending = new Set(ledger.pendingWindowQuestionIds(index));
  const answered = new Set(window.questionIds.filter((id) => !pending.has(id)));
  return { ...verified, resolvedObligationIds: resolvedObligationIds(window, answered) };
}

export async function runInvestigationWindows(input: {
  planner: PlannerDeps;
  prompt: { readonly id: string; readonly digest: string; readonly systemPrompt: string };
  runId: string;
  hiveId: string;
  correlationId: string;
  intent: string;
  pack: CompiledDomainPack;
  effective: EffectiveDomainPack;
  specification: CaseInvestigationSpecification;
  evidence: unknown;
  plan: DomainInvestigationPlan;
  extractions: readonly DocExtraction[];
  pages: readonly AuthorizedDocument[];
  authorizedPages: readonly { documentId: string; pageNumber: number; sourcePageDigest: string }[];
  saved?: InvestigationWindowProgress | null;
  /** Diagnostic engine id. Pinned rebuilds pass their prompt id. Pack-guided is the default. */
  engineId?: string;
  /**
   * Explicit finite resource continuation. The workflow does not set this on handoff.
   * It is not a billing balance and it cannot exceed one allowance.
   */
  resourceAuthorization?: unknown;
  deadline?: number;
  clock?: () => number;
  onProgress?: (progress: InvestigationWindowProgress) => Promise<void>;
  callTurn?: typeof callStudyAgentTurn;
  capacityLimits?: PromptCapacityLimits;
}): Promise<InvestigationWindowRunResult> {
  const clock = input.clock ?? Date.now;
  const startedAt = clock();
  const pageTexts = input.pages.flatMap((document) => document.pages.map((page) => ({ text: page.text })));
  const recordRows = input.extractions.flatMap((extraction) => extraction.facts.flatMap((fact) => {
    const rows: { value: string; origin: "written_value" | "quotation" }[] = [];
    if (typeof fact.valueAsWritten === "string") rows.push({ value: fact.valueAsWritten, origin: "written_value" });
    if (typeof fact.value === "string") rows.push({ value: fact.value, origin: "written_value" });
    for (const item of fact.evidence) {
      if (typeof item.quote === "string") rows.push({ value: item.quote, origin: "quotation" });
    }
    return rows;
  }));
  const privacy: OutboundPrivacyBoundary = {
    pages: pageTexts,
    recordValues: recordRows.map((row) => row.value),
    recordOrigins: recordRows.map((row) => row.origin),
  };
  const factSemantics = factSemanticsOf(input.extractions, privacy);
  const deadline = input.deadline ?? startedAt + STUDY_AGENT_BUDGET.wallClockMs;
  const present = presentDocumentKindIds(input.pack.definitions, input.extractions.flatMap(labelsOf));
  const drafted = planInvestigationWindows({
    intent: input.intent,
    plan: input.plan,
    presentDocumentIds: present,
  });
  const compileWindow = (window: PlannedInvestigationWindow) => {
    if (window.definitionIds.length + window.questionIds.length === 0) return null;
    const kindIds = [...new Set(window.obligations.flatMap((item) => item.documentIds))];
    return compileInvestigationPrompt({
      pack: input.effective,
      specification: input.specification,
      evidence: input.evidence,
      intent: input.intent,
      disclosure: { decision: "WITHHELD" },
      factValues: [],
      factSemantics,
      privacyPages: pageTexts,
      authorizedPages: input.authorizedPages,
      limits: input.capacityLimits,
      windowScope: {
        definitionIds: window.definitionIds,
        questionIds: window.questionIds,
        priorFindingIds: [],
        toolNames: [...INVESTIGATION_AGENT_TOOL_NAMES],
        missingDocumentIds: window.missingDocumentIds,
        evidenceDocumentIds: sourceIdsFor(input.extractions, input.pack.definitions, kindIds),
      },
    });
  };
  let windows = [...drafted.windows];
  const taken = new Set(windows.map((window) => window.windowId));
  let capacityFailure = false;
  for (let guard = 0; guard < 24 && !capacityFailure; guard += 1) {
    let changed = false;
    for (let index = 0; index < windows.length; index += 1) {
      const window = windows[index]!;
      const compiled = compileWindow(window);
      if (!promptCapacity(compiled)) continue;
      const parts = subdivideInvestigationWindow(window, taken);
      if (!parts) {
        capacityFailure = true;
        break;
      }
      taken.add(parts[1].windowId);
      windows.splice(index, 1, parts[0], parts[1]);
      windows = retargetWindowDependents(windows, parts[0].windowId, parts[1].windowId);
      changed = true;
      break;
    }
    if (!changed) break;
  }
  let planned: InvestigationWindowPlan = { ...drafted, windows };
  let progress = resumeWindowProgress(planned, capacityFailure ? null : input.saved);
  const publish = async () => {
    if (input.onProgress) await input.onProgress(progress);
  };
  const stop = (
    code: string,
    resumable: boolean,
    safeMessage: string,
    boundaryHit?: OutboundBoundaryDiagnostic | null,
  ): InvestigationWindowRunResult => {
    const detail = windowDiagnostic(input.pack, progress, code, input.engineId);
    const boundaryField = boundaryHit ? formatOutboundBoundaryField(boundaryHit) : "";
    const field = boundaryField || detail.field;
    const counted = `windows=${progress.windows.length};complete=${progress.windows.filter((window) => window.status === "complete" || window.status === "settled").length}`;
    emitStructuredEvent({
      eventName: "mapping.investigation.incomplete",
      severity: "WARN",
      timestamp: new Date().toISOString(),
      component: "pipeline",
      operation: "canonicalize",
      stage: "ANALYZE",
      task: "investigation",
      correlationId: input.correlationId,
      processingRunId: input.runId,
      durationMs: Math.max(0, Math.trunc(clock() - startedAt)),
      rounds: progress.windows.reduce((sum, window) => sum + window.roundsUsed, 0),
      diagnosticReason: code,
      diagnosticField: field,
      errorDetail: boundaryField ? `${counted};boundary=${boundaryField}` : `${counted};${detail.field}`,
    });
    return {
      ok: false,
      progress,
      resumable,
      error: failure({
        correlationId: input.correlationId,
        runId: input.runId,
        code,
        resumable,
        safeMessage: `${detail.sentence} ${safeMessage}`,
        diagnosticField: field,
      }),
    };
  };
  const authorizationPause = async (): Promise<InvestigationWindowRunResult> => {
    progress = { ...progress, awaitingResourceAuthorization: true };
    await publish();
    return stop(
      "investigation_resource_authorization",
      false,
      "Checkpoint kept pending resource authorization. Your earlier study is unchanged.",
    );
  };
  if (capacityFailure) {
    return stop("investigation_capacity", false, "The investigation window does not fit a model request. Your earlier study is unchanged.");
  }
  if (planned.dependencyCycle) {
    return stop("investigation_incomplete", false, "The investigation could not be scheduled. Your earlier study is unchanged.");
  }
  const executableOf = () => planned.windows.filter((window) => window.executable);
  const bindLedger = () => {
    const executable = executableOf();
    const indexOf = new Map(executable.map((window, index) => [window.windowId, index]));
    const ledger = new CoordinatedInvestigationLedger(input.runId, input.pack, input.extractions, input.pages, input.intent);
    if (executable.length > 0 && !ledger.armCompletion({
      windowCount: executable.length,
      documentIds: input.pages.map((document) => document.documentId),
    })) return null;
    for (const window of executable) {
      const state = progress.windows.find((item) => item.windowId === window.windowId);
      const index = indexOf.get(window.windowId);
      if (!state || index === undefined || state.replay.length === 0) continue;
      ledger.presentWindow(index, { questionIds: requiredQuestions(planned.windows, window, input.intent) });
      for (const call of state.replay) ledger.execute(call);
    }
    return { ledger, indexOf };
  };
  let bound = bindLedger();
  if (!bound) {
    return stop("investigation_incomplete", false, "The investigation could not be scheduled. Your earlier study is unchanged.");
  }
  if (input.resourceAuthorization != null) {
    const granted = withGrant(progress, input.resourceAuthorization);
    if (granted !== progress) {
      const covered = aggregateAllows(granted, 1, STUDY_AGENT_BUDGET.minTurnOutputTokens);
      progress = { ...granted, awaitingResourceAuthorization: covered ? false : true };
      await publish();
    }
  }
  if (progress.awaitingResourceAuthorization === true && !aggregateAllows(progress, 1, STUDY_AGENT_BUDGET.minTurnOutputTokens)) {
    return authorizationPause();
  }
  await publish();
  let invocationInput = 0;
  let invocationOutput = 0;
  let resourceStop = false;
  const roundsAtStart = progress.windows.reduce((sum, window) => sum + window.roundsUsed, 0);
  const splitWindow = (window: PlannedInvestigationWindow): boolean => {
    const parts = subdivideInvestigationWindow(window, taken);
    if (!parts) return false;
    taken.add(parts[1].windowId);
    const index = planned.windows.findIndex((item) => item.windowId === window.windowId);
    if (index < 0) return false;
    const next = [...planned.windows];
    next.splice(index, 1, parts[0], parts[1]);
    planned = { ...planned, windows: retargetWindowDependents(next, parts[0].windowId, parts[1].windowId) };
    const added = startWindowProgress({ ...planned, windows: [parts[1]] }).windows[0];
    if (!added) return false;
    progress = { ...progress, windows: [...progress.windows.filter((item) => item.windowId !== parts[1].windowId), added] };
    const rebound = bindLedger();
    if (!rebound) return false;
    bound = rebound;
    return true;
  };

  while (bound) {
    const window = selectNextInvestigationWindow(planned, progress);
    if (!window) break;
    const index = bound.indexOf.get(window.windowId);
    const state = progress.windows.find((item) => item.windowId === window.windowId);
    if (index === undefined || !state) break;
    const questions = requiredQuestions(planned.windows, window, input.intent);
    bound.ledger.presentWindow(index, { questionIds: questions });
    const pending = questions.filter((id) => bound!.ledger.pendingWindowQuestionIds(index).includes(id) || (id.startsWith("intent:") && bound!.ledger.pendingIntentQuestionIds().includes(id)));
    const othersOpen = executableOf().some((item) => {
      if (item.windowId === window.windowId) return false;
      const itemState = progress.windows.find((row) => row.windowId === item.windowId);
      return !!itemState && itemState.status !== "complete" && itemState.status !== "settled" && itemState.status !== "blocked";
    });
    const questionsSettled = pending.length === 0 && (questions.length > 0 || state.modelTurns > 0);
    if (questionsSettled && (othersOpen || bound.ledger.finished)) {
      progress = completeInvestigationWindow(progress, window.windowId, {
        factIds: bound.ledger.acceptedFactIds(),
        questionIds: questions,
      });
      await publish();
      continue;
    }
    const compiled = compileWindow(window);
    if (promptCapacity(compiled)) {
      if (splitWindow(window)) continue;
      return stop("investigation_capacity", false, "The investigation window does not fit a model request. Your earlier study is unchanged.");
    }
    if (compiled && !compiled.ok) {
      progress = blockInvestigationWindow(progress, window.windowId);
      await publish();
      continue;
    }
    const outputTokens = Math.min(STUDY_AGENT_BUDGET.turnOutputTokens, STUDY_AGENT_BUDGET.maxOutputTokens - invocationOutput);
    const turnMs = Math.min(STUDY_AGENT_BUDGET.maxTurnMs, deadline - clock());
    if (outputTokens < STUDY_AGENT_BUDGET.minTurnOutputTokens || turnMs < STUDY_AGENT_BUDGET.minTurnMs) {
      resourceStop = true;
      break;
    }
    const promptText = compiled && compiled.ok
      ? compiled.value.sections.map((section) => section.text).join("\n\n")
      : "No pack clause is in this window. State uncertainty. Do not invent evidence.";
    const lastOpen = executableOf().every((item) => {
      if (item.windowId === window.windowId) return true;
      const itemState = progress.windows.find((row) => row.windowId === item.windowId);
      return itemState?.status === "complete" || itemState?.status === "settled" || itemState?.status === "blocked";
    });
    const verified = ledgerMark(window, bound.ledger, index);
    const resolved = new Set(verified.resolvedObligationIds);
    const previousResults = state.lastCallIds.flatMap((id) => {
      const result = bound!.ledger.resultFor(id);
      return result ? [{ content: result.content }] : [];
    });
    const content = buildInvestigationWindowContext({
      windowId: window.windowId,
      questions: pending.length > 0 ? pending : questions,
      missingDocumentIds: window.missingDocumentIds,
      unresolvedObligationIds: window.obligations.filter((item) => item.disposition !== "NOT_APPLICABLE" && !resolved.has(item.obligationId)).map((item) => item.obligationId),
      evidenceDigests: window.evidenceRecordDigests,
      factIds: verified.factIds,
      relationshipIds: verified.relationshipIds,
      conflictCount: verified.conflictCount,
      evidenceKeys: verified.evidenceKeys,
      discovered: bound.ledger.discoveredExtractions(),
      previousResults,
      promptText,
      lastOpen,
      retryNote: state.noProgressTurns > 0 || state.retryTurns > 0
        ? "The last turn did not add evidence, a resolved obligation, an evidence-backed question, a fact, a relationship, or a conflict."
        : "",
    });
    const boundaryMessage = "The analysis stopped before sending the record. Your earlier study is unchanged.";
    const promptPrivacy: OutboundPrivacyBoundary = {
      ...privacy,
      staticPack: attestStaticPackProse(promptText, input.effective),
    };
    const promptHit = diagnoseOutboundText(promptText, promptPrivacy, { windowId: window.windowId, payloadComponent: "compiled_section" });
    if (promptHit) return stop("investigation_record_text_boundary", false, boundaryMessage, promptHit);
    const contextHit = diagnoseOutboundText(contextHead(content), privacy, { windowId: window.windowId, payloadComponent: "window_context" });
    if (contextHit) return stop("investigation_record_text_boundary", false, boundaryMessage, contextHit);
    for (const result of previousResults) {
      const toolHit = diagnoseOutboundContent(result.content, privacy, { windowId: window.windowId, payloadComponent: "tool_result" });
      if (toolHit) return stop("investigation_record_text_boundary", false, boundaryMessage, toolHit);
    }
    const messages: StudyAgentMessage[] = [{ role: "user", content }];
    const request: Omit<StudyAgentTurnRequest, "contract_version"> = {
      task: "investigation",
      hive_id: input.hiveId,
      prompt_id: input.prompt.id,
      prompt_digest: input.prompt.digest,
      system_prompt: input.prompt.systemPrompt,
      messages,
      tools: INVESTIGATION_AGENT_TOOLS,
      max_output_tokens: outputTokens,
      timeout_seconds: Math.floor((turnMs - STUDY_AGENT_BUDGET.turnAbortMarginMs) / 1000),
    };
    const bytes = Buffer.byteLength(JSON.stringify(request), "utf8");
    const estimatedInput = Math.ceil(bytes / 3);
    // Compiler window limits are applied in compileInvestigationPrompt. The posted request uses the Hive Core byte ceiling.
    if (bytes > STUDY_AGENT_BUDGET.maxRequestBytes) {
      if (splitWindow(window)) continue;
      return stop("investigation_capacity", false, "The investigation window does not fit a model request. Your earlier study is unchanged.");
    }
    if (!aggregateAllows(progress, estimatedInput, outputTokens)) {
      return authorizationPause();
    }
    if (
      invocationInput + estimatedInput > STUDY_AGENT_BUDGET.maxInputTokens
      || estimateStudyAgentUsd(invocationInput + estimatedInput, invocationOutput + outputTokens) > STUDY_AGENT_BUDGET.maxEstimatedUsd
    ) {
      resourceStop = true;
      break;
    }
    let turn: Awaited<ReturnType<typeof callStudyAgentTurn>>;
    try {
      turn = await (input.callTurn ?? callStudyAgentTurn)(input.planner, {
        request,
        abortMs: turnMs,
        correlationId: input.correlationId,
        processingRunId: input.runId,
      });
    } catch (error) {
      await publish();
      if (error && typeof error === "object" && "errorCode" in error) {
        const hive = error as HiveError;
        const code = hive.diagnosticReason && REASON.test(hive.diagnosticReason) ? hive.diagnosticReason : "planner_unavailable";
        const detail = windowDiagnostic(input.pack, progress, code, input.engineId);
        return {
          ok: false,
          progress,
          resumable: true,
          error: createHiveError({
            errorCode: hive.errorCode,
            category: hive.category,
            stage: hive.stage,
            retryable: true,
            safeMessage: `${detail.sentence} ${hive.safeMessage}`.slice(0, 280),
            correlationId: hive.correlationId,
            operationId: hive.operationId ?? input.runId,
            diagnosticReason: code,
            diagnosticField: detail.field,
          }),
        };
      }
      throw error;
    }
    const calls = turn.toolCalls;
    const before = ledgerMark(window, bound.ledger, index);
    if (calls.length === 0) {
      progress = recordWindowTurn(progress, window.windowId, {
        inputTokens: turn.usage.promptTokens ?? estimatedInput,
        outputTokens: turn.usage.completionTokens ?? 0,
        toolCalls: 0,
        invalidCalls: 1,
        calls: [],
      });
      invocationInput += turn.usage.promptTokens ?? estimatedInput;
      invocationOutput += turn.usage.completionTokens ?? 0;
      progress = applyWindowTurnOutcome(progress, window.windowId, { advanced: false, retry: true });
      await publish();
      continue;
    }
    bound.ledger.beginTurn();
    const accepted = [...state.replay];
    const replay = [];
    for (const [offset, call] of calls.entries()) {
      const prior = accepted.find((item) => sameSubmission(item, call));
      const priorResult = prior ? bound.ledger.execute(prior) : null;
      const priorOk = priorResult ? (JSON.parse(priorResult.content) as { ok?: boolean }).ok === true : false;
      const duplicate = priorResult !== null && (priorOk || prior?.id === call.id);
      const result = duplicate && priorResult
        ? priorResult
        : offset >= STUDY_AGENT_BUDGET.maxCallsPerTurn
          ? bound.ledger.decline(call, "too_many_calls", "Too many tool calls for one turn.")
          : bound.ledger.execute(call);
      const toolHit = diagnoseOutboundContent(result.content, privacy, { windowId: window.windowId, payloadComponent: "tool_result" });
      if (toolHit) {
        return stop("investigation_record_text_boundary", false, "The analysis stopped before sending the record. Your earlier study is unchanged.", toolHit);
      }
      if (!duplicate) {
        const stored = { id: call.id, name: call.name, arguments: call.arguments };
        replay.push(stored);
        accepted.push(stored);
      }
    }
    const inputTokens = turn.usage.promptTokens ?? estimatedInput;
    const completionTokens = turn.usage.completionTokens ?? 0;
    invocationInput += inputTokens;
    invocationOutput += completionTokens;
    progress = recordWindowTurn(progress, window.windowId, {
      inputTokens,
      outputTokens: completionTokens,
      toolCalls: replay.length,
      invalidCalls: Object.values(bound.ledger.lastTurnRejectionCounts).reduce((sum, count) => sum + count, 0),
      calls: replay,
      turnCallIds: calls.map((call) => call.id),
    });
    const ledger = bound.ledger;
    const after = ledgerMark(window, ledger, index);
    const stillOpen = questions.filter((id) => ledger.pendingWindowQuestionIds(index).includes(id) || (id.startsWith("intent:") && ledger.pendingIntentQuestionIds().includes(id)));
    const stillOthers = executableOf().some((item) => {
      if (item.windowId === window.windowId) return false;
      const itemState = progress.windows.find((row) => row.windowId === item.windowId);
      return !!itemState && itemState.status !== "complete" && itemState.status !== "settled" && itemState.status !== "blocked";
    });
    if (stillOpen.length === 0 && (stillOthers || bound.ledger.finished)) {
      progress = completeInvestigationWindow(progress, window.windowId, {
        factIds: bound.ledger.acceptedFactIds(),
        questionIds: questions,
      });
    } else {
      const advanced = investigationMarkAdvanced(before, after);
      const refused = replay.length > 0 && replay.every((call) => bound!.ledger.resultFor(call.id)?.ok !== true);
      progress = applyWindowTurnOutcome(progress, window.windowId, { advanced, retry: refused });
    }
    await publish();
  }

  const executable = executableOf();
  const assembled = executable.length > 0 && executable.every((window) => progress.windows.find((item) => item.windowId === window.windowId)?.status === "complete")
    ? bound?.ledger.assemble() ?? null
    : null;
  if (assembled) return { ok: true, progress, proposal: assembled.proposal, record: assembled.record };
  const remain = investigationWindowsRemain(planned, progress);
  if (remain && resourceStop) {
    if (!aggregateAllows(progress, 1, STUDY_AGENT_BUDGET.minTurnOutputTokens)) {
      return authorizationPause();
    }
    const roundsNow = progress.windows.reduce((sum, window) => sum + window.roundsUsed, 0);
    const madeRound = roundsNow > roundsAtStart;
    const zeroTurnPauses = madeRound ? 0 : counted(progress.zeroTurnPauses) + 1;
    progress = {
      ...progress,
      resourcePauses: counted(progress.resourcePauses) + 1,
      zeroTurnPauses,
      awaitingResourceAuthorization: false,
    };
    await publish();
    if (!madeRound && zeroTurnPauses >= STUDY_AGENT_BUDGET.maxNoProgressTurns) {
      return stop(
        "investigation_scheduler_stalled",
        false,
        "The scheduler paused before a model turn. Your earlier study is unchanged.",
      );
    }
    return stop(
      "investigation_resource_paused",
      true,
      "The analysis reached a resource limit for this step. It will continue on the next step. Your earlier study is unchanged.",
    );
  }
  return stop(
    "investigation_incomplete",
    false,
    "The study did not pass validation, so it was not accepted. Your earlier study is unchanged.",
  );
}
