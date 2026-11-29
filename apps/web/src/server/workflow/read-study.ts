import {
  domainPackToLegacyPack,
  type CanonicalStudy,
  type CanonicalStudyDrops,
  type DocExtraction,
  type GapFillLink,
  type HiveError,
  type PackCanonicalizeDrops,
  type ProcessingRun,
  createHiveError,
} from "@hiveforyou/contracts";
import type { InvestigationEnginePin } from "@hiveforyou/contracts/investigation";
import { emitStructuredEvent } from "@/server/observability/logger";
import type { PromptCatalog } from "@/server/study-preparation/prompt-catalog";
import type { AnalysisWorkflowDeps } from "./analysis-workflow";
import type { CanonicalizePageStats } from "@/server/pipeline/canonicalize-runner";
import {
  runOneCallCanonicalize,
  type CanonicalizeRunResult,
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

const EMPTY_STATS: CanonicalizePageStats = { pageChars: 0, documentsWithPages: 0, pagesOmitted: 0 };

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

function rejectionSummary(drops: ReadStudyDrops): string {
  return [
    `unknown_fact_ids:${drops.unknownFactIds}`,
    `spine_marked_unsupported:${drops.spineMarkedUnsupported}`,
    `conflicts_dropped:${drops.conflictsDropped}`,
    `unknown_check_ids:${drops.unknownCheckIds}`,
    `checks_not_assessed:${drops.checksNotAssessed}`,
    `persona_questions_not_assessed:${drops.personaQuestionsNotAssessed}`,
  ].join(",");
}

function emitReadStudy(input: {
  eventName:
    | "pipeline.canonicalize.read_study_started"
    | "pipeline.canonicalize.read_study_accepted"
    | "pipeline.canonicalize.read_study_failed"
    | "pipeline.canonicalize.read_study_handoff";
  diagnosticReason: "read_study_started" | "read_study_accepted" | "read_study_failed" | "read_study_handoff";
  correlationId: string;
  hiveId: string;
  processingRunId: string;
  now: string;
  stats: CanonicalizePageStats;
  drops: ReadStudyDrops;
}): void {
  emitStructuredEvent({
    eventName: input.eventName,
    severity: input.diagnosticReason === "read_study_failed" ? "ERROR" : "INFO",
    timestamp: input.now,
    component: "pipeline",
    operation: "canonicalize",
    stage: "ANALYZE",
    correlationId: input.correlationId,
    hiveId: input.hiveId,
    processingRunId: input.processingRunId,
    diagnosticReason: input.diagnosticReason,
    inputCount: input.stats.pageChars,
    componentCount: input.stats.documentsWithPages,
    outputCount: input.stats.pagesOmitted,
    rejectionSummary: rejectionSummary(input.drops),
  });
}

function withReadStudyNotes(study: CanonicalStudy, pin: InvestigationEnginePin): CanonicalStudy {
  const identity = pin.packSource.identity;
  const digest = typeof pin.compiledDigest === "string" && pin.compiledDigest.trim() !== "" ? pin.compiledDigest.trim() : null;
  return {
    ...study,
    questionOrder: [
      ...(study.questionOrder ?? []),
      `pack-id:${identity.packId}`,
      `pack-version:${identity.version}`,
      ...(digest ? [`pack-digest:${digest}`] : []),
      "study-engine:read-study/1",
    ],
  };
}

/**
 * Read-Study: one canonicalize call that sees page text and the published domain pack.
 * Rebuild of a pack-matched hive always uses this path.
 */
export async function runReadStudy(input: {
  deps: AnalysisWorkflowDeps;
  run: ProcessingRun;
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
  const failed = (stats: CanonicalizePageStats, drops: ReadStudyDrops, error: HiveError): CanonicalizeRunResult => {
    emitReadStudy({
      eventName: "pipeline.canonicalize.read_study_failed",
      diagnosticReason: "read_study_failed",
      correlationId,
      hiveId: run.hiveId,
      processingRunId: run.id,
      now: now().toISOString(),
      stats,
      drops,
    });
    return { ok: false, error, metric: null };
  };
  if (pin.hiveId !== run.hiveId) {
    return failed(EMPTY_STATS, EMPTY_DROPS, createHiveError({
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
  let stats = EMPTY_STATS;
  try {
    const result = await runOneCallCanonicalize({
      deps,
      run,
      extractions,
      pack,
      packRef: { id: pack.meta.pack, version: 1 },
      prompt: catalog.canonicalizeV3,
      pages: pin.pages,
      gapFillLinks: input.gapFillLinks ?? [],
      correlationId,
      stageAttempt,
      now,
      clock,
      invocationStartedAt,
      pendingJob: input.extractProgress?.plannerJobs?.canonicalize ?? null,
      onPayload: (pageStats) => {
        stats = pageStats;
        emitReadStudy({
          eventName: "pipeline.canonicalize.read_study_started",
          diagnosticReason: "read_study_started",
          correlationId,
          hiveId: run.hiveId,
          processingRunId: run.id,
          now: now().toISOString(),
          stats: pageStats,
          drops: EMPTY_DROPS,
        });
      },
    });
    if (!result.ok) {
      if (result.error.diagnosticReason === "planner_job_handoff") {
        emitReadStudy({
          eventName: "pipeline.canonicalize.read_study_handoff",
          diagnosticReason: "read_study_handoff",
          correlationId,
          hiveId: run.hiveId,
          processingRunId: run.id,
          now: now().toISOString(),
          stats: result.pageStats,
          drops: EMPTY_DROPS,
        });
        return { ok: false, error: result.error, metric: null };
      }
      return failed(result.pageStats, EMPTY_DROPS, result.error);
    }
    const drops = dropCounts(result.studyDrops, result.packDrops);
    emitReadStudy({
      eventName: "pipeline.canonicalize.read_study_accepted",
      diagnosticReason: "read_study_accepted",
      correlationId,
      hiveId: run.hiveId,
      processingRunId: run.id,
      now: now().toISOString(),
      stats: result.pageStats,
      drops,
    });
    return { ok: true, study: withReadStudyNotes(result.study, pin), metric: result.metric };
  } catch (error) {
    emitReadStudy({
      eventName: "pipeline.canonicalize.read_study_failed",
      diagnosticReason: "read_study_failed",
      correlationId,
      hiveId: run.hiveId,
      processingRunId: run.id,
      now: now().toISOString(),
      stats,
      drops: EMPTY_DROPS,
    });
    throw error;
  }
}
