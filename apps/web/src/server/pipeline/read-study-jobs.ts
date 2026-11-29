import { createHiveError, type HiveError } from "@hiveforyou/contracts";

import { plannerCompletionRetryNote } from "@/server/pipeline/planner-completion-retry";
import type { PlannerPrompt } from "@/server/study-preparation/prompt-catalog";
import {
  buildJobRequest,
  PlannerJobHandoffError,
  plannerJobPollIntervalMs,
  pollJobOnce,
  submitJob,
} from "@/server/study-preparation/planner-async-jobs";
import type { AnalysisWorkflowDeps } from "@/server/workflow/analysis-workflow";
import { logPipelineCall, type PlannerJobRef, type ReadStudyJobKey } from "@/server/workflow/v5-pipeline-stages";

export type ReadStudyCall = {
  readonly attempt: 1 | 2;
  readonly outcome: "ok" | "unparseable" | "failed";
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly latencyMs: number | null;
  readonly roundTripMs: number;
  readonly finishReason: string | null;
  readonly resolvedModel: string | null;
  readonly errorCode: string | null;
  readonly diagnosticReason: string | null;
};

export type ReadStudyPartResult =
  | { ok: true; content: unknown; call: ReadStudyCall; calls: ReadStudyCall[] }
  | { ok: false; error: HiveError; calls: ReadStudyCall[] };

export type ReadStudyPartRequest = {
  readonly key: ReadStudyJobKey;
  readonly prompt: PlannerPrompt;
  readonly payload: Record<string, unknown>;
};

const PART_ORDER: readonly ReadStudyJobKey[] = ["case", "customer", "professional"];

type PartState = {
  key: ReadStudyJobKey;
  prompt: PlannerPrompt;
  basePayload: Record<string, unknown>;
  payload: Record<string, unknown>;
  ref: PlannerJobRef | null;
  done: boolean;
  calls: ReadStudyCall[];
  content?: unknown;
  error?: HiveError;
  successCall?: ReadStudyCall;
};

function asHiveError(error: unknown): HiveError | null {
  return error && typeof error === "object" && "errorCode" in error && "stage" in error ? (error as HiveError) : null;
}

function attemptOf(ref: PlannerJobRef | null): 1 | 2 {
  return ref?.attempt === 2 ? 2 : 1;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function unusableError(input: { correlationId: string; runId: string; key: ReadStudyJobKey }): HiveError {
  return createHiveError({
    errorCode: "MODEL_OUTPUT_INVALID",
    category: "MODEL",
    stage: "MERGE",
    retryable: false,
    safeMessage: "The model returned an answer we couldn't use.",
    correlationId: input.correlationId,
    operationId: input.runId,
    diagnosticReason: input.key === "case" ? "canonicalize_unparseable_after_retry" : `${input.key}_unparseable_after_retry`,
  });
}

function jobMap(states: readonly PartState[]): Partial<Record<ReadStudyJobKey, PlannerJobRef>> {
  const map: Partial<Record<ReadStudyJobKey, PlannerJobRef>> = {};
  for (const state of states) {
    if (state.ref) map[state.key] = state.ref;
  }
  return map;
}

function firstUnfinishedJobId(states: readonly PartState[]): string {
  for (const key of PART_ORDER) {
    const state = states.find((item) => item.key === key && !item.done && item.ref);
    if (state?.ref) return state.ref.jobId;
  }
  return states.find((item) => item.ref)?.ref?.jobId ?? "read-study";
}

/**
 * Submits the Read-Study parts that have no saved job, polls them together, and retries one part
 * when its answer cannot be used. Always uses planner jobs.
 */
export async function runReadStudyJobs(input: {
  deps: AnalysisWorkflowDeps;
  parts: readonly ReadStudyPartRequest[];
  saved: Partial<Record<ReadStudyJobKey, PlannerJobRef>> | null | undefined;
  resolveRemainingMs: () => number | "expired";
  persist: (map: Partial<Record<ReadStudyJobKey, PlannerJobRef>>) => Promise<void>;
  correlationId: string;
  runId: string;
  hiveId: string;
  parse: (key: ReadStudyJobKey, content: unknown) => { ok: true } | { ok: false; reason: string };
}): Promise<Partial<Record<ReadStudyJobKey, ReadStudyPartResult>>> {
  const saved = input.saved ?? {};
  const states: PartState[] = input.parts.map((part) => {
    const ref = saved[part.key]?.jobId ? saved[part.key]! : null;
    return {
      key: part.key,
      prompt: part.prompt,
      basePayload: part.payload,
      payload: part.payload,
      ref,
      done: false,
      calls: [],
    };
  });

  const pendingSubmit = states.filter((state) => !state.ref);
  await Promise.all(
    pendingSubmit.map(async (state) => {
      try {
        const jobId = await submitJob(
          input.deps.planner,
          buildJobRequest(state.prompt, state.payload),
          input.correlationId,
          input.runId,
        );
        state.ref = { jobId, attempt: 1, lostJobRetried: false };
      } catch (error) {
        const hiveError = asHiveError(error);
        if (!hiveError) throw error;
        state.done = true;
        state.error = hiveError;
        state.calls.push({
          attempt: 1,
          outcome: "failed",
          inputTokens: null,
          outputTokens: null,
          latencyMs: null,
          roundTripMs: 0,
          finishReason: null,
          resolvedModel: null,
          errorCode: hiveError.errorCode,
          diagnosticReason: hiveError.diagnosticReason ?? null,
        });
      }
    }),
  );
  await input.persist(jobMap(states));

  const logCall = async (call: ReadStudyCall) => {
    await logPipelineCall({
      client: input.deps.client,
      task: "canonicalize",
      correlationId: input.correlationId,
      hiveId: input.hiveId,
      processingRunId: input.runId,
      inputTokens: call.inputTokens,
      outputTokens: call.outputTokens,
      latencyMs: call.latencyMs,
      roundTripMs: call.roundTripMs,
      finishReason: call.finishReason,
      outcome: call.outcome,
      resolvedModel: call.resolvedModel,
      concurrencyAtStart: 1,
      errorCode: call.errorCode,
      diagnosticReason: call.diagnosticReason,
      attempt: call.attempt,
    });
  };

  const resubmit = async (state: PartState, next: PlannerJobRef) => {
    const jobId = await submitJob(
      input.deps.planner,
      buildJobRequest(state.prompt, state.payload),
      input.correlationId,
      input.runId,
    );
    state.ref = { ...next, jobId };
    await input.persist(jobMap(states));
  };

  for (;;) {
    const pending = states.filter((state) => !state.done);
    if (pending.length === 0) break;
    const remaining = input.resolveRemainingMs();
    if (remaining === "expired" || (typeof remaining === "number" && remaining <= 0)) {
      await input.persist(jobMap(states));
      throw new PlannerJobHandoffError(firstUnfinishedJobId(states), "canonicalize");
    }

    for (const state of pending) {
      if (!state.ref) {
        state.done = true;
        state.error ??= unusableError({ ...input, key: state.key });
        continue;
      }
      const started = Date.now();
      const polled = await pollJobOnce(input.deps.planner, state.ref.jobId, "canonicalize", input.correlationId, input.runId);
      if ("lost" in polled && polled.lost) {
        if (state.ref.lostJobRetried) {
          state.done = true;
          state.error = createHiveError({
            errorCode: "MODEL_UNAVAILABLE",
            category: "DEPENDENCY",
            stage: "ANALYZE",
            retryable: true,
            safeMessage: "The analysis service lost a running job. You can try again.",
            correlationId: input.correlationId,
            operationId: input.runId,
            diagnosticReason: "planner_job_lost",
          });
          continue;
        }
        await resubmit(state, { jobId: state.ref.jobId, attempt: attemptOf(state.ref), lostJobRetried: true });
        continue;
      }
      if ("done" in polled && polled.done && "failed" in polled && polled.failed) {
        const failure = polled.failed;
        const call: ReadStudyCall = {
          attempt: attemptOf(state.ref),
          outcome: "failed",
          inputTokens: null,
          outputTokens: null,
          latencyMs: null,
          roundTripMs: Date.now() - started,
          finishReason: null,
          resolvedModel: null,
          errorCode: failure.errorCode,
          diagnosticReason: failure.diagnosticReason ?? null,
        };
        state.calls.push(call);
        await logCall(call);
        if (failure.retryable && attemptOf(state.ref) === 1) {
          await resubmit(state, { jobId: state.ref.jobId, attempt: 2, lostJobRetried: state.ref.lostJobRetried });
          continue;
        }
        state.done = true;
        state.error = failure;
        continue;
      }
      if ("done" in polled && polled.done && "completion" in polled && polled.completion.ok && polled.completion.value.completion) {
        const completion = polled.completion.value.completion;
        const parsed = input.parse(state.key, completion.contentJson);
        const call: ReadStudyCall = {
          attempt: attemptOf(state.ref),
          outcome: parsed.ok ? "ok" : "unparseable",
          inputTokens: completion.usage.promptTokens,
          outputTokens: completion.usage.completionTokens,
          latencyMs: completion.latencyMs,
          roundTripMs: Date.now() - started,
          finishReason: completion.finishReason,
          resolvedModel: completion.resolvedModel,
          errorCode: null,
          diagnosticReason: parsed.ok ? null : parsed.reason,
        };
        state.calls.push(call);
        await logCall(call);
        if (parsed.ok) {
          state.done = true;
          state.content = completion.contentJson;
          state.successCall = call;
          continue;
        }
        if (attemptOf(state.ref) === 1) {
          state.payload = { ...state.basePayload, retryNote: plannerCompletionRetryNote(parsed.reason) };
          await resubmit(state, { jobId: state.ref.jobId, attempt: 2, lostJobRetried: state.ref.lostJobRetried });
          continue;
        }
        state.done = true;
        state.error = unusableError({ ...input, key: state.key });
      }
    }

    if (states.some((state) => !state.done)) await sleep(plannerJobPollIntervalMs());
  }

  const results: Partial<Record<ReadStudyJobKey, ReadStudyPartResult>> = {};
  for (const state of states) {
    if (state.successCall && state.content !== undefined) {
      results[state.key] = { ok: true, content: state.content, call: state.successCall, calls: state.calls };
    } else {
      results[state.key] = {
        ok: false,
        error: state.error ?? unusableError({ ...input, key: state.key }),
        calls: state.calls,
      };
    }
  }
  return results;
}
