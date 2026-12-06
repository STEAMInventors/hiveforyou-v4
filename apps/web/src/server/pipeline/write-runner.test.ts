import {
  CANONICAL_STUDY_SCHEMA,
  MIN_PLANNER_CALL_MS,
  PACK_SCHEMA,
  PLANNER_CONTRACT_VERSION,
  PLANNER_JOB_CONTRACT_VERSION,
  PLANNER_MAX_OUTPUT_TOKENS,
  PLANNER_TIMEOUT_MULTIPLIER,
  PLANNER_TIMEOUT_PADDING_MS,
  V5_CLIENT_TASK_TIMEOUT_MS,
  type CanonicalStudy,
  type Pack,
  computePlannerCallTimeoutMs,
  defaultPipelineThroughput,
  estimateInputTokensFromUtf8Bytes,
  expectedDurationMs,
  expectedOutputTokens,
  invocationRemainingMs,
} from "@hiveforyou/contracts";
import { voiceSubjectName } from "@hiveforyou/contracts/writer-voice";
import { describe, expect, it, vi } from "vitest";

import * as logger from "@/server/observability/logger";

import { buildWritePayload, writeStudyView } from "./write-runner";

const CORRELATION_ID = "77777777-7777-4777-8777-777777777777";
const RUN_ID = "33333333-3333-4333-8333-333333333333";
const config = { baseUrl: "https://planner.example.test", serviceToken: "t", timeoutMs: 1000 };

const study: CanonicalStudy = {
  schema: CANONICAL_STUDY_SCHEMA,
  domainLabel: "Example",
  spineSource: "ANCHOR",
  documents: [{ sourceDocumentId: "doc-a", role: "ANCHOR", typeInPlainWords: "Notice", date: null, version: null, chainPosition: null }],
  spine: [
    {
      id: "S1",
      label: "Amount",
      kind: "figure",
      status: "SUPPORTED",
      supportingFactIds: ["F-aaaa0001-001"],
      contradictingFactIds: [],
      updatingFactIds: [],
      missing: [],
    },
  ],
  outsideSpine: [],
  conflicts: [],
  timeline: [],
  gaps: [],
};

const facts = [
  {
    id: "F-aaaa0001-001",
    subject: "Fee",
    attribute: "amount",
    valueAsWritten: "$10.00",
    sourceDocumentId: "doc-a",
    pageNumber: 1,
    quote: "Fee $10.00",
  },
];

const writeAnswer = {
  sections: [{ heading: "Overview", paragraphs: [{ sentences: [{ text: "The fee is stated.", factIds: ["F-aaaa0001-001"] }] }] }],
  blocks: ["documents", "spine_table"],
};

const success = (content: unknown) =>
  new Response(
    JSON.stringify({
      contract_version: PLANNER_CONTRACT_VERSION,
      task: "write",
      model_alias: "harvester",
      resolved_model: "model-w",
      content_json: content,
      usage: { prompt_tokens: 4000, completion_tokens: 800, total_tokens: 4800 },
      latency_ms: 12000,
      finish_reason: "stop",
    }),
    { status: 200 },
  );

const sentPayload = (fetchFn: ReturnType<typeof vi.fn>, call: number) => postBodies(fetchFn)[call]!;

function postBodies(fetchFn: ReturnType<typeof vi.fn>) {
  return fetchFn.mock.calls
    .filter((call) => typeof (call[1] as RequestInit | undefined)?.body === "string")
    .map(
      (call) =>
        JSON.parse((call[1] as RequestInit).body as string) as {
          user_payload: Record<string, unknown>;
          task: string;
          prompt_id: string;
          max_output_tokens: number;
          system_prompt: string;
        },
    );
}

function pollSucceeded(jobId: string, content: unknown) {
  return new Response(
    JSON.stringify({
      contract_version: PLANNER_JOB_CONTRACT_VERSION,
      job_id: jobId,
      status: "succeeded",
      latency_ms: 12000,
      result: {
        task: "write",
        model_alias: "harvester",
        resolved_model: "model-w",
        content_json: content,
        usage: { prompt_tokens: 4000, completion_tokens: 800, total_tokens: 4800 },
        latency_ms: 12000,
        finish_reason: "stop",
      },
    }),
    { status: 200 },
  );
}

function submitted(jobId: string) {
  return new Response(JSON.stringify({ contract_version: PLANNER_JOB_CONTRACT_VERSION, job_id: jobId }), { status: 202 });
}

/** One write is a job submit plus an immediate successful poll. Extra values are synchronous rewrite calls. */
function writeFetch(jobs: readonly unknown[], sync: readonly unknown[] = []) {
  const queued: { id: string; content: unknown }[] = [];
  let syncIndex = 0;
  return vi.fn(async (url: string | URL | Request) => {
    const target = String(url);
    if (target.endsWith("/v1/jobs")) {
      const id = `job-${queued.length + 1}`;
      queued.push({ id, content: jobs[queued.length] ?? jobs.at(-1) });
      return submitted(id);
    }
    if (target.includes("/v1/jobs/")) {
      const id = decodeURIComponent(target.split("/v1/jobs/")[1] ?? "");
      const job = queued.find((item) => item.id === id);
      return pollSucceeded(id, job?.content ?? jobs[0]);
    }
    return success(sync[syncIndex++] ?? sync.at(-1));
  });
}

function failedJob(errorCode: string, reason: string) {
  return vi.fn(async (url: string | URL | Request) => {
    const target = String(url);
    if (target.endsWith("/v1/jobs")) return submitted("job-fail");
    return new Response(
      JSON.stringify({
        contract_version: PLANNER_JOB_CONTRACT_VERSION,
        job_id: "job-fail",
        status: "failed",
        error: { error_code: errorCode, retryable: true, diagnostic_reason: reason },
      }),
      { status: 200 },
    );
  });
}

describe("buildWritePayload", () => {
  it("leaves block-only sections out of the writer payload for both audiences", () => {
    const pack = {
      schema: PACK_SCHEMA,
      briefOnly: false,
      personas: [],
      abbreviations: [],
      rules: [],
      checks: [],
      standingQuestions: [],
      chains: [],
      computedValues: [],
      referenceTables: [],
      documentsUsuallyNeeded: [],
      terms: [],
      generalNotes: [],
      meta: { id: "widget-review", version: 2, title: "Widget", description: "" },
      customerReport: {
        title: "Customer",
        voice: "",
        sections: [
          { order: 1, heading: "The short answer", blocks: [], narrative: "narrative: say what is in place", questionIds: [], builtFromRaw: "" },
          { order: 2, heading: "Words to know", blocks: [{ name: "terms", args: [] }], narrative: "block terms", questionIds: [], builtFromRaw: "" },
        ],
      },
      professionalReport: {
        title: "Professional",
        voice: "",
        sections: [
          { order: 1, heading: "The main points", blocks: [], narrative: "narrative: the finding", questionIds: [], builtFromRaw: "" },
          { order: 2, heading: "Abbreviations", blocks: [{ name: "abbreviations", args: [] }], narrative: "block abbreviations", questionIds: [], builtFromRaw: "" },
        ],
      },
    } as Pack;
    const customer = buildWritePayload(study, facts, "CUSTOMER", "A parent", "Understand the file", pack);
    const professional = buildWritePayload(study, facts, "PRO", "A colleague", "Review the file", pack);
    const headings = (payload: ReturnType<typeof buildWritePayload>) =>
      ((payload.report as { sections?: { heading: string }[] } | null)?.sections ?? []).map((section) => section.heading);
    expect(headings(customer)).toEqual(["The short answer"]);
    expect(headings(professional)).toEqual(["The main points"]);
  });

  it("sends canonical study and compact fact snippets without source document ids in facts", () => {
    const payload = buildWritePayload(study, facts, "CUSTOMER", "  A parent ", "  Understand fees ");
    expect(payload.reportRole).toBe("CUSTOMER");
    expect(payload.audience).toBe("A parent");
    expect(payload.intent).toBe("Understand fees");
    expect(payload.canonicalStudy).toBe(study);
    expect(payload.facts).toEqual([
      { id: "F-aaaa0001-001", subject: "Fee", attribute: "amount", valueAsWritten: "$10.00", quote: "Fee $10.00" },
    ]);
  });
});

describe("writeStudyView", () => {
  it("records tokens, latency, finish reason and resolved model on success", async () => {
    const fetchFn = writeFetch([writeAnswer]);
    const result = await writeStudyView({
      planner: { getConfig: () => config, fetchFn: fetchFn as unknown as typeof fetch },
      canonicalStudy: study,
      facts,
      reportRole: "CUSTOMER",
      audience: "Parent",
      intent: "Understand the fee",
      correlationId: CORRELATION_ID,
      runId: RUN_ID,
    });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(String(fetchFn.mock.calls[0]![0])).toMatch(/\/v1\/jobs$/);
    expect(sentPayload(fetchFn, 0)).toMatchObject({
      task: "write",
      prompt_id: "hive-write/1",
      max_output_tokens: PLANNER_MAX_OUTPUT_TOKENS.write,
    });
    expect(PLANNER_MAX_OUTPUT_TOKENS.write).toBe(16000);
    if (!result.ok) throw new Error("expected ok");
    expect(result.view.sections[0]!.heading).toBe("Overview");
    expect(result.view.intent).toBe("Understand the fee");
    expect(result.calls).toEqual([
      expect.objectContaining({
        attempt: 1,
        outcome: "ok",
        inputTokens: 4000,
        outputTokens: 800,
        latencyMs: 12000,
        finishReason: "stop",
        resolvedModel: "model-w",
      }),
    ]);
  });

  it("logs the reading grade of each written section without the words", async () => {
    const spy = vi.spyOn(logger, "emitStructuredEvent").mockImplementation(() => {});
    const fetchFn = writeFetch([writeAnswer]);
    const result = await writeStudyView({
      planner: { getConfig: () => config, fetchFn: fetchFn as unknown as typeof fetch },
      canonicalStudy: study,
      facts,
      reportRole: "CUSTOMER",
      audience: "Parent",
      intent: "Understand the fee",
      correlationId: CORRELATION_ID,
      runId: RUN_ID,
    });
    expect(result.ok).toBe(true);
    const record = spy.mock.calls.map((call) => call[0]).find((item) => item.eventName === "pipeline.write.reading_grade");
    expect(record).toMatchObject({ audience: "customer", correlationId: CORRELATION_ID });
    expect(String(record?.diagnosticField)).toMatch(
      /^before,1:-?\d+\.\d,avg:-?\d+\.\d,rewritten:\d+,kept:\d+,flagged:0,voiceRewritten:0,droppedFraming:0$/,
    );
    expect(JSON.stringify(record)).not.toContain("The fee is stated");
    spy.mockRestore();
  });

  it("retries unusable output once with the reason appended", async () => {
    const fetchFn = writeFetch(["not json", writeAnswer]);
    const result = await writeStudyView({
      planner: { getConfig: () => config, fetchFn: fetchFn as unknown as typeof fetch },
      canonicalStudy: study,
      facts,
      reportRole: "CUSTOMER",
      audience: "Parent",
      intent: "Understand the fee",
      correlationId: CORRELATION_ID,
      runId: RUN_ID,
    });
    expect(result.ok).toBe(true);
    expect(sentPayload(fetchFn, 0).user_payload.retryNote).toBeUndefined();
    expect(sentPayload(fetchFn, 1).user_payload.retryNote).toContain("could not be used");
    expect(result.ok && result.calls.map((c) => c.outcome)).toEqual(["unparseable", "ok"]);
  });

  it("starts a report-style write when deadline and computed timeout allow it", async () => {
    const invocationStartedAt = 0;
    const clock = () => 1_000;
    const fetchFn = writeFetch([writeAnswer]);
    const writePayload = buildWritePayload(study, facts, "CUSTOMER", "Parent", "Understand the fee");
    const writeThroughput = defaultPipelineThroughput("write");
    const expectedWriteOutput = expectedOutputTokens(
      estimateInputTokensFromUtf8Bytes(Buffer.byteLength(JSON.stringify(writePayload), "utf8")),
      writeThroughput.outputInputRatio,
    );
    const expectedTimeMs = expectedDurationMs(expectedWriteOutput, writeThroughput.outputTokensPerSecond);
    const rawFormulaMs = Math.ceil(expectedTimeMs * PLANNER_TIMEOUT_MULTIPLIER + PLANNER_TIMEOUT_PADDING_MS);
    const remainingMs = invocationRemainingMs(clock(), invocationStartedAt);
    const computedTimeoutMs = computePlannerCallTimeoutMs({
      expectedOutputTokens: expectedWriteOutput,
      outputTokensPerSecond: writeThroughput.outputTokensPerSecond,
      taskMaxMs: V5_CLIENT_TASK_TIMEOUT_MS,
      remainingInvocationMs: invocationRemainingMs(clock(), invocationStartedAt),
    });

    expect(rawFormulaMs).toBeLessThan(MIN_PLANNER_CALL_MS);
    expect(remainingMs).toBe(299_000);
    expect(computedTimeoutMs).toBe(MIN_PLANNER_CALL_MS);

    const result = await writeStudyView({
      planner: { getConfig: () => config, fetchFn: fetchFn as unknown as typeof fetch },
      canonicalStudy: study,
      facts,
      reportRole: "CUSTOMER",
      audience: "Parent",
      intent: "Understand the fee",
      correlationId: CORRELATION_ID,
      runId: RUN_ID,
      clock,
      deadlineMs: invocationStartedAt + 270_000,
      resolvePlannerTimeoutMs: () =>
        computePlannerCallTimeoutMs({
          expectedOutputTokens: expectedWriteOutput,
          outputTokensPerSecond: writeThroughput.outputTokensPerSecond,
          taskMaxMs: V5_CLIENT_TASK_TIMEOUT_MS,
          remainingInvocationMs: invocationRemainingMs(clock(), invocationStartedAt),
        }),
    });
    expect(result.ok).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("does not start a write call when resolvePlannerTimeoutMs is expired", async () => {
    const fetchFn = vi.fn();
    const result = await writeStudyView({
      planner: { getConfig: () => config, fetchFn: fetchFn as unknown as typeof fetch },
      canonicalStudy: study,
      facts,
      reportRole: "CUSTOMER",
      audience: "Parent",
      intent: "Understand the fee",
      correlationId: CORRELATION_ID,
      runId: RUN_ID,
      clock: () => 1_000,
      resolvePlannerTimeoutMs: () => "expired",
    });
    expect(result).toMatchObject({ ok: false, error: { errorCode: "MODEL_TIMEOUT" } });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("does not retry on timeout", async () => {
    const fetchFn = failedJob("MODEL_TIMEOUT", "litellm_timeout");
    const result = await writeStudyView({
      planner: { getConfig: () => config, fetchFn: fetchFn as unknown as typeof fetch },
      canonicalStudy: study,
      facts,
      reportRole: "CUSTOMER",
      audience: "Parent",
      intent: "Understand the fee",
      correlationId: CORRELATION_ID,
      runId: RUN_ID,
    });
    expect(result).toMatchObject({ ok: false, error: { errorCode: "MODEL_TIMEOUT" } });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("does not retry on truncation", async () => {
    const fetchFn = failedJob("MODEL_OUTPUT_INVALID", "model_output_truncated");
    const result = await writeStudyView({
      planner: { getConfig: () => config, fetchFn: fetchFn as unknown as typeof fetch },
      canonicalStudy: study,
      facts,
      reportRole: "CUSTOMER",
      audience: "Parent",
      intent: "Understand the fee",
      correlationId: CORRELATION_ID,
      runId: RUN_ID,
    });
    expect(result).toMatchObject({ ok: false, error: { diagnosticReason: "model_output_truncated" } });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("compiles the voice into both calls, drops bad framing, and rewrites a flagged sentence", async () => {
    const name = voiceSubjectName({ firstName: null, audience: "customer" });
    const reassurance = `Hello ${name}.`;
    const prompt = {
      task: "write" as const,
      id: "hive-write/3",
      digest: `sha256:${"a".repeat(64)}`,
      systemPrompt: "Rules.\n{{READER_VOICE}}\nReturn JSON.",
    };
    const pack: Pack = {
      schema: PACK_SCHEMA,
      meta: {
        pack: "example",
        version: 1,
        title: "Example",
        description: "Example",
        matches: { intent: [], documents: [] },
        jurisdiction: "",
        verified: "",
        status: "",
      },
      briefOnly: false,
      rules: [],
      personas: [
        {
          audience: "customer",
          who: "A reader",
          situation: "Reading papers",
          knows: "The papers",
          doesNotKnow: "What is missing",
          lookingFor: [],
          decisions: "What to do next",
          usefulWhen: "The papers are in",
          leaveOut: "Nothing extra",
          successTest: "The reader knows the next step",
          voice: {
            writerRole: "a guide writing to the reader",
            address: "the reader and the person the papers name",
            stance: "calm",
            order: ["what is known"],
            avoidWords: ["simply"],
            preferPhrases: ["the papers show"],
            reassurances: ["Hello {first name}."],
            examples: [{ before: "It is notable.", after: "The papers list it." }],
          },
        },
      ],
      askThePerson: [],
      checks: [],
      standingQuestions: [],
      chains: [],
      computedValues: [],
      referenceTables: [],
      documentsUsuallyNeeded: [],
      terms: [],
      abbreviations: [],
      generalNotes: [],
      customerReport: {
        title: "Example",
        voice: "",
        sections: [{ order: 1, heading: "Overview", blocks: [], narrative: null, questionIds: [], builtFromRaw: "" }],
      },
      professionalReport: null,
      sources: [],
    };
    const fetchFn = writeFetch(
      [
        {
          sections: [
            {
              heading: "Overview",
              paragraphs: [
                {
                  sentences: [
                    { text: reassurance, factIds: [], kind: "framing" },
                    { text: "Not approved.", factIds: [], kind: "framing" },
                    { text: "Please note the fee is stated.", factIds: ["F-aaaa0001-001"] },
                  ],
                },
              ],
            },
          ],
          blocks: ["documents"],
        },
      ],
      [
        {
          rewrite: {
            sentences: [{ sectionHeading: "Overview", index: 1, text: "The fee is stated.", factIds: ["F-aaaa0001-001"] }],
          },
        },
      ],
    );
    const result = await writeStudyView({
      planner: { getConfig: () => config, fetchFn: fetchFn as unknown as typeof fetch },
      canonicalStudy: study,
      facts,
      reportRole: "CUSTOMER",
      audience: "Parent",
      intent: "Understand the fee",
      correlationId: CORRELATION_ID,
      runId: RUN_ID,
      prompt,
      pack,
    });
    expect(fetchFn).toHaveBeenCalledTimes(3);
    const first = sentPayload(fetchFn, 0);
    const second = sentPayload(fetchFn, 1);
    expect(first.prompt_id).toBe("hive-write/3");
    expect(second.prompt_id).toBe("hive-write/3");
    expect(first.system_prompt).toBe(second.system_prompt);
    expect(first.system_prompt).toContain("## Voice");
    expect(first.system_prompt).toContain(reassurance);
    expect(first.system_prompt).not.toContain("{{READER_VOICE}}");
    if (!result.ok) throw new Error("expected ok");
    const texts = result.view.sections.flatMap((section) => section.paragraphs.flatMap((paragraph) => paragraph.sentences.map((sentence) => sentence.text)));
    expect(texts).toEqual([reassurance, "The fee is stated."]);
    expect(result.view.sections[0]?.paragraphs[0]?.sentences[0]?.kind).toBe("framing");
    expect(result.voice).toEqual({
      flagged: 1,
      rewritten: 1,
      droppedFraming: 1,
      generalKept: 0,
      generalDropped: 0,
      judgmentKept: 0,
      judgmentDropped: [],
      repeatedDropped: 0,
      emptySections: [],
      dashesReplaced: 0,
      unitDropped: 0,
      signals: [],
      issuesReordered: 0,
    });
    expect(result.prompt.id).toBe("hive-write/3");
    expect(result.prompt.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(result.prompt.digest).not.toBe(prompt.digest);
  });

  it("hands the write job back when time runs out after it is submitted", async () => {
    let checks = 0;
    const fetchFn = writeFetch([writeAnswer]);
    const result = await writeStudyView({
      planner: { getConfig: () => config, fetchFn: fetchFn as unknown as typeof fetch },
      canonicalStudy: study,
      facts,
      reportRole: "CUSTOMER",
      audience: "Parent",
      intent: "Understand the fee",
      correlationId: CORRELATION_ID,
      runId: RUN_ID,
      resolvePlannerTimeoutMs: () => {
        checks += 1;
        return checks === 1 ? 60_000 : "expired";
      },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.handoffJobId).toBe("job-1");
    expect(result.error.errorCode).toBe("MODEL_TIMEOUT");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("resumes a write job instead of submitting another call", async () => {
    const fetchFn = vi.fn(async () => pollSucceeded("job-kept", writeAnswer));
    const result = await writeStudyView({
      planner: { getConfig: () => config, fetchFn: fetchFn as unknown as typeof fetch },
      canonicalStudy: study,
      facts,
      reportRole: "CUSTOMER",
      audience: "Parent",
      intent: "Understand the fee",
      correlationId: CORRELATION_ID,
      runId: RUN_ID,
      resumeJobId: "job-kept",
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(String(fetchFn.mock.calls[0]![0])).toContain("/v1/jobs/job-kept");
    expect(result.ok).toBe(true);
  });

  it("keeps general advice in a section that allows it and drops it otherwise", async () => {
    const advice = "Ask for a copy of the draft before the meeting.";
    const pack = {
      schema: PACK_SCHEMA,
      meta: { pack: "example", version: 1, title: "Example", description: "Example", matches: { intent: [], documents: [] }, jurisdiction: "", verified: "", status: "" },
      briefOnly: false,
      rules: [],
      personas: [],
      askThePerson: [],
      checks: [],
      standingQuestions: [],
      chains: [],
      computedValues: [],
      referenceTables: [],
      documentsUsuallyNeeded: [],
      terms: [],
      abbreviations: [],
      generalNotes: [],
      customerReport: {
        title: "Example",
        voice: "",
        sections: [
          { order: 1, heading: "Overview", blocks: [], narrative: "narrative: the finding", questionIds: [], builtFromRaw: "", allowsGeneral: true },
          { order: 2, heading: "Later", blocks: [], narrative: "narrative: the rest", questionIds: [], builtFromRaw: "" },
        ],
      },
      professionalReport: null,
      sources: [],
    } as Pack;
    const answer = {
      sections: [
        {
          heading: "Overview",
          paragraphs: [{ sentences: [{ text: advice, factIds: [], kind: "general" }, { text: "The fee is stated.", factIds: ["F-aaaa0001-001"] }] }],
        },
        {
          heading: "Later",
          paragraphs: [{ sentences: [{ text: advice, factIds: [], kind: "general" }, { text: "The amount is written.", factIds: ["F-aaaa0001-001"] }] }],
        },
      ],
      blocks: [],
    };
    const fetchFn = writeFetch([answer]);
    const result = await writeStudyView({
      planner: { getConfig: () => config, fetchFn: fetchFn as unknown as typeof fetch },
      canonicalStudy: study,
      facts,
      reportRole: "CUSTOMER",
      audience: "Parent",
      intent: "Understand the fee",
      correlationId: CORRELATION_ID,
      runId: RUN_ID,
      pack,
    });
    if (!result.ok) throw new Error("expected ok");
    const texts = result.view.packSections?.map((section) => section.paragraphs.flatMap((paragraph) => paragraph.sentences.map((sentence) => sentence.text)));
    expect(texts?.[0]).toEqual([advice, "The fee is stated."]);
    expect(texts?.[1]).toEqual(["The amount is written."]);
    expect(result.view.packSections?.[0]?.paragraphs[0]?.sentences[0]?.kind).toBe("general");
    expect(result.voice.generalKept).toBe(1);
    expect(result.voice.generalDropped).toBe(1);
  });

  it("rewrites a customer em dash and drops the repeat that rewrite creates", async () => {
    const dash = "Please note the fee \u2014 the total is listed.";
    const pack = {
      schema: PACK_SCHEMA,
      meta: { pack: "example", version: 1, title: "Example", description: "Example", matches: { intent: [], documents: [] }, jurisdiction: "", verified: "", status: "" },
      briefOnly: false,
      rules: [],
      personas: [],
      askThePerson: [],
      checks: [],
      standingQuestions: [],
      chains: [],
      computedValues: [],
      referenceTables: [],
      documentsUsuallyNeeded: [],
      terms: [],
      abbreviations: [],
      generalNotes: [],
      customerReport: {
        title: "Example",
        voice: "",
        sections: [{ order: 1, heading: "Overview", blocks: [], narrative: "narrative: the fee", questionIds: [], builtFromRaw: "" }],
      },
      professionalReport: null,
      sources: [],
    } as Pack;
    const fetchFn = writeFetch(
      [
        {
          sections: [
            {
              heading: "Overview",
              paragraphs: [
                {
                  sentences: [
                    { text: "The fee is stated.", factIds: ["F-aaaa0001-001"] },
                    { text: dash, factIds: ["F-aaaa0001-001"] },
                  ],
                },
              ],
            },
          ],
          blocks: [],
        },
      ],
      [{ rewrite: { sentences: [{ sectionHeading: "Overview", index: 1, text: "The fee is stated.", factIds: ["F-aaaa0001-001"] }] } }],
    );
    const result = await writeStudyView({
      planner: { getConfig: () => config, fetchFn: fetchFn as unknown as typeof fetch },
      canonicalStudy: study,
      facts,
      reportRole: "CUSTOMER",
      audience: "Parent",
      intent: "Understand the fee",
      correlationId: CORRELATION_ID,
      runId: RUN_ID,
      pack,
    });
    if (!result.ok) throw new Error("expected ok");
    const rewrite = sentPayload(fetchFn, 1);
    expect(String(rewrite.user_payload.instruction)).toContain("Replace the dash");
    expect(result.voice.rewritten).toBe(1);
    expect(result.voice.repeatedDropped).toBeGreaterThanOrEqual(1);
    const texts = result.view.packSections?.[0]?.paragraphs.flatMap((paragraph) => paragraph.sentences.map((sentence) => sentence.text));
    expect(texts).toEqual(["The fee is stated."]);
    expect(texts?.join(" ")).not.toContain("\u2014");
  });

  it("replaces a dash the rewrite leaves behind for both audiences", async () => {
    const aside = "Several papers \u2014 like a notice \u2014 are missing";
    const single = "No program is named \u2014 ask for it";
    const sections = [
      {
        heading: "Overview",
        paragraphs: [
          {
            sentences: [
              { text: aside, factIds: ["F-aaaa0001-001"] },
              { text: single, factIds: ["F-aaaa0001-001"] },
            ],
          },
        ],
      },
    ];
    const report = {
      title: "Example",
      voice: "",
      sections: [{ order: 1, heading: "Overview", blocks: [], narrative: "narrative: the fee", questionIds: [], builtFromRaw: "" }],
    };
    const base = {
      schema: PACK_SCHEMA,
      meta: { pack: "example", version: 1, title: "Example", description: "Example", matches: { intent: [], documents: [] }, jurisdiction: "", verified: "", status: "" },
      briefOnly: false,
      rules: [],
      personas: [],
      askThePerson: [],
      checks: [],
      standingQuestions: [],
      chains: [],
      computedValues: [],
      referenceTables: [],
      documentsUsuallyNeeded: [],
      terms: [],
      abbreviations: [],
      generalNotes: [],
      sources: [],
    };
    const fetchFn = writeFetch(
      [{ sections, blocks: [] }],
      [{
        rewrite: {
          sentences: [
            { sectionHeading: "Overview", index: 0, text: aside, factIds: ["F-aaaa0001-001"] },
            { sectionHeading: "Overview", index: 1, text: single, factIds: ["F-aaaa0001-001"] },
          ],
        },
      }],
    );
    const result = await writeStudyView({
      planner: { getConfig: () => config, fetchFn: fetchFn as unknown as typeof fetch },
      canonicalStudy: study,
      facts,
      reportRole: "CUSTOMER",
      audience: "Parent",
      intent: "Understand the fee",
      correlationId: CORRELATION_ID,
      runId: RUN_ID,
      pack: { ...base, customerReport: report, professionalReport: null } as Pack,
    });
    if (!result.ok) throw new Error("expected ok");
    const texts = result.view.packSections?.[0]?.paragraphs.flatMap((paragraph) => paragraph.sentences.map((sentence) => sentence.text));
    expect(texts).toEqual([
      "Several papers, like a notice, are missing",
      "No program is named, ask for it",
    ]);
    expect(result.voice.dashesReplaced).toBe(3);
    expect(result.voice.rewritten).toBe(0);
    expect(fetchFn).toHaveBeenCalledTimes(3);

    const professionalFetch = writeFetch(
      [{ sections, blocks: [] }],
      [{
        rewrite: {
          sentences: [
            { sectionHeading: "Overview", index: 0, text: aside, factIds: ["F-aaaa0001-001"] },
            { sectionHeading: "Overview", index: 1, text: single, factIds: ["F-aaaa0001-001"] },
          ],
        },
      }],
    );
    const professional = await writeStudyView({
      planner: { getConfig: () => config, fetchFn: professionalFetch as unknown as typeof fetch },
      canonicalStudy: study,
      facts,
      reportRole: "PRO",
      audience: "Advocate",
      intent: "Understand the fee",
      correlationId: CORRELATION_ID,
      runId: RUN_ID,
      pack: { ...base, customerReport: null, professionalReport: report } as Pack,
    });
    if (!professional.ok) throw new Error("expected ok");
    const professionalRewrite = sentPayload(professionalFetch, 1);
    expect(String(professionalRewrite.user_payload.instruction)).toContain("Replace the dash");
    const professionalTexts = professional.view.packSections?.[0]?.paragraphs.flatMap((paragraph) => paragraph.sentences.map((sentence) => sentence.text));
    expect(professionalTexts).toEqual([
      "Several papers, like a notice, are missing",
      "No program is named, ask for it",
    ]);
    expect(professionalTexts?.join(" ")).not.toContain(" \u2014 ");
    expect(professional.voice.dashesReplaced).toBe(3);
    expect(professionalFetch).toHaveBeenCalledTimes(3);
  });

  it("keeps a supported judgment, drops one that is not supported, and still writes when the check fails", async () => {
    const pack = {
      schema: PACK_SCHEMA,
      meta: { pack: "example", version: 1, title: "Example", description: "Example", matches: { intent: [], documents: [] }, jurisdiction: "", verified: "", status: "" },
      briefOnly: false,
      rules: [],
      personas: [],
      askThePerson: [],
      checks: [{ id: "T1", group: "Fee", check: "Is the fee written?", evidence: "The notice", authority: "The notice", question: "Where is the fee written?", audiences: ["customer"] }],
      standingQuestions: [],
      chains: [],
      computedValues: [
        { id: "calculation:C8", label: "Gap at the start", op: "DIFFERENCE", inputs: "", per: "" },
        { id: "calculation:C9", label: "Gap at the goal", op: "DIFFERENCE", inputs: "", per: "" },
      ],
      referenceTables: [],
      documentsUsuallyNeeded: [],
      terms: [],
      abbreviations: [],
      generalNotes: [],
      basisLabels: [
        { id: "calculation:C8", kind: "calculation", label: "Gap at the start", description: "The gap at the start" },
        { id: "calculation:C9", kind: "calculation", label: "Gap at the goal", description: "The gap at the goal" },
      ],
      judgmentRules: [
        {
          id: "judgmentRule:gap-trend",
          label: "Does the goal close the gap?",
          basis: ["calculation:C9", "calculation:C8"],
          compute: "DIFFERENCE(calculation:C9, calculation:C8)",
          labels: [
            { name: "closes", max: -3, words: ["close", "closes"] },
            { name: "keeps", min: -3, max: 3, words: ["same", "keep", "keeps"] },
            { name: "widens", min: 3, words: ["widen", "widens"] },
          ],
        },
      ],
      customerReport: {
        title: "Example",
        voice: "",
        readingGrade: 8,
        sections: [
          {
            order: 1,
            heading: "The short version",
            blocks: [],
            narrative: "narrative: one judgment",
            questionIds: [],
            builtFromRaw: "",
            judgmentBasis: ["calculation:C8", "calculation:C9"],
          },
          {
            order: 2,
            heading: "Questions",
            blocks: [],
            narrative: "narrative: use the question menu",
            questionIds: [],
            builtFromRaw: "",
            paragraphStyle: "numbered",
          },
        ],
      },
      professionalReport: null,
      sources: [],
    } as Pack;
    const judgedStudy: CanonicalStudy = {
      ...study,
      studyDate: "2026-12-04",
      calculations: [
        {
          id: "calculation:C8",
          value: "8",
          unit: "points",
          inputs: [{ role: "left", value: "40", factId: "F-aaaa0001-001" }],
        },
        { id: "calculation:C9", value: "8", unit: "points", inputs: [] },
      ],
      questionOrder: ["T1"],
    };
    const answer = {
      sections: [
        {
          heading: "The short version",
          paragraphs: [
            {
              sentences: [
                { text: "The fee is stated.", factIds: ["F-aaaa0001-001"] },
                {
                  text: "The goal keeps the gap the same.",
                  factIds: ["F-aaaa0001-001"],
                  kind: "judgment",
                  basis: ["calculation:C8", "calculation:C9"],
                },
              ],
            },
          ],
        },
      ],
      blocks: [],
    };
    const seenPayloads: { task?: string; user_payload?: { instruction?: string; judgments?: { basis: unknown[] }[] } }[] = [];
    const fetchFor = (verdict: "SUPPORTED" | "NOT_SUPPORTED" | "fail") =>
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        const target = String(url);
        if (target.endsWith("/v1/jobs")) return submitted("job-judgment");
        if (target.includes("/v1/jobs/")) return pollSucceeded("job-judgment", answer);
        if (verdict === "fail") throw new Error("judgment check timed out");
        const parsed = JSON.parse(String(init?.body)) as { task?: string; user_payload?: { instruction?: string; judgments?: { basis: unknown[] }[] } };
        seenPayloads.push(parsed);
        const task = parsed.task;
        return new Response(
          JSON.stringify({
            contract_version: PLANNER_CONTRACT_VERSION,
            task,
            model_alias: "harvester",
            resolved_model: "model-w",
            content_json: { judgments: [{ index: 0, verdict, reason: "checked" }] },
            usage: { prompt_tokens: 20, completion_tokens: 20, total_tokens: 40 },
            latency_ms: 30,
            finish_reason: "stop",
          }),
          { status: 200 },
        );
      });

    const kept = await writeStudyView({
      planner: { getConfig: () => config, fetchFn: fetchFor("SUPPORTED") as unknown as typeof fetch },
      canonicalStudy: judgedStudy,
      facts,
      reportRole: "CUSTOMER",
      audience: "Parent",
      intent: "Understand the fee",
      correlationId: CORRELATION_ID,
      runId: RUN_ID,
      pack,
    });
    if (!kept.ok) throw new Error("expected ok");
    expect(kept.voice.judgmentKept).toBe(1);
    expect(kept.voice.judgmentDropped).toEqual([]);
    const texts = kept.view.packSections?.[0]?.paragraphs.flatMap((paragraph) => paragraph.sentences.map((sentence) => sentence.text));
    expect(texts).toContain("The goal keeps the gap the same.");
    const menu = buildWritePayload(judgedStudy, facts, "CUSTOMER", "Parent", "Understand the fee", pack);
    const questions = (menu.report as { sections: { heading: string; questionMenu?: { id: string; text: string }[] }[] }).sections.find(
      (section) => section.heading === "Questions",
    );
    expect(questions?.questionMenu).toEqual([{ id: "q-1", text: "Where is the fee written?" }]);
    const checkPayload = seenPayloads.find((row) => row.task === "judgment_check");
    expect(checkPayload?.user_payload?.instruction).toContain("Treat it as true");
    const judgmentRow = checkPayload?.user_payload?.judgments?.[0] as { studyDate?: string; basis?: unknown } | undefined;
    expect(judgmentRow?.studyDate).toBe("2026-12-04");
    expect(judgmentRow?.basis).toEqual([
      expect.objectContaining({
        id: "calculation:C8",
        kind: "calculation",
        label: "Gap at the start",
        value: "8 points",
        unit: "points",
        op: "DIFFERENCE",
        formula: "DIFFERENCE(calculation:C9, calculation:C8)",
        inputs: [{ role: "left", value: "40", quote: "Fee $10.00" }],
      }),
      expect.objectContaining({
        id: "calculation:C9",
        kind: "calculation",
        value: "8 points",
        unit: "points",
        inputs: [],
      }),
    ]);

    const dropped = await writeStudyView({
      planner: { getConfig: () => config, fetchFn: fetchFor("NOT_SUPPORTED") as unknown as typeof fetch },
      canonicalStudy: judgedStudy,
      facts,
      reportRole: "CUSTOMER",
      audience: "Parent",
      intent: "Understand the fee",
      correlationId: CORRELATION_ID,
      runId: RUN_ID,
      pack,
    });
    if (!dropped.ok) throw new Error("expected ok");
    expect(dropped.voice.judgmentKept).toBe(0);
    expect(dropped.voice.judgmentDropped).toEqual([
      {
        reason: "h",
        section: "The short version",
        text: "The goal keeps the gap the same.",
        factIds: ["F-aaaa0001-001"],
        basis: ["calculation:C8", "calculation:C9"],
        checkerVerdict: "NOT_SUPPORTED",
        checkerReason: "checked",
      },
    ]);

    const failed = await writeStudyView({
      planner: { getConfig: () => config, fetchFn: fetchFor("fail") as unknown as typeof fetch },
      canonicalStudy: judgedStudy,
      facts,
      reportRole: "CUSTOMER",
      audience: "Parent",
      intent: "Understand the fee",
      correlationId: CORRELATION_ID,
      runId: RUN_ID,
      pack,
    });
    expect(failed.ok).toBe(true);
    if (!failed.ok) return;
    expect(failed.voice.judgmentKept).toBe(0);
    expect(failed.voice.judgmentDropped).toEqual([
      {
        reason: "h",
        section: "The short version",
        text: "The goal keeps the gap the same.",
        factIds: ["F-aaaa0001-001"],
        basis: ["calculation:C8", "calculation:C9"],
        checkerVerdict: null,
        checkerReason: null,
      },
    ]);
    expect(
      failed.calls.some(
        (call) =>
          call.diagnosticReason === "judgment_check" &&
          call.outcome === "failed" &&
          call.errorCode === "MODEL_UNAVAILABLE" &&
          call.errorMessage === "planner_network_error",
      ),
    ).toBe(true);
    expect(failed.view.packSections?.[0]?.paragraphs.flatMap((paragraph) => paragraph.sentences.map((sentence) => sentence.text))).toEqual([
      "The fee is stated.",
    ]);
  });
});
