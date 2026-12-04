import { applyReadStudyCalculations, calculationFieldsFor, proposedTagsFrom } from "@hiveforyou/contracts/calculations";
import {
  applyPackCanonicalizeOutput,
  domainPackToLegacyPack,
  type CanonicalStudy,
  type CanonicalStudyDrops,
  type DocExtraction,
  type GapFillLink,
  type HiveError,
  type PackCanonicalizeDrops,
  type StageMetric,
  createHiveError,
  mergeReadStudyReaderOutputs,
  parseCanonicalStudy,
  readStudyCaseBrief,
  readStudyReaderBrief,
  type ReadStudyMergeCounts,
} from "@hiveforyou/contracts";
import type { InvestigationEnginePin } from "@hiveforyou/contracts/investigation";
import { emitStructuredEvent } from "@/server/observability/logger";
import {
  buildCanonicalizeDocuments,
  canonicalStudyWithoutAssessment,
  canonicalizePageStats,
  cleanAcceptedCanonicalStudy,
  type CanonicalizePageStats,
} from "@/server/pipeline/canonicalize-runner";
import { runReadStudyJobs, type ReadStudyCall, type ReadStudyPartResult } from "@/server/pipeline/read-study-jobs";
import { PlannerJobHandoffError } from "@/server/study-preparation/planner-async-jobs";
import { type PromptCatalog } from "@/server/study-preparation/prompt-catalog";
import { STUDY_ENGINE_MARKER, currentStudyEngineDigest } from "@/server/study-preparation/study-rebuild-reasons";
import type { AnalysisWorkflowDeps } from "./analysis-workflow";
import type { CanonicalizeRunResult } from "./v5-pipeline-stages";
import {
  extractPlannerTimeoutMs,
  persistReadStudyPlannerJobs,
  type PlannerJobRef,
  type ReadStudyJobKey,
  type V5StageOutputs,
} from "./v5-pipeline-stages";

const EMPTY_DROPS = {
  unknownFactIds: 0,
  spineMarkedUnsupported: 0,
  conflictsDropped: 0,
  unknownCheckIds: 0,
  checksNotAssessed: 0,
  personaQuestionsNotAssessed: 0,
};

const EMPTY_COUNTS: ReadStudyMergeCounts = {
  personaCoverageDropped: 0,
  checklistFromCustomer: 0,
  standingQuestionsDropped: 0,
};

const EMPTY_STATS: CanonicalizePageStats = { pageChars: 0, documentsWithPages: 0, pagesOmitted: 0 };

const CUSTOMER_OUTPUTS = ["personaCoverage", "checklist", "standingQuestions", "questionOrder"] as const;
const PROFESSIONAL_OUTPUTS = ["personaCoverage", "checklist", "chains", "standingQuestions", "uploadSatisfaction"] as const;

type ReadStudyDrops = typeof EMPTY_DROPS;

function dropCounts(
  studyDrops: CanonicalStudyDrops | null,
  packDrops: PackCanonicalizeDrops | null,
): ReadStudyDrops {
  return {
    unknownFactIds: studyDrops?.unknownFactIds ?? 0,
    spineMarkedUnsupported: studyDrops?.spineMarkedUnsupported ?? 0,
    conflictsDropped: studyDrops?.conflictsDropped ?? 0,
    unknownCheckIds: packDrops?.unknownCheckIds ?? 0,
    checksNotAssessed: packDrops?.checksNotAssessed ?? 0,
    personaQuestionsNotAssessed: packDrops?.personaQuestionsNotAssessed ?? 0,
  };
}

function rejectionSummary(drops: ReadStudyDrops, counts: ReadStudyMergeCounts): string {
  const parts = [
    `unknown_fact_ids:${drops.unknownFactIds}`,
    `spine_marked_unsupported:${drops.spineMarkedUnsupported}`,
    `conflicts_dropped:${drops.conflictsDropped}`,
    `unknown_check_ids:${drops.unknownCheckIds}`,
    `checks_not_assessed:${drops.checksNotAssessed}`,
    `persona_questions_not_assessed:${drops.personaQuestionsNotAssessed}`,
    `coverage_dropped:${counts.personaCoverageDropped}`,
    `checklist_customer:${counts.checklistFromCustomer}`,
    `standing_dropped:${counts.standingQuestionsDropped}`,
  ];
  while (parts.join(",").length > 200 && parts.length > 6) parts.pop();
  return parts.join(",");
}

function payloadBytes(payload: Record<string, unknown>): number {
  return Buffer.byteLength(JSON.stringify(payload), "utf8");
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function readerOutputsOk(content: unknown, keys: readonly string[]): { ok: true } | { ok: false; reason: string } {
  const record = asRecord(content);
  if (!record) return { ok: false, reason: "reader_output_not_object" };
  for (const key of keys) {
    if (!Array.isArray(record[key])) return { ok: false, reason: "reader_output_missing" };
  }
  return { ok: true };
}

function withReadStudyNotes(
  study: CanonicalStudy,
  pin: InvestigationEnginePin,
  missing: readonly ("customer" | "professional")[],
): CanonicalStudy {
  const identity = pin.packSource.identity;
  const digest = typeof pin.compiledDigest === "string" && pin.compiledDigest.trim() !== "" ? pin.compiledDigest.trim() : null;
  return {
    ...study,
    questionOrder: [
      ...(study.questionOrder ?? []),
      `pack-id:${identity.packId}`,
      `pack-version:${identity.version}`,
      ...(digest ? [`pack-digest:${digest}`] : []),
      STUDY_ENGINE_MARKER,
      ...missing.map((audience) => `assessment-missing:${audience}`),
    ],
  };
}

function callsOf(result: ReadStudyPartResult | undefined): ReadStudyCall[] {
  if (!result) return [];
  return result.ok ? result.calls : result.calls;
}

/**
 * The verified case, with code-assigned ids, as the readers receive it.
 * Key order is fixed so two builds of the same study are the same bytes.
 */
export function readStudyCaseContext(study: CanonicalStudy) {
  return {
    domainLabel: study.domainLabel,
    spineSource: study.spineSource,
    documents: study.documents.map((document) => ({
      sourceDocumentId: document.sourceDocumentId,
      role: document.role,
      typeInPlainWords: document.typeInPlainWords,
      date: document.date,
    })),
    spine: study.spine.map((element) => ({
      id: element.id,
      label: element.label,
      status: element.status,
      supportingFactIds: element.supportingFactIds,
      contradictingFactIds: element.contradictingFactIds,
      updatingFactIds: element.updatingFactIds,
      missing: element.missing,
    })),
    conflicts: study.conflicts.map((conflict) => ({
      id: conflict.id,
      statement: conflict.statement,
      factIds: conflict.factIds,
    })),
    gaps: study.gaps.map((gap) => ({
      id: gap.id,
      kind: gap.kind,
      title: gap.title,
      statement: gap.statement,
    })),
  };
}

/**
 * Read-Study: the case job runs first. Code verifies that study, then the customer and professional
 * jobs run together, each with the verified study and every page. Code merges the reader answers
 * and runs pack apply.
 */
export async function runReadStudy(input: {
  deps: AnalysisWorkflowDeps;
  run: { id: string; hiveId: string };
  extractions: readonly DocExtraction[];
  pin: InvestigationEnginePin;
  catalog: PromptCatalog;
  correlationId: string;
  stageAttempt: number;
  now: () => Date;
  intentText?: string;
  clock: () => number;
  invocationStartedAt: number;
  extractProgress?: V5StageOutputs;
  gapFillLinks?: readonly GapFillLink[];
}): Promise<CanonicalizeRunResult> {
  const { deps, run, extractions, pin, catalog, correlationId, stageAttempt, now, clock, invocationStartedAt } = input;
  const gapFillLinks = input.gapFillLinks ?? [];
  let stats = EMPTY_STATS;
  const failed = (drops: ReadStudyDrops, error: HiveError): CanonicalizeRunResult => {
    emitStructuredEvent({
      eventName: "pipeline.canonicalize.read_study_failed",
      severity: "ERROR",
      timestamp: now().toISOString(),
      component: "pipeline",
      operation: "canonicalize",
      stage: "ANALYZE",
      correlationId,
      hiveId: run.hiveId,
      processingRunId: run.id,
      diagnosticReason: "read_study_failed",
      inputCount: stats.pageChars,
      componentCount: stats.documentsWithPages,
      outputCount: stats.pagesOmitted,
      rejectionSummary: rejectionSummary(drops, EMPTY_COUNTS),
    });
    return { ok: false, error, metric: null };
  };
  if (pin.hiveId !== run.hiveId) {
    return failed(EMPTY_DROPS, createHiveError({
      errorCode: "INVALID_REQUEST",
      category: "VALIDATION",
      stage: "ANALYZE",
      retryable: false,
      safeMessage: "This rebuild is not pinned to this hive. Your earlier study is unchanged.",
      correlationId,
      operationId: run.id,
      diagnosticReason: "investigation_hive_mismatch",
    }));
  }

  const pack = domainPackToLegacyPack(pin.packSource);
  const calculationFields = calculationFieldsFor(pin.packSource);
  const documents = buildCanonicalizeDocuments(extractions, gapFillLinks, pin.pages);
  stats = canonicalizePageStats({ documents: documents.documents, pagesOmitted: documents.pagesOmitted });
  const personRequest = input.intentText?.trim() ? input.intentText.trim() : null;
  const studyDate = now().toISOString().slice(0, 10);
  const casePayload = {
    personRequest,
    ...readStudyCaseBrief(pack, studyDate, calculationFields),
    pagesOmitted: documents.pagesOmitted,
    documents: documents.documents,
  };
  const hasCustomer = pack.personas.some((persona) => persona.audience === "customer");
  const hasProfessional = pack.personas.some((persona) => persona.audience === "professional");
  const startedAt = now().toISOString();
  const clearJobs = () =>
    persistReadStudyPlannerJobs(deps.client, run.id, null, { correlationId, hiveId: run.hiveId });
  let savedJobs: Partial<Record<ReadStudyJobKey, PlannerJobRef>> = {
    ...(input.extractProgress?.plannerJobs?.readStudy ?? {}),
  };
  const persistJobs = async (map: Partial<Record<ReadStudyJobKey, PlannerJobRef>>) => {
    savedJobs = { ...savedJobs, ...map };
    await persistReadStudyPlannerJobs(deps.client, run.id, savedJobs, { correlationId, hiveId: run.hiveId });
  };
  let announced = false;
  const announce = (customerBytes: number, professionalBytes: number) => {
    if (announced) return;
    announced = true;
    emitStructuredEvent({
      eventName: "pipeline.canonicalize.read_study_started",
      severity: "INFO",
      timestamp: now().toISOString(),
      component: "pipeline",
      operation: "canonicalize",
      stage: "ANALYZE",
      correlationId,
      hiveId: run.hiveId,
      processingRunId: run.id,
      diagnosticReason: "read_study_started",
      diagnosticField: `case:${payloadBytes(casePayload)},customer:${customerBytes},professional:${professionalBytes}`,
      inputCount: stats.pageChars,
      componentCount: stats.documentsWithPages,
      outputCount: stats.pagesOmitted,
      rejectionSummary: rejectionSummary(EMPTY_DROPS, EMPTY_COUNTS),
    });
  };

  const emitPartFailed = (key: ReadStudyJobKey, result: ReadStudyPartResult) => {
    if (result.ok) return;
    emitStructuredEvent({
      eventName: "pipeline.canonicalize.read_study_part_failed",
      severity: "WARN",
      timestamp: now().toISOString(),
      component: "pipeline",
      operation: "canonicalize",
      stage: "ANALYZE",
      correlationId,
      hiveId: run.hiveId,
      processingRunId: run.id,
      diagnosticReason: "read_study_part_failed",
      diagnosticField: key,
      errorDetail: (result.error.diagnosticReason ?? "part_failed").slice(0, 480),
      inputCount: stats.pageChars,
      componentCount: stats.documentsWithPages,
      outputCount: stats.pagesOmitted,
    });
  };

  try {
    const caseResults = await runReadStudyJobs({
      deps,
      parts: [{ key: "case", prompt: catalog.readStudyCase, payload: casePayload }],
      saved: savedJobs,
      resolveRemainingMs: () => extractPlannerTimeoutMs(clock, invocationStartedAt),
      persist: persistJobs,
      correlationId,
      runId: run.id,
      hiveId: run.hiveId,
      parse: (_key, content) => {
        const parsed = parseCanonicalStudy(content);
        return parsed.ok ? { ok: true } : { ok: false, reason: parsed.reason };
      },
    });
    const caseResult = caseResults.case;
    if (caseResult) emitPartFailed("case", caseResult);
    if (!caseResult?.ok) {
      announce(0, 0);
      await clearJobs();
      return failed(
        EMPTY_DROPS,
        caseResult && !caseResult.ok
          ? caseResult.error
          : createHiveError({
              errorCode: "MODEL_OUTPUT_INVALID",
              category: "MODEL",
              stage: "MERGE",
              retryable: false,
              safeMessage: "The model returned an answer we couldn't use.",
              correlationId,
              operationId: run.id,
              diagnosticReason: "canonicalize_unparseable_after_retry",
            }),
      );
    }

    const parsed = parseCanonicalStudy(caseResult.content);
    if (!parsed.ok) {
      announce(0, 0);
      await clearJobs();
      return failed(EMPTY_DROPS, createHiveError({
        errorCode: "MODEL_OUTPUT_INVALID",
        category: "MODEL",
        stage: "MERGE",
        retryable: false,
        safeMessage: "The model returned an answer we couldn't use.",
        correlationId,
        operationId: run.id,
        diagnosticReason: parsed.reason,
      }));
    }
    const knownFactIds = new Set(extractions.flatMap((extraction) => extraction.facts.map((fact) => fact.id)));
    const cleaned = cleanAcceptedCanonicalStudy({
      study: canonicalStudyWithoutAssessment(parsed.value),
      knownFactIds,
      gapFillLinks,
      correlationId,
      runId: run.id,
      factWitnesses: extractions.flatMap((extraction) =>
        extraction.facts.map((fact) => ({
          id: fact.id,
          subject: fact.subject,
          valueAsWritten: fact.valueAsWritten,
        })),
      ),
    });
    const customerPayload = hasCustomer
      ? {
          personRequest,
          ...readStudyReaderBrief(pack, "customer", studyDate, calculationFields),
          caseStudy: readStudyCaseContext(cleaned.study),
          pagesOmitted: documents.pagesOmitted,
          documents: documents.documents,
        }
      : null;
    const professionalPayload = hasProfessional
      ? {
          personRequest,
          ...readStudyReaderBrief(pack, "professional", studyDate, calculationFields),
          caseStudy: readStudyCaseContext(cleaned.study),
          pagesOmitted: documents.pagesOmitted,
          documents: documents.documents,
        }
      : null;
    announce(
      customerPayload ? payloadBytes(customerPayload) : 0,
      professionalPayload ? payloadBytes(professionalPayload) : 0,
    );
    const readerParts = [
      ...(customerPayload ? [{ key: "customer" as const, prompt: catalog.readStudyReader, payload: customerPayload }] : []),
      ...(professionalPayload
        ? [{ key: "professional" as const, prompt: catalog.readStudyReader, payload: professionalPayload }]
        : []),
    ];
    const readerResults = readerParts.length > 0
      ? await runReadStudyJobs({
          deps,
          parts: readerParts,
          saved: savedJobs,
          resolveRemainingMs: () => extractPlannerTimeoutMs(clock, invocationStartedAt),
          persist: persistJobs,
          correlationId,
          runId: run.id,
          hiveId: run.hiveId,
          parse: (key, content) => readerOutputsOk(content, key === "customer" ? CUSTOMER_OUTPUTS : PROFESSIONAL_OUTPUTS),
        })
      : {};
    for (const key of ["customer", "professional"] as const) {
      const result = readerResults[key];
      if (result) emitPartFailed(key, result);
    }
    const results = { case: caseResult, ...readerResults };
    const customerResult = hasCustomer ? results.customer : undefined;
    const professionalResult = hasProfessional ? results.professional : undefined;
    const missing: ("customer" | "professional")[] = [];
    if (hasCustomer && !customerResult?.ok) missing.push("customer");
    if (hasProfessional && !professionalResult?.ok) missing.push("professional");
    const merged = mergeReadStudyReaderOutputs(
      {
        customer: customerResult?.ok ? asRecord(customerResult.content) : null,
        professional: professionalResult?.ok ? asRecord(professionalResult.content) : null,
      },
      pack,
    );
    const factSourceDocumentIds = new Map(
      extractions.flatMap((extraction) => extraction.facts.map((fact) => [fact.id, extraction.documentId.toLowerCase()] as const)),
    );
    const calculated = applyReadStudyCalculations({
      source: pin.packSource,
      study: cleaned.study,
      extractions,
      proposals: [
        ...proposedTagsFrom(caseResult.content),
        ...proposedTagsFrom(customerResult?.ok ? customerResult.content : null),
        ...proposedTagsFrom(professionalResult?.ok ? professionalResult.content : null),
      ],
    });
    const applied = applyPackCanonicalizeOutput(
      calculated,
      pack,
      { id: pack.meta.pack, version: 1 },
      merged.raw,
      knownFactIds,
      factSourceDocumentIds,
    );
    const study = withReadStudyNotes({ ...applied.study, studyDate }, pin, missing);
    const drops = dropCounts(cleaned.drops, applied.drops);
    const allCalls = [
      ...callsOf(caseResult),
      ...callsOf(customerResult),
      ...callsOf(professionalResult),
    ];
    const promptTokens = allCalls.reduce((sum, call) => sum + (call.inputTokens ?? 0), 0);
    const completionTokens = allCalls.reduce((sum, call) => sum + (call.outputTokens ?? 0), 0);
    const latencies = allCalls.map((call) => call.latencyMs).filter((value): value is number => typeof value === "number");
    const last = caseResult.call;
    const metric: StageMetric = {
      stage: "CANONICALIZING",
      attempt: stageAttempt,
      outcome: "SUCCEEDED",
      promptId: catalog.readStudyCase.id,
      promptDigest: currentStudyEngineDigest(),
      modelAliasRequested: last.resolvedModel,
      resolvedModel: last.resolvedModel,
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
      latencyMs: latencies.length > 0 ? Math.max(...latencies) : null,
      finishReason: last.finishReason,
      startedAt,
      completedAt: now().toISOString(),
    };
    emitStructuredEvent({
      eventName: "pipeline.canonicalize.read_study_accepted",
      severity: "INFO",
      timestamp: now().toISOString(),
      component: "pipeline",
      operation: "canonicalize",
      stage: "ANALYZE",
      correlationId,
      hiveId: run.hiveId,
      processingRunId: run.id,
      diagnosticReason: "read_study_accepted",
      inputCount: stats.pageChars,
      componentCount: stats.documentsWithPages,
      outputCount: stats.pagesOmitted,
      rejectionSummary: rejectionSummary(drops, merged.counts),
    });
    await clearJobs();
    return { ok: true, study, metric };
  } catch (error) {
    if (error instanceof PlannerJobHandoffError) {
      announce(0, 0);
      emitStructuredEvent({
        eventName: "pipeline.canonicalize.read_study_handoff",
        severity: "INFO",
        timestamp: now().toISOString(),
        component: "pipeline",
        operation: "canonicalize",
        stage: "ANALYZE",
        correlationId,
        hiveId: run.hiveId,
        processingRunId: run.id,
        diagnosticReason: "read_study_handoff",
        inputCount: stats.pageChars,
        componentCount: stats.documentsWithPages,
        outputCount: stats.pagesOmitted,
        rejectionSummary: rejectionSummary(EMPTY_DROPS, EMPTY_COUNTS),
      });
      return {
        ok: false,
        error: createHiveError({
          errorCode: "MODEL_TIMEOUT",
          category: "DEPENDENCY",
          stage: "ANALYZE",
          retryable: true,
          safeMessage: "The analysis model is still running. It will continue on the next step.",
          correlationId,
          operationId: run.id,
          diagnosticReason: "planner_job_handoff",
        }),
        metric: null,
      };
    }
    emitStructuredEvent({
      eventName: "pipeline.canonicalize.read_study_failed",
      severity: "ERROR",
      timestamp: now().toISOString(),
      component: "pipeline",
      operation: "canonicalize",
      stage: "ANALYZE",
      correlationId,
      hiveId: run.hiveId,
      processingRunId: run.id,
      diagnosticReason: "read_study_failed",
      inputCount: stats.pageChars,
      componentCount: stats.documentsWithPages,
      outputCount: stats.pagesOmitted,
      rejectionSummary: rejectionSummary(EMPTY_DROPS, EMPTY_COUNTS),
    });
    throw error;
  }
}
