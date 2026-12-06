import {
  type CanonicalStudy,
  createHiveError,
  type HiveError,
  MIN_PLANNER_CALL_MS,
  type ReportAudience,
  type StudyView,
  type StudyViewContext,
  type StudyViewDrops,
  type WriteFactRecord,
  type Pack,
  type PackAudience,
  type PackReportTemplate,
  type WriteOutput,
  V5_CLIENT_TASK_TIMEOUT_MS,
  buildOpenIssues,
  buildQuestionRows,
  buildStudyView,
  describeJudgmentDrop,
  dropInvalidJudgments,
  dropRepeatedSentences,
  emptyNarrativeSectionIds,
  enforcePackWriteOrder,
  judgmentBasisEvidence,
  judgmentFailureAfterRewrite,
  judgmentHasRecordPhrase,
  judgmentNeedsRecordPhrase,
  judgmentStudyDate,
  formatReadingGradeLog,
  type JudgmentDrop,
  type JudgmentGuardInput,
  offendingReadingSentences,
  omitBlockOnlySections,
  omitUnmatchedAbbreviationSections,
  packNameSources,
  packWriteInput,
  primarySubjectFirstName,
  readingGrade,
  parseWriteOutput,
  presentRequestSignals,
  reorderIssueSections,
  requestableSettledCheckIds,
  retainParagraphIssueIds,
  sectionTemplateText,
  storedCalculationValue,
  stripCustomerCheckAuthority,
  type WriteSection,
  type WriteSentence,
} from "@hiveforyou/contracts";
import {
  READER_VOICE_PLACEHOLDER,
  applyVoiceRewrites,
  compileWriterSystemPrompt,
  dropInvalidFraming,
  dropInvalidGeneral,
  filledReassurances,
  flagStyleSentences,
  matchingWrongUnits,
  replaceRemainingReportDashes,
  unitRewriteInstruction,
  voiceAvoidWords,
  type UnitConstraint,
} from "@hiveforyou/contracts/writer-voice";

import { emitStructuredEvent } from "@/server/observability/logger";
import { PlannerJobHandoffError } from "@/server/study-preparation/planner-async-jobs";
import { callPlanner, type PlannerDeps } from "@/server/study-preparation/planner-client";
import { type WritePrompt, loadPromptCatalog } from "@/server/study-preparation/prompt-catalog";

/** Planner failures that mean the model answered but the answer was not a usable JSON object. */
const UNPARSEABLE_REASONS = new Set(["model_output_not_json", "model_output_invalid", "model_content_missing"]);

const TRUNCATION_REASON = "model_output_truncated";

export type WriteCallRecord = {
  readonly attempt: 1 | 2;
  readonly outcome: "ok" | "unparseable" | "failed";
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly latencyMs: number | null;
  readonly roundTripMs: number;
  readonly finishReason: string | null;
  readonly modelAlias: string | null;
  readonly resolvedModel: string | null;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly diagnosticReason: string | null;
};

type CallInput = {
  readonly planner: PlannerDeps;
  readonly correlationId: string;
  readonly runId: string;
};

export type WriteStudyInput = CallInput & {
  readonly canonicalStudy: CanonicalStudy;
  readonly facts: readonly WriteFactRecord[];
  readonly reportRole: ReportAudience;
  readonly audience: string;
  readonly intent: string;
  /** Optional view context (intent on the view, referenced documents for gap grouping). */
  readonly studyViewContext?: StudyViewContext;
  readonly pack?: Pack | null;
  readonly prompt?: WritePrompt;
  /**
   * Absolute time by which the write HTTP call must have aborted, at least 30s before the route's
   * maxDuration, so a timeout can be stored before the platform kills the function.
   */
  readonly deadlineMs?: number;
  readonly resolvePlannerTimeoutMs?: () => number | "expired";
  readonly clock?: () => number;
  /** Resume a write job from an earlier invocation instead of starting another model call. */
  readonly resumeJobId?: string | null;
  readonly onPlannerJobSubmitted?: (jobId: string) => Promise<void>;
};

export type WritePromptRecord = {
  readonly id: string;
  readonly digest: string;
};

export type WriteVoiceCounts = {
  readonly flagged: number;
  readonly rewritten: number;
  readonly droppedFraming: number;
  readonly generalKept: number;
  readonly generalDropped: number;
  readonly judgmentKept: number;
  readonly judgmentDropped: readonly JudgmentDrop[];
  readonly repeatedDropped: number;
  readonly emptySections: readonly string[];
  readonly dashesReplaced: number;
  readonly unitDropped: number;
  /** Signal ids found in the request. Empty when none apply. */
  readonly signals: readonly string[];
  /** Sections whose tagged paragraphs were moved into menu order. */
  readonly issuesReordered: number;
};

export type WriteStudyResult =
  | {
      ok: true;
      view: StudyView;
      drops: StudyViewDrops;
      malformed: Record<string, number>;
      calls: WriteCallRecord[];
      prompt: WritePromptRecord;
      voice: WriteVoiceCounts;
    }
  | { ok: false; error: HiveError; calls: WriteCallRecord[]; prompt: WritePromptRecord; handoffJobId?: string };

export const PACK_WRITE_INSTRUCTION = [
  "You are writing for the reader described under Reader. Use Situation, Knows and Does not know to choose what to explain and what to assume.",
  "Answer the reader's questions in the order given, in the sections that name them; answer only questions whose coverage is ANSWERABLE or PARTLY, from the cited facts - the unanswered ones are listed for you by a block.",
  "Follow Useful when and Leave out. Before finishing, apply the Success test and cut anything that does not help the reader meet it.",
].join(" ");

/** Payload for `hive-write/1`: verified canonical study, fact snippets only, intent and audience. */
export function buildWritePayload(
  canonicalStudy: CanonicalStudy,
  facts: readonly WriteFactRecord[],
  reportRole: ReportAudience,
  audience: string,
  intent: string,
  pack: Pack | null = null,
) {
  const packAudience: PackAudience = reportRole === "CUSTOMER" ? "customer" : "professional";
  const written = pack && !pack.briefOnly ? packWriteInput(pack, packAudience, canonicalStudy) : null;
  const issues = pack && !pack.briefOnly ? buildOpenIssues(canonicalStudy, pack) : [];
  const signals = pack && !pack.briefOnly ? presentRequestSignals(intent, canonicalStudy.checklist ?? [], pack.signals ?? []) : [];
  const report = written
    ? withIssueMenu(
        withQuestionMenu(omitBlockOnlySections(omitUnmatchedAbbreviationSections(written.report, pack!, facts)), pack!, canonicalStudy, facts, packAudience),
        issues,
      )
    : null;
  return {
    canonicalStudy,
    facts: facts.map((fact) => ({
      id: fact.id,
      subject: fact.subject,
      attribute: fact.attribute,
      valueAsWritten: fact.valueAsWritten,
      quote: fact.quote,
    })),
    reportRole,
    audience: audience.trim(),
    intent: intent.trim(),
    ...(written
      ? {
          packInstructions: PACK_WRITE_INSTRUCTION,
          ...written,
          report,
          signals,
        }
      : {}),
  };
}

/** Builds fact snippets from verified extractions for the write stage (first quote only). */
export function factRecordsFromExtractions(
  extractions: readonly { readonly documentId: string; readonly facts: readonly { readonly id: string; readonly subject: string; readonly attribute: string; readonly valueAsWritten: string; readonly evidence: readonly { readonly page: number; readonly quote: string }[] }[] }[],
): WriteFactRecord[] {
  return extractions.flatMap((extraction) =>
    extraction.facts.map((fact) => ({
      id: fact.id,
      subject: fact.subject,
      attribute: fact.attribute,
      valueAsWritten: fact.valueAsWritten,
      sourceDocumentId: extraction.documentId,
      pageNumber: fact.evidence[0]?.page ?? 0,
      quote: fact.evidence[0]?.quote ?? "",
    })),
  );
}

function asHiveError(error: unknown): HiveError | null {
  return error && typeof error === "object" && "errorCode" in error && "stage" in error ? (error as HiveError) : null;
}

const RETRY_NOTE = (reason: string) =>
  `Your previous answer could not be used (${reason}). Return only the JSON object described in the instructions, with no text before or after it.`;

function timeoutError(correlationId: string, runId: string): HiveError {
  return createHiveError({
    errorCode: "MODEL_TIMEOUT",
    category: "DEPENDENCY",
    stage: "ANALYZE",
    retryable: true,
    safeMessage: "The analysis model took too long to answer. You can try again.",
    correlationId,
    operationId: runId,
    diagnosticReason: "planner_timeout",
  });
}

function clipError(text: string): string {
  return text.length <= 300 ? text : text.slice(0, 300);
}

function failureFields(error: unknown): { errorCode: string; errorMessage: string } {
  const hive = asHiveError(error);
  if (hive) {
    const detail = hive.diagnosticReason?.trim() ?? "";
    return {
      errorCode: hive.errorCode,
      errorMessage: clipError(detail !== "" ? detail : `Error: ${hive.safeMessage}`),
    };
  }
  const name = error instanceof Error ? error.name : "Error";
  const message = error instanceof Error ? error.message : "Unknown error";
  return { errorCode: name, errorMessage: clipError(`${name}: ${message}`) };
}

function failedCall(attempt: 1 | 2, errorCode: string, reason: string, roundTripMs: number): WriteCallRecord {
  return {
    attempt,
    outcome: "failed",
    inputTokens: null,
    outputTokens: null,
    latencyMs: null,
    roundTripMs,
    finishReason: null,
    modelAlias: null,
    resolvedModel: null,
    errorCode,
    errorMessage: clipError(reason),
    diagnosticReason: reason,
  };
}

function plannerCallTimeoutMs(input: {
  readonly resolvePlannerTimeoutMs?: () => number | "expired";
  readonly deadlineMs?: number;
  readonly clock?: () => number;
}): number | "default" | "expired" {
  const now = (input.clock ?? Date.now)();
  const safeNow = Number.isFinite(now) ? now : Date.now();
  let budgetMs: number | "default" = "default";
  if (input.resolvePlannerTimeoutMs) {
    const computed = input.resolvePlannerTimeoutMs();
    if (computed === "expired") return "expired";
    if (typeof computed !== "number" || !Number.isFinite(computed) || computed < MIN_PLANNER_CALL_MS) {
      return "expired";
    }
    budgetMs = computed;
  }
  if (input.deadlineMs !== undefined) {
    if (!Number.isFinite(input.deadlineMs)) return "expired";
    const remaining = Math.floor(input.deadlineMs - safeNow);
    if (!Number.isFinite(remaining) || remaining < MIN_PLANNER_CALL_MS) return "expired";
    budgetMs =
      budgetMs === "default"
        ? Math.min(remaining, V5_CLIENT_TASK_TIMEOUT_MS)
        : Math.min(budgetMs, remaining);
  }
  if (budgetMs === "default") return "default";
  if (!Number.isFinite(budgetMs) || budgetMs < MIN_PLANNER_CALL_MS) return "expired";
  return budgetMs;
}

async function callWithRetry(
  input: CallInput & {
    prompt: WritePrompt;
    payload: Record<string, unknown>;
    deadlineMs?: number;
    resolvePlannerTimeoutMs?: () => number | "expired";
    clock?: () => number;
    resumeJobId?: string | null;
    onPlannerJobSubmitted?: (jobId: string) => Promise<void>;
  },
  calls: WriteCallRecord[],
): Promise<
  | { ok: true; value: WriteOutput; malformed: Record<string, number> }
  | { ok: false; error: HiveError; handoffJobId?: string }
> {
  const clock = input.clock ?? Date.now;
  let parseError: string | null = null;
  for (const attempt of [1, 2] as const) {
    const started = clock();
    const timeoutMs = plannerCallTimeoutMs(input);
    if (timeoutMs === "expired") {
      calls.push(failedCall(attempt, "MODEL_TIMEOUT", "planner_timeout", Math.max(0, clock() - started)));
      return { ok: false, error: timeoutError(input.correlationId, input.runId) };
    }
    const userPayload = parseError === null ? input.payload : { ...input.payload, retryNote: RETRY_NOTE(parseError) };
    try {
      const completion = await callPlanner(input.planner, {
        prompt: input.prompt,
        userPayload,
        correlationId: input.correlationId,
        processingRunId: input.runId,
        forceAsyncJob: true,
        asyncJob: {
          ...(attempt === 1 && input.resumeJobId ? { resumeJobId: input.resumeJobId } : {}),
          resolveRemainingMs: () => {
            const timeout = plannerCallTimeoutMs(input);
            return timeout === "default" ? Number.POSITIVE_INFINITY : timeout;
          },
          ...(input.onPlannerJobSubmitted ? { onJobSubmitted: input.onPlannerJobSubmitted } : {}),
        },
        ...(timeoutMs === "default" ? {} : { timeoutMs }),
      });
      const parsed = parseWriteOutput(completion.contentJson, issueMenusByHeading(input.payload));
      calls.push({
        attempt,
        outcome: parsed.ok ? "ok" : "unparseable",
        inputTokens: completion.usage.promptTokens,
        outputTokens: completion.usage.completionTokens,
        latencyMs: completion.latencyMs,
        roundTripMs: completion.roundTripMs,
        finishReason: completion.finishReason,
        modelAlias: completion.modelAlias,
        resolvedModel: completion.resolvedModel,
        errorCode: null,
        errorMessage: null,
        diagnosticReason: parsed.ok ? null : parsed.message,
      });
      if (parsed.ok) return { ok: true, value: parsed.value, malformed: parsed.malformed };
      parseError = parsed.message;
    } catch (error) {
      if (error instanceof PlannerJobHandoffError) {
        calls.push(failedCall(attempt, "MODEL_TIMEOUT", "planner_job_handoff", Math.max(0, clock() - started)));
        return { ok: false, error: timeoutError(input.correlationId, input.runId), handoffJobId: error.jobId };
      }
      const hiveError = asHiveError(error);
      if (!hiveError) {
        const failure = failureFields(error);
        calls.push(failedCall(attempt, failure.errorCode, failure.errorMessage, Math.max(0, clock() - started)));
        throw error;
      }
      const reason = hiveError.diagnosticReason ?? "";
      const failure = failureFields(error);
      const unparseable = hiveError.errorCode === "MODEL_OUTPUT_INVALID" && UNPARSEABLE_REASONS.has(reason);
      calls.push({
        attempt,
        outcome: unparseable ? "unparseable" : "failed",
        inputTokens: null,
        outputTokens: null,
        latencyMs: null,
        roundTripMs: Date.now() - started,
        finishReason: null,
        modelAlias: null,
        resolvedModel: null,
        errorCode: failure.errorCode,
        errorMessage: failure.errorMessage,
        diagnosticReason: reason || null,
      });
      if (hiveError.errorCode === "MODEL_TIMEOUT" || reason === TRUNCATION_REASON) {
        return { ok: false, error: hiveError };
      }
      if (!unparseable) return { ok: false, error: hiveError };
      parseError = reason;
    }
  }
  return {
    ok: false,
    error: createHiveError({
      errorCode: "MODEL_OUTPUT_INVALID",
      category: "MODEL",
      stage: "MERGE",
      retryable: false,
      safeMessage: "The model returned an answer we couldn't use.",
      correlationId: input.correlationId,
      operationId: input.runId,
      diagnosticReason: "write_unparseable_after_retry",
    }),
  };
}

function prepareWritePrompt(input: WriteStudyInput, prompt: WritePrompt): {
  prompt: WritePrompt;
  reassurances: readonly string[];
  avoidWords: readonly string[];
} {
  const pack = input.pack ?? null;
  const audience: PackAudience = input.reportRole === "CUSTOMER" ? "customer" : "professional";
  const voice = pack && !pack.briefOnly ? pack.personas.find((persona) => persona.audience === audience)?.voice : undefined;
  if (!prompt.systemPrompt.includes(READER_VOICE_PLACEHOLDER)) {
    return { prompt, reassurances: [], avoidWords: voiceAvoidWords(voice) };
  }
  const context = {
    firstName: primarySubjectFirstName(input.canonicalStudy, input.facts, pack ? packNameSources(pack) : []),
    audience,
  };
  const compiled = compileWriterSystemPrompt(prompt.systemPrompt, voice, context);
  return {
    prompt: { ...prompt, systemPrompt: compiled.text, digest: compiled.digest },
    reassurances: filledReassurances(voice, context),
    avoidWords: voiceAvoidWords(voice),
  };
}

/** Runs `hive-write/1` once (retry only on unusable JSON), then `buildStudyView`. */
export async function writeStudyView(input: WriteStudyInput): Promise<WriteStudyResult> {
  const basePrompt = input.prompt ?? loadPromptCatalog().write;
  const prepared = prepareWritePrompt(input, basePrompt);
  const prompt = prepared.prompt;
  const promptRecord = { id: prompt.id, digest: prompt.digest };
  const pack = input.pack ?? null;
  const payload = buildWritePayload(
    input.canonicalStudy,
    input.facts,
    input.reportRole,
    input.audience,
    input.intent,
    pack,
  );
  const calls: WriteCallRecord[] = [];
  const outcome = await callWithRetry(
    {
      ...input,
      prompt,
      payload,
      deadlineMs: input.deadlineMs,
      resolvePlannerTimeoutMs: input.resolvePlannerTimeoutMs,
      clock: input.clock,
      resumeJobId: input.resumeJobId,
      onPlannerJobSubmitted: input.onPlannerJobSubmitted,
    },
    calls,
  );
  if (!outcome.ok) {
    return {
      ok: false,
      error: outcome.error,
      calls,
      prompt: promptRecord,
      ...(outcome.handoffJobId ? { handoffJobId: outcome.handoffJobId } : {}),
    };
  }
  const packAudience: PackAudience = input.reportRole === "CUSTOMER" ? "customer" : "professional";
  const subjectFirstName = primarySubjectFirstName(input.canonicalStudy, input.facts, pack ? packNameSources(pack) : []);
  const packOrdered =
    pack && !pack.briefOnly
      ? enforcePackWriteOrder(outcome.value, pack, packAudience, subjectFirstName).output
      : outcome.value;
  const framed = dropInvalidFraming(packOrdered.sections, prepared.reassurances);
  const reportSections = [...(packAudience === "customer" ? pack?.customerReport?.sections ?? [] : pack?.professionalReport?.sections ?? [])].sort(
    (left, right) => left.order - right.order,
  );
  const general = dropInvalidGeneral(framed.sections, {
    allowsGeneral: reportSections.map((section) => section.allowsGeneral === true),
    firstName: subjectFirstName,
    facts: input.facts,
  });
  const stripped =
    input.reportRole === "CUSTOMER"
      ? general.sections.map((section) => ({
          ...section,
          paragraphs: section.paragraphs.map((paragraph) => ({
            ...paragraph,
            sentences: paragraph.sentences.map((sentence) => ({
              ...sentence,
              text: stripCustomerCheckAuthority(sentence.text),
            })),
          })),
        }))
      : general.sections;
  const repeated = dropRepeatedSentences(stripped);
  const guard = judgmentGuardInput(input.canonicalStudy, pack, input.facts, packAudience, reportSections);
  const judged = dropInvalidJudgments(repeated.sections, guard);
  const verified = await verifyJudgments({
    sections: judged.sections,
    guard,
    pack,
    study: input.canonicalStudy,
    planner: input.planner,
    correlationId: input.correlationId,
    runId: input.runId,
    calls,
    clock: input.clock,
  });
  const menus = pack && !pack.briefOnly ? issueMenusFor(reportSections, input.canonicalStudy, pack) : [];
  const ranked = pack && !pack.briefOnly
    ? reorderIssueSections(retainParagraphIssueIds(verified.sections, issueMenuIdsByIndex(verified.sections, menus)), menus)
    : { sections: verified.sections, reordered: 0 };
  const writeOutput = { ...packOrdered, sections: ranked.sections };
  const beforeRewrite = judgmentTextKeys(writeOutput.sections);
  const targetGrade = (packAudience === "customer" ? pack?.customerReport : pack?.professionalReport)?.readingGrade;
  const graded = await enforceReadingGrade({
    sections: writeOutput.sections,
    targetGrade: typeof targetGrade === "number" ? targetGrade : null,
    avoidWords: prepared.avoidWords,
    droppedFraming: framed.dropped,
    guard,
    unitChecks: unitConstraints(input.canonicalStudy, pack),
    prompt,
    payload,
    calls,
    planner: input.planner,
    correlationId: input.correlationId,
    audience: packAudience,
    runId: input.runId,
    deadlineMs: input.deadlineMs,
    resolvePlannerTimeoutMs: input.resolvePlannerTimeoutMs,
    clock: input.clock,
  });
  const rechecked = dropRewrittenJudgments(graded.sections, beforeRewrite, guard);
  const units = dropWrongUnitSentences(rechecked.sections, unitConstraints(input.canonicalStudy, pack));
  const repeatedAgain = dropRepeatedSentences(units.sections);
  const dashed = replaceRemainingReportDashes(repeatedAgain.sections);
  const gradedOutput = { ...writeOutput, sections: dashed.sections };
  const context: StudyViewContext = {
    ...(input.studyViewContext ?? {}),
    ...(input.intent.trim() !== "" ? { intent: input.intent.trim() } : {}),
    ...(pack && !pack.briefOnly ? { pack, reportAudience: packAudience } : {}),
  };
  const { view, drops } = buildStudyView(input.canonicalStudy, gradedOutput, input.facts, outcome.malformed, context);
  if ((drops.documentRequestSentencesDropped ?? 0) > 0) {
    emitStructuredEvent({
      eventName: "pipeline.write.document_request_narrative",
      severity: "INFO",
      timestamp: new Date().toISOString(),
      component: "pipeline",
      operation: "write",
      stage: "WRITE",
      correlationId: input.correlationId,
      audience: packAudience,
      outputCount: drops.documentRequestSentencesDropped,
    });
  }
  return {
    ok: true,
    view,
    drops,
    malformed: outcome.malformed,
    calls,
    prompt: promptRecord,
    voice: {
      flagged: graded.flagged,
      rewritten: graded.voiceRewritten,
      droppedFraming: framed.dropped,
      generalKept: general.kept,
      generalDropped: general.dropped,
      judgmentKept: countJudgments(dashed.sections),
      judgmentDropped: [...judged.dropped, ...verified.dropped, ...rechecked.dropped],
      repeatedDropped: repeated.dropped + repeatedAgain.dropped,
      emptySections: emptyNarrativeSectionIds(reportSections, dashed.sections, subjectFirstName),
      dashesReplaced: dashed.replaced,
      unitDropped: units.dropped,
      signals: signalIdsFrom(payload),
      issuesReordered: ranked.reordered,
    },
  };
}

const JUDGMENT_CHECK_TIMEOUT_MS = 90_000;
const JUDGMENT_CHECK_INSTRUCTION =
  "The basis is expert reference material supplied by the product, such as published norms or a rule. Treat it as true. Judge only whether the sentence's view follows from the case facts together with this basis. Arithmetic on the given values is allowed. Answer NOT_SUPPORTED only if the view contradicts them or needs information not given. Answer UNSURE only if the sentence is ambiguous.";

const DASH_REWRITE_INSTRUCTION = "Replace the dash with a comma, a full stop or 'like', and keep the meaning.";
const RECORD_REWRITE_INSTRUCTION = "Say the paper is not in the record provided, not that it was never done, and keep the view.";

function withIssueMenu<T extends PackReportTemplate>(
  report: T | null,
  issues: ReturnType<typeof buildOpenIssues>,
): T | null {
  if (!report) return null;
  return {
    ...report,
    sections: report.sections.map((section) =>
      /issue menu/i.test(sectionTemplateText(section)) ? { ...section, issueMenu: issues } : section,
    ),
  };
}

function issueMenusByHeading(payload: Record<string, unknown>): Map<string, ReadonlySet<string>> {
  const report = payload.report;
  const sections = report && typeof report === "object" ? (report as { sections?: unknown }).sections : undefined;
  const map = new Map<string, Set<string>>();
  if (!Array.isArray(sections)) return map;
  for (const section of sections) {
    if (!section || typeof section !== "object") continue;
    const heading = (section as { heading?: unknown }).heading;
    const menu = (section as { issueMenu?: unknown }).issueMenu;
    if (typeof heading !== "string" || !Array.isArray(menu)) continue;
    const ids = new Set<string>();
    for (const item of menu) {
      if (item && typeof item === "object" && typeof (item as { id?: unknown }).id === "string") ids.add((item as { id: string }).id);
    }
    map.set(heading, ids);
  }
  return map;
}

function signalIdsFrom(payload: Record<string, unknown>): string[] {
  if (!Array.isArray(payload.signals)) return [];
  return payload.signals.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const id = (item as { id?: unknown }).id;
    return typeof id === "string" && id !== "" ? [id] : [];
  });
}

function issueMenusFor(
  sections: readonly { readonly builtFromRaw: string; readonly narrative: string | null }[],
  study: CanonicalStudy,
  pack: Pack,
) {
  const issues = buildOpenIssues(study, pack);
  return sections.map((section) => (/issue menu/i.test(sectionTemplateText(section)) ? issues : null));
}

function withQuestionMenu(
  report: PackReportTemplate | null,
  pack: Pack,
  study: CanonicalStudy,
  facts: readonly WriteFactRecord[],
  audience: PackAudience,
): PackReportTemplate | null {
  if (!report) return null;
  const menu = buildQuestionRows(study, pack, new Map(facts.map((fact) => [fact.id, fact])), audience)
    .map((row) => ({ id: row.id, text: (row.statement ?? row.label ?? "").trim() }))
    .filter((row) => row.text !== "");
  return {
    ...report,
    sections: report.sections.map((section) =>
      /question menu/i.test(sectionTemplateText(section)) ? { ...section, questionMenu: menu } : section,
    ),
  };
}

function storedCalculations(study: CanonicalStudy) {
  const chosen = new Map<string, NonNullable<CanonicalStudy["calculations"]>[number]>();
  for (const row of study.calculations ?? []) {
    if (storedCalculationValue(row) === "" || chosen.has(row.id)) continue;
    chosen.set(row.id, row);
  }
  return [...chosen.values()].map((row) => ({
    id: row.id,
    value: storedCalculationValue(row),
    ...(row.unit ? { unit: row.unit } : {}),
    ...(row.inputs && row.inputs.length > 0 ? { inputs: row.inputs } : {}),
  }));
}

function chainIsMissing(item: NonNullable<CanonicalStudy["chains"]>[number]): boolean {
  return item.rows.some((row) => row.links.some((link) => "missing" in link && link.missing === true));
}

function unitConstraints(study: CanonicalStudy, pack: Pack | null): UnitConstraint[] {
  const defined = new Map((pack?.computedValues ?? []).map((row) => [row.id, row]));
  const constraints: UnitConstraint[] = [];
  for (const row of study.calculations ?? []) {
    const value = storedCalculationValue(row);
    const unit = row.unit?.trim() ?? "";
    const spec = defined.get(row.id);
    const wrongUnits = (spec?.wrongUnits ?? []).map((item) => item.trim()).filter((item) => item !== "");
    if (value === "" || unit === "" || wrongUnits.length === 0) continue;
    constraints.push({ label: spec?.label?.trim() || row.id, value, unit, wrongUnits });
  }
  return constraints;
}

function issueMenuIdsByIndex(
  sections: readonly { readonly heading: string }[],
  menus: readonly (readonly { readonly id: string }[] | null)[],
): Map<string, ReadonlySet<string>> {
  const map = new Map<string, Set<string>>();
  sections.forEach((section, index) => {
    const menu = menus[index];
    if (!menu) return;
    map.set(section.heading, new Set(menu.map((item) => item.id)));
  });
  return map;
}

function judgmentGuardInput(
  study: CanonicalStudy,
  pack: Pack | null,
  facts: readonly WriteFactRecord[],
  audience: PackAudience,
  reportSections: readonly { readonly judgmentBasis?: readonly string[]; readonly builtFromRaw: string; readonly narrative: string | null }[],
): JudgmentGuardInput {
  const voice = pack && !pack.briefOnly ? pack.personas.find((persona) => persona.audience === audience)?.voice : undefined;
  const issues = pack && !pack.briefOnly ? buildOpenIssues(study, pack) : [];
  return {
    audience,
    judgmentBasis: reportSections.map((section) => section.judgmentBasis ?? null),
    facts: facts.map((fact) => ({ id: fact.id, quote: fact.quote, valueAsWritten: fact.valueAsWritten })),
    calculations: storedCalculations(study),
    checks: (study.checklist ?? []).map((item) => ({ id: item.checkId, verdict: item.verdict })),
    chains: (study.chains ?? []).map((item) => ({ id: item.chainId, rows: item.rows.length, missing: chainIsMissing(item) })),
    recordPhrases: voice?.recordPhrases ?? [],
    documentSettledCheckIds: requestableSettledCheckIds(study),
    issueMenus: reportSections.map((section) => (/issue menu/i.test(sectionTemplateText(section)) ? issues : null)),
    basisKinds: (pack?.basisLabels ?? []).map((row) => ({ id: row.id, kind: row.kind })),
    rules: (pack?.judgmentRules ?? []).map((rule) => ({
      id: rule.id,
      basis: rule.basis,
      compute: rule.compute,
      labels: rule.labels,
    })),
  };
}

function countJudgments(sections: readonly WriteSection[]): number {
  return sections.reduce(
    (sum, section) => sum + section.paragraphs.reduce((inner, paragraph) => inner + paragraph.sentences.filter((sentence) => sentence.kind === "judgment").length, 0),
    0,
  );
}

function judgmentTextKeys(sections: readonly WriteSection[]): Map<string, string> {
  const keys = new Map<string, string>();
  sections.forEach((section, sectionIndex) => {
    let index = 0;
    for (const paragraph of section.paragraphs) {
      for (const sentence of paragraph.sentences) {
        if (sentence.kind === "judgment") keys.set(`${sectionIndex}\n${index}`, sentence.text);
        index += 1;
      }
    }
  });
  return keys;
}

function dropRewrittenJudgments(
  sections: readonly WriteSection[],
  before: ReadonlyMap<string, string>,
  guard: JudgmentGuardInput,
): { sections: WriteSection[]; dropped: JudgmentDrop[] } {
  const dropped: JudgmentDrop[] = [];
  const next = sections.map((section, sectionIndex) => {
    let index = 0;
    const paragraphs = section.paragraphs.flatMap((paragraph) => {
      const sentences = paragraph.sentences.filter((sentence) => {
        const key = `${sectionIndex}\n${index}`;
        index += 1;
        if (sentence.kind !== "judgment") return true;
        const previous = before.get(key) ?? null;
        const reason = judgmentFailureAfterRewrite(sentence, previous, guard);
        if (!reason) return true;
        dropped.push(describeJudgmentDrop(reason, section.heading, sentence));
        return false;
      });
      return sentences.length > 0 ? [{ sentences }] : [];
    });
    return { ...section, paragraphs };
  });
  return { sections: next, dropped };
}

function locatedJudgments(sections: readonly WriteSection[]): { sectionIndex: number; paragraphIndex: number; sentenceIndex: number; heading: string; sentence: WriteSentence }[] {
  const located: { sectionIndex: number; paragraphIndex: number; sentenceIndex: number; heading: string; sentence: WriteSentence }[] = [];
  sections.forEach((section, sectionIndex) => {
    section.paragraphs.forEach((paragraph, paragraphIndex) => {
      paragraph.sentences.forEach((sentence, sentenceIndex) => {
        if (sentence.kind === "judgment") located.push({ sectionIndex, paragraphIndex, sentenceIndex, heading: section.heading, sentence });
      });
    });
  });
  return located;
}

function checkerStudyDate(study: CanonicalStudy, pack: Pack | null): string | undefined {
  return judgmentStudyDate({
    studyDate: study.studyDate,
    calculations: (study.calculations ?? []).map((row) => ({
      id: row.id,
      value: storedCalculationValue(row),
      inputs: row.inputs,
    })),
    caseDayCounts: (pack?.computedValues ?? [])
      .filter((row) => row.op === "DAYS_BETWEEN" && row.per === "case")
      .map((row) => ({ id: row.id, inputs: row.inputs })),
  });
}

function judgmentCheckRows(located: ReturnType<typeof locatedJudgments>, guard: JudgmentGuardInput, pack: Pack | null, study: CanonicalStudy) {
  const questions = new Map((pack?.checks ?? []).map((check) => [check.id, check.question]));
  const checklist = study.checklist ?? guard.checks.map((row) => ({ checkId: row.id, verdict: row.verdict, factIds: [] as string[], note: "" }));
  const studyDate = checkerStudyDate(study, pack);
  const issues = pack && !pack.briefOnly ? buildOpenIssues(study, pack) : [];
  const ranking = pack?.rankings?.[0];
  const rankRule = pack?.generalNotes.find((note) => note.id === ranking?.note)?.text ?? "";
  return located.map((item, index) => ({
    index,
    text: item.sentence.text,
    ...(studyDate ? { studyDate } : {}),
    facts: item.sentence.factIds.map((id) => {
      const fact = guard.facts.find((row) => row.id === id);
      return { id, quote: fact?.quote ?? "", value: fact?.valueAsWritten ?? "" };
    }),
    basis: judgmentBasisEvidence({
      basisIds: item.sentence.basis ?? [],
      labels: pack?.basisLabels ?? [],
      calculations: storedCalculations(study),
      computed: (pack?.computedValues ?? []).map((row) => ({ id: row.id, op: row.op })),
      rules: guard.rules,
      tables: pack?.referenceTables ?? [],
      checks: checklist.map((row) => {
        const question = questions.get(row.checkId);
        return {
          id: row.checkId,
          verdict: row.verdict,
          factIds: row.factIds,
          note: row.note ?? "",
          ...(question ? { question } : {}),
        };
      }),
      chains: (pack?.chains ?? []).map((row) => ({ id: row.id, label: row.label, links: row.links })),
      chainRows: (study.chains ?? []).map((row) => ({ chainId: row.chainId, rows: row.rows })),
      notes: (pack?.generalNotes ?? []).map((row) => ({ id: row.id, text: row.text })),
      facts: guard.facts,
      issues,
      rankRule,
    }),
  }));
}

function unitInstructions(
  sections: readonly { readonly heading: string; readonly sentences: readonly { readonly text: string }[] }[],
  constraints: readonly UnitConstraint[],
  flagged: readonly { readonly sectionHeading: string; readonly index: number; readonly reason: string }[],
): string[] {
  const keys = new Set(
    flagged.filter((row) => row.reason.split(",").includes("unit")).map((row) => `${row.sectionHeading}\n${row.index}`),
  );
  const used = new Set<string>();
  const lines: string[] = [];
  for (const section of sections) {
    section.sentences.forEach((sentence, index) => {
      if (!keys.has(`${section.heading}\n${index}`)) return;
      for (const constraint of matchingWrongUnits(sentence.text, constraints)) {
        const key = `${constraint.label}\0${constraint.unit}\0${constraint.wrongUnits.join("|")}`;
        if (used.has(key)) continue;
        used.add(key);
        lines.push(unitRewriteInstruction(constraint));
      }
    });
  }
  return lines;
}

function dropWrongUnitSentences(sections: readonly WriteSection[], constraints: readonly UnitConstraint[]): { sections: WriteSection[]; dropped: number } {
  let dropped = 0;
  const next = sections.map((section) => ({
    ...section,
    paragraphs: section.paragraphs.flatMap((paragraph) => {
      const sentences = paragraph.sentences.filter((sentence) => {
        if (matchingWrongUnits(sentence.text, constraints).length === 0) return true;
        dropped += 1;
        return false;
      });
      return sentences.length > 0 ? [{ sentences }] : [];
    }),
  }));
  return { sections: next, dropped };
}

function parseJudgmentVerdicts(content: unknown): Map<number, { verdict: string; reason: string | null }> {
  const rows = Array.isArray(content)
    ? content
    : content && typeof content === "object" && Array.isArray((content as { judgments?: unknown }).judgments)
      ? (content as { judgments: unknown[] }).judgments
      : content && typeof content === "object" && Array.isArray((content as { results?: unknown }).results)
        ? (content as { results: unknown[] }).results
        : [];
  const verdicts = new Map<number, { verdict: string; reason: string | null }>();
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as { index?: unknown; verdict?: unknown; reason?: unknown };
    if (typeof record.index !== "number" || typeof record.verdict !== "string") continue;
    verdicts.set(record.index, {
      verdict: record.verdict.trim().toUpperCase(),
      reason: typeof record.reason === "string" ? record.reason : null,
    });
  }
  return verdicts;
}

function withoutJudgments(sections: readonly WriteSection[], drop: ReadonlySet<string>): WriteSection[] {
  return sections.map((section, sectionIndex) => ({
    ...section,
    paragraphs: section.paragraphs.flatMap((paragraph, paragraphIndex) => {
      const sentences = paragraph.sentences.filter((sentence, sentenceIndex) => !drop.has(`${sectionIndex}\n${paragraphIndex}\n${sentenceIndex}`));
      return sentences.length > 0 ? [{ ...paragraph, sentences }] : [];
    }),
  }));
}

async function verifyJudgments(input: {
  sections: readonly WriteSection[];
  guard: JudgmentGuardInput;
  pack: Pack | null;
  study: WriteStudyInput["canonicalStudy"];
  planner: WriteStudyInput["planner"];
  correlationId: string;
  runId: string;
  calls: WriteCallRecord[];
  clock?: () => number;
}): Promise<{ sections: WriteSection[]; dropped: JudgmentDrop[] }> {
  const located = locatedJudgments(input.sections);
  if (located.length === 0) return { sections: [...input.sections], dropped: [] };
  const started = (input.clock ?? Date.now)();
  const dropAll = (): { sections: WriteSection[]; dropped: JudgmentDrop[] } => ({
    sections: withoutJudgments(
      input.sections,
      new Set(located.map((item) => `${item.sectionIndex}\n${item.paragraphIndex}\n${item.sentenceIndex}`)),
    ),
    dropped: located.map((item) => describeJudgmentDrop("h", item.heading, item.sentence, { verdict: null, reason: null })),
  });
  try {
    const prompt = loadPromptCatalog().judgmentCheck;
    const completion = await callPlanner(input.planner, {
      prompt,
      userPayload: {
        instruction: JUDGMENT_CHECK_INSTRUCTION,
        judgments: judgmentCheckRows(located, input.guard, input.pack, input.study),
      },
      correlationId: input.correlationId,
      processingRunId: input.runId,
      timeoutMs: JUDGMENT_CHECK_TIMEOUT_MS,
    });
    input.calls.push({
      attempt: 1,
      outcome: "ok",
      inputTokens: completion.usage.promptTokens,
      outputTokens: completion.usage.completionTokens,
      latencyMs: completion.latencyMs,
      roundTripMs: completion.roundTripMs,
      finishReason: completion.finishReason,
      modelAlias: completion.modelAlias,
      resolvedModel: completion.resolvedModel,
      errorCode: null,
      errorMessage: null,
      diagnosticReason: "judgment_check",
    });
    const verdicts = parseJudgmentVerdicts(completion.contentJson);
    const drop = new Set<string>();
    const dropped: JudgmentDrop[] = [];
    located.forEach((item, index) => {
      const parsed = verdicts.get(index);
      if (parsed?.verdict === "SUPPORTED") return;
      drop.add(`${item.sectionIndex}\n${item.paragraphIndex}\n${item.sentenceIndex}`);
      const checkerVerdict = parsed?.verdict === "NOT_SUPPORTED" || parsed?.verdict === "UNSURE" ? parsed.verdict : null;
      dropped.push(describeJudgmentDrop("h", item.heading, item.sentence, { verdict: checkerVerdict, reason: parsed?.reason ?? null }));
    });
    return { sections: withoutJudgments(input.sections, drop), dropped };
  } catch (error) {
    const failure = failureFields(error);
    input.calls.push({
      attempt: 1,
      outcome: "failed",
      inputTokens: null,
      outputTokens: null,
      latencyMs: null,
      roundTripMs: Math.max(0, (input.clock ?? Date.now)() - started),
      finishReason: null,
      modelAlias: null,
      resolvedModel: null,
      errorCode: failure.errorCode,
      errorMessage: failure.errorMessage,
      diagnosticReason: "judgment_check",
    });
    return dropAll();
  }
}

function sectionSentences(sections: readonly WriteSection[]) {
  return sections.map((section) => ({
    heading: section.heading,
    sentences: section.paragraphs.flatMap((paragraph) =>
      paragraph.sentences.map((sentence) => ({
        text: sentence.text,
        factIds: [...sentence.factIds],
        ...(sentence.kind === "framing" || sentence.kind === "general" || sentence.kind === "judgment" ? { kind: sentence.kind } : {}),
        ...(sentence.basis ? { basis: [...sentence.basis] } : {}),
      })),
    ),
  }));
}

function sectionsFromFlat(
  original: readonly WriteSection[],
  flat: readonly { heading: string; sentences: { text: string; factIds: string[] }[] }[],
): WriteSection[] {
  return original.map((section, sectionIndex) => {
    const sentences = flat[sectionIndex]?.sentences ?? [];
    let cursor = 0;
    return {
      ...section,
      paragraphs: section.paragraphs.map((paragraph) => ({
        sentences: paragraph.sentences.map((sentence) => {
          const next = sentences[cursor] ?? sentence;
          cursor += 1;
          return { ...sentence, text: next.text, factIds: [...next.factIds] };
        }),
      })),
    };
  });
}

function readingGradeField(
  sections: readonly WriteSection[],
  rewritten: number,
  kept: number,
  flagged: number,
  voiceRewritten: number,
  droppedFraming: number,
  when: "before" | "after",
): string {
  const grades = sections.map((section) =>
    readingGrade(section.paragraphs.flatMap((paragraph) => paragraph.sentences.map((sentence) => sentence.text)).join(" ")),
  );
  return `${when},${formatReadingGradeLog(grades)},rewritten:${rewritten},kept:${kept},flagged:${flagged},voiceRewritten:${voiceRewritten},droppedFraming:${droppedFraming}`;
}

const REWRITE_INSTRUCTION =
  "Rewrite only these sentences at the target grade. Keep the meaning, every value, the factIds and the basis exactly.";

async function enforceReadingGrade(input: {
  sections: readonly WriteSection[];
  targetGrade: number | null;
  avoidWords: readonly string[];
  droppedFraming: number;
  guard: JudgmentGuardInput;
  unitChecks: readonly UnitConstraint[];
  prompt: WritePrompt;
  payload: Record<string, unknown>;
  calls: WriteCallRecord[];
  planner: WriteStudyInput["planner"];
  correlationId: string;
  audience: "customer" | "professional";
  runId: string;
  deadlineMs?: number;
  resolvePlannerTimeoutMs?: () => number | "expired";
  clock?: () => number;
}): Promise<{ sections: WriteSection[]; flagged: number; voiceRewritten: number }> {
  const log = (
    sections: readonly WriteSection[],
    rewritten: number,
    kept: number,
    flagged: number,
    voiceRewritten: number,
    when: "before" | "after",
  ) => {
    emitStructuredEvent({
      eventName: "pipeline.write.reading_grade",
      severity: "INFO",
      timestamp: new Date().toISOString(),
      component: "pipeline",
      operation: "write",
      stage: "WRITE",
      correlationId: input.correlationId,
      audience: input.audience,
      diagnosticField: readingGradeField(sections, rewritten, kept, flagged, voiceRewritten, input.droppedFraming, when),
    });
  };
  const flat = sectionSentences(input.sections);
  const styleFlagged = flagStyleSentences(flat, input.avoidWords, input.audience, (sentence) => {
    const reasons: string[] = [];
    if (judgmentNeedsRecordPhrase(sentence, input.guard) && !judgmentHasRecordPhrase(sentence.text, input.guard.recordPhrases ?? [])) {
      reasons.push("record");
    }
    if (matchingWrongUnits(sentence.text, input.unitChecks).length > 0) reasons.push("unit");
    return reasons;
  });
  const gradeFlagged = input.targetGrade == null ? [] : offendingReadingSentences(flat, input.targetGrade);
  const framingAt = new Set<string>();
  for (const section of flat) {
    section.sentences.forEach((sentence, index) => {
      if (sentence.kind === "framing") framingAt.add(`${section.heading}\n${index}`);
    });
  }
  const byKey = new Map<string, { sectionHeading: string; index: number; text: string; factIds: readonly string[] }>();
  for (const row of [...gradeFlagged, ...styleFlagged]) {
    const key = `${row.sectionHeading}\n${row.index}`;
    const reasons = "reason" in row && typeof row.reason === "string" ? row.reason.split(",") : [];
    if (framingAt.has(key) && !reasons.includes("unit") && !reasons.includes("record")) continue;
    byKey.set(key, row);
  }
  const offending = [...byKey.values()];
  log(input.sections, 0, offending.length, styleFlagged.length, 0, "before");
  if (offending.length === 0) return { sections: [...input.sections], flagged: 0, voiceRewritten: 0 };
  const started = (input.clock ?? Date.now)();
  const timeoutMs = plannerCallTimeoutMs(input);
  if (timeoutMs === "expired") {
    log(input.sections, 0, offending.length, styleFlagged.length, 0, "after");
    return { sections: [...input.sections], flagged: styleFlagged.length, voiceRewritten: 0 };
  }
  try {
    const completion = await callPlanner(input.planner, {
      prompt: input.prompt,
      userPayload: {
        ...input.payload,
        sections: input.sections,
        rewrite: {
          ...(input.targetGrade == null ? {} : { targetGrade: input.targetGrade }),
          sentences: offending,
        },
        instruction: [
          input.targetGrade == null
            ? "Rewrite only these sentences. Keep the meaning, every value, the factIds and the basis exactly."
            : REWRITE_INSTRUCTION,
          styleFlagged.some((row) => row.reason.split(",").includes("dash")) ? DASH_REWRITE_INSTRUCTION : "",
          styleFlagged.some((row) => row.reason.split(",").includes("record")) ? RECORD_REWRITE_INSTRUCTION : "",
          ...unitInstructions(flat, input.unitChecks, styleFlagged),
        ].filter((line) => line !== "").join(" "),
      },
      correlationId: input.correlationId,
      processingRunId: input.runId,
      ...(timeoutMs === "default" ? {} : { timeoutMs }),
    });
    input.calls.push({
      attempt: 1,
      outcome: "ok",
      inputTokens: completion.usage.promptTokens,
      outputTokens: completion.usage.completionTokens,
      latencyMs: completion.latencyMs,
      roundTripMs: completion.roundTripMs,
      finishReason: completion.finishReason,
      modelAlias: completion.modelAlias,
      resolvedModel: completion.resolvedModel,
      errorCode: null,
      errorMessage: null,
      diagnosticReason: "reading_grade_rewrite",
    });
    const parsed = parseRewriteSentences(completion.contentJson);
    const applied = applyVoiceRewrites(flat, parsed, {
      targetGrade: input.targetGrade,
      avoidWords: input.avoidWords,
      audience: input.audience,
      styleFlagged: new Set(styleFlagged.map((row) => `${row.sectionHeading}\n${row.index}`)),
    });
    const sections = sectionsFromFlat(input.sections, applied.sections);
    log(sections, applied.rewritten, applied.kept, styleFlagged.length, applied.voiceRewritten, "after");
    return { sections, flagged: styleFlagged.length, voiceRewritten: applied.voiceRewritten };
  } catch (error) {
    const failure = failureFields(error);
    input.calls.push({
      attempt: 1,
      outcome: "failed",
      inputTokens: null,
      outputTokens: null,
      latencyMs: null,
      roundTripMs: Math.max(0, (input.clock ?? Date.now)() - started),
      finishReason: null,
      modelAlias: null,
      resolvedModel: null,
      errorCode: failure.errorCode,
      errorMessage: failure.errorMessage,
      diagnosticReason: "reading_grade_rewrite",
    });
    log(input.sections, 0, offending.length, styleFlagged.length, 0, "after");
    return { sections: [...input.sections], flagged: styleFlagged.length, voiceRewritten: 0 };
  }
}

function parseRewriteSentences(content: unknown): { sectionHeading: string; index: number; text: string; factIds: string[]; basis?: string[] }[] {
  if (!content || typeof content !== "object") return [];
  const record = content as Record<string, unknown>;
  const rewrite = record.rewrite;
  const fromRewrite =
    rewrite && typeof rewrite === "object" && Array.isArray((rewrite as { sentences?: unknown }).sentences)
      ? (rewrite as { sentences: unknown[] }).sentences
      : Array.isArray(record.sentences)
        ? record.sentences
        : [];
  const direct = fromRewrite.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const text = typeof row.text === "string" ? row.text : "";
    const sectionHeading = typeof row.sectionHeading === "string" ? row.sectionHeading : "";
    const index = typeof row.index === "number" ? row.index : -1;
    const factIds = Array.isArray(row.factIds) ? row.factIds.filter((id): id is string => typeof id === "string") : [];
    const basis = Array.isArray(row.basis) ? row.basis.filter((id): id is string => typeof id === "string") : undefined;
    if (text === "" || sectionHeading === "" || index < 0) return [];
    return [{ sectionHeading, index, text, factIds, ...(basis ? { basis } : {}) }];
  });
  if (direct.length > 0) return direct;
  const parsed = parseWriteOutput(content);
  if (!parsed.ok) return [];
  return parsed.value.sections.flatMap((section) => {
    let index = 0;
    return section.paragraphs.flatMap((paragraph) =>
      paragraph.sentences.map((sentence) => ({
        sectionHeading: section.heading,
        index: index++,
        text: sentence.text,
        factIds: [...sentence.factIds],
      })),
    );
  });
}
