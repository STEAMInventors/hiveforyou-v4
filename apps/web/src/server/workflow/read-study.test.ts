import { applyReadStudyCalculations, calculationFieldsFor } from "@hiveforyou/contracts/calculations";
import {
  CANONICAL_STUDY_SCHEMA,
  type CanonicalStudy,
  type DocExtraction,
  dropInvalidJudgments,
  type ExtractionFact,
  domainPackToLegacyPack,
  estimateInputTokensFromUtf8Bytes,
  judgmentBasisEvidence,
  judgmentRuleOutcome,
  packWriteInput,
  PLANNER_CONTRACT_VERSION,
  PLANNER_JOB_CONTRACT_VERSION,
  type Pack,
} from "@hiveforyou/contracts";
import { MAYA_DOCS, MAYA_FILE_NAMES, MAYA_PAGES } from "@hiveforyou/contracts/testing";
import { describe, expect, it, vi } from "vitest";

import { loadPromptCatalog } from "@/server/study-preparation/prompt-catalog";
import { STUDY_ENGINE_MARKER, currentStudyEngineDigest } from "@/server/study-preparation/study-rebuild-reasons";
import { HIVE_ID, runJson, snapshotDocument, sourceSnapshot } from "@/server/study-preparation/study-preparation.fixtures";
import * as logger from "@/server/observability/logger";

import type { AnalysisWorkflowDeps } from "./analysis-workflow";
import { loadApprovedEdition, loadNewestApprovedEdition } from "./domain-pack-selection";
import { resolveStudyWritePack } from "@/server/pipeline/pack-loader";
import { runInvestigationWindows } from "./investigation-window-runner";
import { readStudyCaseContext } from "./read-study";
import { acceptanceProvenance, buildV5AcceptRevision, resolveInvestigationEnginePin, runCanonicalizeForRun, type PlannerJobRef } from "./v5-pipeline-stages";

vi.mock("./investigation-window-runner", () => ({
  runInvestigationWindows: vi.fn(),
}));

const PUBLISHED = { packId: "iep-us-federal", version: "0.5.1" } as const;
const PAGE_SENTENCE = "Maya will read 90 words correct per minute by March 2026.";

function edition() {
  const loaded = loadApprovedEdition(PUBLISHED.packId, PUBLISHED.version);
  if (!loaded) throw new Error("published edition missing");
  return loaded;
}

function fact(id: string, written: string, quote: string): ExtractionFact {
  return {
    id,
    modelId: id,
    category: "record",
    subject: "record",
    attribute: "value",
    value: written,
    valueAsWritten: written,
    unit: null,
    per: null,
    timeframe: { from: null, to: null, asWritten: null },
    modality: "stated",
    attributedTo: null,
    aboutPersonRef: null,
    tableContext: null,
    evidence: [{ page: 1, printedPageLabel: null, quote }],
    confidence: "high",
  };
}

function pageCount(documentId: string): number {
  return Object.keys(MAYA_PAGES).filter((key) => key.startsWith(`${documentId}:`)).length;
}

function extraction(documentId: string): DocExtraction {
  const pages = pageCount(documentId);
  return {
    schema: "hive.doc-extraction/1",
    documentId,
    fileName: MAYA_FILE_NAMES[documentId] ?? "record.pdf",
    pageRange: null,
    document: {
      titleAsPrinted: MAYA_FILE_NAMES[documentId] ?? "record.pdf",
      documentType: "record",
      domain: { label: "review", confidence: null },
      issuer: null,
      aboutPeople: [],
      keyDates: [],
      summary: "",
    },
    facts: documentId === MAYA_DOCS.iep2025 ? [fact("F-baseline", "62", "Baseline: 62 words correct per minute.")] : [],
    emptyFields: [],
    referencedDocuments: [],
    glossary: [],
    instructionsIgnored: [],
    coverage: {
      pageCount: pages,
      pagesRead: Array.from({ length: pages }, (_, index) => index + 1),
      pagesBlankOrUnreadable: [],
      truncated: false,
      lastPageCompleted: pages,
    },
  };
}

function pinPages() {
  return Object.values(MAYA_DOCS).map((documentId) => ({
    documentId,
    pages: Object.entries(MAYA_PAGES)
      .filter(([key]) => key.startsWith(`${documentId}:`))
      .map(([key, text]) => ({ pageNumber: Number(key.slice(key.lastIndexOf(":") + 1)), text }))
      .sort((left, right) => left.pageNumber - right.pageNumber),
  }));
}

function recordedStudy() {
  return {
    spineSource: "ANCHOR",
    documents: [{ sourceDocumentId: MAYA_DOCS.iep2025, role: "ANCHOR", typeInPlainWords: "record" }],
    spine: [
      { id: "S1", label: "The baseline is 62.", kind: "figure", status: "SUPPORTED", supportingFactIds: ["F-baseline"] },
      { id: "S2", label: "A point with no fact.", kind: "claim", status: "SUPPORTED", supportingFactIds: ["F-unknown"] },
    ],
    conflicts: [],
    gaps: [],
  };
}

function coverage(pack: Pack, audience: "customer" | "professional") {
  const persona = pack.personas.find((item) => item.audience === audience);
  return (persona?.lookingFor ?? []).map((question) => ({
    audience,
    questionId: question.id,
    status: "ANSWERABLE",
    factIds: ["F-baseline"],
    checkIds: [] as string[],
    missing: "",
  }));
}

function checklist(pack: Pack, audience: "customer" | "professional" | "all") {
  const checks = audience === "all" ? pack.checks : pack.checks.filter((check) => check.audiences?.includes(audience));
  return checks.map((check) => ({ checkId: check.id, verdict: "NOT_SHOWN", factIds: [] as string[], note: "Not shown." }));
}

function customerAnswer(pack: Pack) {
  return {
    personaCoverage: coverage(pack, "customer"),
    checklist: checklist(pack, "customer"),
    standingQuestions: pack.standingQuestions
      .filter((question) => question.audience === "customer" || question.audience === "all")
      .map((question) => ({ id: question.id, applies: false, factIds: [] as string[] })),
    questionOrder: [] as string[],
  };
}

function professionalAnswer(pack: Pack) {
  return {
    personaCoverage: coverage(pack, "professional"),
    checklist: checklist(pack, "all"),
    chains: [] as unknown[],
    standingQuestions: pack.standingQuestions
      .filter((question) => question.audience === "professional")
      .map((question) => ({ id: question.id, applies: false, factIds: [] as string[] })),
    uploadSatisfaction: [] as unknown[],
  };
}

function jobAccepted(jobId: string) {
  return new Response(JSON.stringify({ contract_version: PLANNER_JOB_CONTRACT_VERSION, job_id: jobId }), { status: 202 });
}

function jobSucceeded(jobId: string, content: unknown) {
  return new Response(JSON.stringify({
    contract_version: PLANNER_JOB_CONTRACT_VERSION,
    job_id: jobId,
    status: "succeeded",
    result: {
      contract_version: PLANNER_CONTRACT_VERSION,
      task: "canonicalize",
      model_alias: "sorter",
      resolved_model: "gpt-4o-mini",
      content_json: content,
      usage: { prompt_tokens: 20, completion_tokens: 8, total_tokens: 28 },
      latency_ms: 5,
      finish_reason: "stop",
    },
  }), { status: 200 });
}

function emptyStudy(): CanonicalStudy {
  return {
    schema: CANONICAL_STUDY_SCHEMA,
    documents: [],
    spineSource: null,
    spine: [],
    outsideSpine: [],
    conflicts: [],
    timeline: [],
    gaps: [],
    domainLabel: "",
  };
}

function depsFor(
  fetchFn: typeof fetch,
  options?: {
    patches?: unknown[];
    documents?: { sourceDocumentId: string; pageSetDigest: string }[];
    extractions?: DocExtraction[];
  },
): AnalysisWorkflowDeps {
  const rpc = vi.fn(async (fn: string, args?: { p_patch?: unknown }) => {
    if (fn === "patch_processing_run_workflow_state") options?.patches?.push(args?.p_patch);
    if (fn === "get_doc_extractions_for_run") {
      return {
        data: {
          extractions: (options?.extractions ?? []).map((row) => ({
            sourceDocumentId: row.documentId,
            contentDigest:
              options?.documents?.find((document) => document.sourceDocumentId === row.documentId)?.pageSetDigest ?? "",
            extraction: row,
          })),
        },
        error: null,
      };
    }
    return { data: { applied: true }, error: null };
  });
  return {
    client: { rpc },
    planner: {
      getConfig: () => ({ baseUrl: "https://planner.test", serviceToken: "token", timeoutMs: 1000 }),
      fetchFn,
    },
    dispatch: vi.fn(async () => undefined),
  } as unknown as AnalysisWorkflowDeps;
}

function assertEveryPage(payload: { documents?: { sourceDocumentId: string; pages?: { text: string }[] }[] }) {
  const sent = new Map(
    (payload.documents ?? []).map((document) => [document.sourceDocumentId, (document.pages ?? []).map((page) => page.text)]),
  );
  for (const [key, text] of Object.entries(MAYA_PAGES)) {
    const documentId = key.slice(0, key.lastIndexOf(":"));
    expect(sent.get(documentId)).toContain(text);
  }
}

describe("Read-Study", () => {
  it("sends every page to three jobs and accepts both readers", async () => {
    const loaded = edition();
    const pack = domainPackToLegacyPack(loaded.source);
    const rows = Object.values(MAYA_DOCS).map((documentId) => extraction(documentId));
    const documents = rows.map((row) =>
      snapshotDocument(row.documentId, row.fileName, {
        verifiedPageCount: row.coverage.pageCount,
        totalPhysicalPages: row.coverage.pageCount,
      }),
    );
    let seq = 0;
    const jobs = new Map<string, { promptId: string; payload: Record<string, unknown> }>();
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      expect(String(url)).toContain("/v1/jobs");
      expect(String(url)).not.toContain("/v1/plan-completion");
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { prompt_id: string; user_payload: Record<string, unknown> };
        seq += 1;
        const jobId = `job-${seq}`;
        jobs.set(jobId, { promptId: body.prompt_id, payload: body.user_payload });
        return jobAccepted(jobId);
      }
      const jobId = decodeURIComponent(String(url).split("/v1/jobs/")[1] ?? "");
      const job = jobs.get(jobId);
      const content = job?.promptId === "hive-read-study-case/2"
        ? recordedStudy()
        : job?.payload.audience === "professional"
          ? professionalAnswer(pack)
          : customerAnswer(pack);
      return jobSucceeded(jobId, content);
    });
    const events = vi.spyOn(logger, "emitStructuredEvent").mockImplementation(() => {});
    const catalog = loadPromptCatalog();
    const result = await runCanonicalizeForRun({
      deps: depsFor(fetchFn as unknown as typeof fetch, { documents, extractions: rows }),
      run: runJson("CANONICALIZING", { preparationMode: "REBUILD" }) as never,
      extractions: rows,
      sourceSnapshot: sourceSnapshot({ documents }),
      catalog,
      correlationId: "corr-read-study",
      stageAttempt: 1,
      now: () => new Date("2026-11-28T12:00:00.000Z"),
      rebuildMode: true,
      investigationEngine: {
        hiveId: HIVE_ID,
        packSource: loaded.source,
        artifacts: loaded.artifacts,
        compiledDigest: loaded.compiledDigest,
        pages: pinPages(),
      },
    });
    expect(runInvestigationWindows).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const posts = fetchFn.mock.calls.filter((call) => call[1]?.method === "POST");
    expect(posts).toHaveLength(3);
    const byAudience = new Map<string, Record<string, unknown>>();
    for (const call of posts) {
      const body = JSON.parse(String(call[1]?.body)) as { prompt_id: string; user_payload: Record<string, unknown> };
      assertEveryPage(body.user_payload as { documents: { sourceDocumentId: string; pages?: { text: string }[] }[] });
      const key = body.prompt_id === "hive-read-study-case/2" ? "case" : String(body.user_payload.audience);
      byAudience.set(key, body.user_payload);
      const bytes = Buffer.byteLength(JSON.stringify(body.user_payload), "utf8");
      console.info(`maya-read-study ${key} payload_bytes=${bytes} estimated_tokens=${estimateInputTokensFromUtf8Bytes(bytes)}`);
    }
    expect(posts[0] && JSON.parse(String(posts[0][1]?.body)).prompt_id).toBe("hive-read-study-case/2");
    expect((byAudience.get("customer")?.checks as unknown[])).toHaveLength(25);
    expect((byAudience.get("professional")?.checks as unknown[])).toHaveLength(67);
    expect(JSON.stringify(byAudience.get("customer")?.caseStudy)).toBe(JSON.stringify(byAudience.get("professional")?.caseStudy));
    const caseStudy = byAudience.get("customer")?.caseStudy as {
      spine: { id: string; status: string; supportingFactIds: string[] }[];
    };
    expect(caseStudy.spine.find((element) => element.id === "S1")?.supportingFactIds).toEqual(["F-baseline"]);
    expect(caseStudy.spine.find((element) => element.id === "S2")).toMatchObject({
      status: "UNSUPPORTED",
      supportingFactIds: [],
    });
    expect(result.study.personaCoverage?.filter((row) => row.audience === "customer").every((row) => row.status === "ANSWERABLE")).toBe(true);
    expect(result.study.personaCoverage?.some((row) => row.audience === "professional" && row.status === "ANSWERABLE")).toBe(true);
    expect(result.study.questionOrder).toEqual(expect.arrayContaining([
      `pack-id:${loaded.source.identity.packId}`,
      `pack-version:${loaded.source.identity.version}`,
      `pack-digest:${loaded.compiledDigest}`,
      STUDY_ENGINE_MARKER,
    ]));
    expect(result.metric?.promptId).toBe("hive-read-study-case/2");
    expect(result.metric?.promptDigest).toBe(currentStudyEngineDigest());
    expect(result.metric?.latencyMs).toBe(5);
    expect(acceptanceProvenance(result.study, result.metric?.promptId ?? null)).toMatchObject({
      investigationEngine: "hive-read-study-case/2",
      domainPackId: loaded.source.identity.packId,
      domainPackVersion: loaded.source.identity.version,
      domainPackDigest: loaded.compiledDigest,
    });
    const accepted = buildV5AcceptRevision({
      study: result.study,
      intents: [],
      canonicalMetric: result.metric,
      catalog,
    });
    expect(accepted.prompt_digest).toBe(currentStudyEngineDigest());
    expect(accepted.verification.counts.verifiedFacts).toEqual(expect.any(Number));
    expect(accepted.verification.counts.verifiedFacts).toBeGreaterThan(0);
    const logged = JSON.stringify(events.mock.calls);
    expect(logged).not.toContain(PAGE_SENTENCE);
    expect(events).toHaveBeenCalledWith(expect.objectContaining({
      eventName: "pipeline.canonicalize.read_study_started",
      diagnosticField: expect.stringMatching(/^case:\d+,customer:\d+,professional:\d+$/),
    }));
    expect(events).toHaveBeenCalledWith(expect.objectContaining({
      eventName: "pipeline.canonicalize.read_study_accepted",
      rejectionSummary: expect.stringMatching(/unknown_fact_ids:[1-9]/),
    }));
    events.mockRestore();
  });

  it("accepts the study when the customer reader fails and marks that assessment missing", async () => {
    const loaded = edition();
    const pack = domainPackToLegacyPack(loaded.source);
    const rows = Object.values(MAYA_DOCS).map((documentId) => extraction(documentId));
    const documents = rows.map((row) =>
      snapshotDocument(row.documentId, row.fileName, {
        verifiedPageCount: row.coverage.pageCount,
        totalPhysicalPages: row.coverage.pageCount,
      }),
    );
    let seq = 0;
    const jobs = new Map<string, { promptId: string; audience: string }>();
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { prompt_id: string; user_payload: { audience?: string } };
        seq += 1;
        const jobId = `job-${seq}`;
        jobs.set(jobId, { promptId: body.prompt_id, audience: body.user_payload.audience ?? "" });
        return jobAccepted(jobId);
      }
      const jobId = decodeURIComponent(String(url).split("/v1/jobs/")[1] ?? "");
      const job = jobs.get(jobId);
      if (job?.audience === "customer") return jobSucceeded(jobId, ["not-an-object"]);
      if (job?.promptId === "hive-read-study-case/2") return jobSucceeded(jobId, recordedStudy());
      return jobSucceeded(jobId, professionalAnswer(pack));
    });
    const result = await runCanonicalizeForRun({
      deps: depsFor(fetchFn as unknown as typeof fetch, { documents, extractions: rows }),
      run: runJson("CANONICALIZING", { preparationMode: "REBUILD" }) as never,
      extractions: rows,
      sourceSnapshot: sourceSnapshot({ documents }),
      catalog: loadPromptCatalog(),
      correlationId: "corr-read-study-customer",
      stageAttempt: 1,
      now: () => new Date("2026-11-28T12:00:00.000Z"),
      rebuildMode: true,
      investigationEngine: {
        hiveId: HIVE_ID,
        packSource: loaded.source,
        artifacts: loaded.artifacts,
        compiledDigest: loaded.compiledDigest,
        pages: pinPages(),
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const customerRows = (result.study.personaCoverage ?? []).filter((row) => row.audience === "customer");
    expect(customerRows.length).toBeGreaterThan(0);
    expect(customerRows.every((row) => row.status === "NOT_ASSESSED")).toBe(true);
    expect(result.study.personaCoverage?.some((row) => row.audience === "professional" && row.status === "ANSWERABLE")).toBe(true);
    expect(result.study.questionOrder).toContain("assessment-missing:customer");
    expect(result.study.questionOrder).not.toContain("assessment-missing:professional");
    expect(result.study.questionOrder).toContain(STUDY_ENGINE_MARKER);
  }, 20_000);

  it("fails the stage when the case answer cannot be used", async () => {
    const loaded = edition();
    const row = extraction(MAYA_DOCS.iep2025);
    const document = snapshotDocument(row.documentId, row.fileName, {
      verifiedPageCount: row.coverage.pageCount,
      totalPhysicalPages: row.coverage.pageCount,
    });
    const promptIds: string[] = [];
    let seq = 0;
    const jobs = new Map<string, string>();
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { prompt_id: string };
        promptIds.push(body.prompt_id);
        seq += 1;
        const jobId = `job-${seq}`;
        jobs.set(jobId, body.prompt_id);
        return jobAccepted(jobId);
      }
      const jobId = decodeURIComponent(String(url).split("/v1/jobs/")[1] ?? "");
      const promptId = jobs.get(jobId);
      return jobSucceeded(jobId, promptId === "hive-read-study-case/2" ? ["not-an-object"] : customerAnswer(domainPackToLegacyPack(loaded.source)));
    });
    const result = await runCanonicalizeForRun({
      deps: depsFor(fetchFn as unknown as typeof fetch, { documents: [document], extractions: [row] }),
      run: runJson("CANONICALIZING", { preparationMode: "REBUILD" }) as never,
      extractions: [row],
      sourceSnapshot: sourceSnapshot({ documents: [document] }),
      catalog: loadPromptCatalog(),
      correlationId: "corr-read-study-bad",
      stageAttempt: 1,
      now: () => new Date("2026-11-28T12:00:00.000Z"),
      rebuildMode: true,
      investigationEngine: {
        hiveId: HIVE_ID,
        packSource: loaded.source,
        artifacts: loaded.artifacts,
        pages: pinPages().filter((entry) => entry.documentId === MAYA_DOCS.iep2025),
      },
    });
    expect(result.ok).toBe(false);
    expect(promptIds.length).toBeGreaterThan(0);
    expect(promptIds.every((id) => id === "hive-read-study-case/2")).toBe(true);
    expect(runInvestigationWindows).not.toHaveBeenCalled();
  }, 20_000);

  it("keeps the case ref when readers are still pending, and does not resubmit it", async () => {
    const loaded = edition();
    const pack = domainPackToLegacyPack(loaded.source);
    const row = extraction(MAYA_DOCS.iep2025);
    const document = snapshotDocument(row.documentId, row.fileName, {
      verifiedPageCount: row.coverage.pageCount,
      totalPhysicalPages: row.coverage.pageCount,
    });
    const start = 1_700_000_000_000;
    let now = start;
    const patches: unknown[] = [];
    let seq = 0;
    let caseJobId = "";
    const readerStudies: unknown[] = [];
    const firstFetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { prompt_id: string; user_payload: { caseStudy?: unknown } };
        seq += 1;
        const jobId = `job-read-${seq}`;
        if (body.prompt_id === "hive-read-study-case/2") caseJobId = jobId;
        if (body.user_payload.caseStudy !== undefined) readerStudies.push(body.user_payload.caseStudy);
        return jobAccepted(jobId);
      }
      const jobId = decodeURIComponent(String(url).split("/v1/jobs/")[1] ?? "");
      if (jobId !== caseJobId) throw new Error("polled a reader before handoff");
      now = start + 290_000;
      return jobSucceeded(jobId, recordedStudy());
    });
    const first = await runCanonicalizeForRun({
      deps: depsFor(firstFetch as unknown as typeof fetch, { patches, documents: [document], extractions: [row] }),
      run: runJson("CANONICALIZING", { preparationMode: "REBUILD" }) as never,
      extractions: [row],
      sourceSnapshot: sourceSnapshot({ documents: [document] }),
      catalog: loadPromptCatalog(),
      correlationId: "corr-read-study-handoff",
      stageAttempt: 1,
      now: () => new Date("2026-11-28T12:00:00.000Z"),
      rebuildMode: true,
      clock: () => now,
      invocationStartedAt: start,
      investigationEngine: {
        hiveId: HIVE_ID,
        packSource: loaded.source,
        artifacts: loaded.artifacts,
        pages: pinPages().filter((entry) => entry.documentId === MAYA_DOCS.iep2025),
      },
    });
    expect(first.ok).toBe(false);
    if (first.ok) return;
    expect(first.error.diagnosticReason).toBe("planner_job_handoff");
    const saved = (patches as { plannerJobs?: { readStudy?: Record<string, PlannerJobRef> } }[])
      .map((patch) => patch.plannerJobs?.readStudy)
      .find((map) => map?.case && map.customer && map.professional);
    expect(readerStudies).toHaveLength(2);
    expect(JSON.stringify(readerStudies[0])).toBe(JSON.stringify(readerStudies[1]));
    expect(saved?.case.jobId).toBe(caseJobId);
    expect(saved?.customer.jobId).toBeTruthy();
    expect(saved?.professional.jobId).toBeTruthy();
    expect(new Set([saved?.case.jobId, saved?.customer.jobId, saved?.professional.jobId]).size).toBe(3);

    const answers = new Map<string, unknown>([
      [saved!.case.jobId, recordedStudy()],
      [saved!.customer.jobId, customerAnswer(pack)],
      [saved!.professional.jobId, professionalAnswer(pack)],
    ]);
    const secondFetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new Error("resubmitted");
      const jobId = decodeURIComponent(String(url).split("/v1/jobs/")[1] ?? "");
      return jobSucceeded(jobId, answers.get(jobId));
    });
    const second = await runCanonicalizeForRun({
      deps: depsFor(secondFetch as unknown as typeof fetch, { documents: [document], extractions: [row] }),
      run: runJson("CANONICALIZING", { preparationMode: "REBUILD" }) as never,
      extractions: [row],
      sourceSnapshot: sourceSnapshot({ documents: [document] }),
      catalog: loadPromptCatalog(),
      correlationId: "corr-read-study-resume",
      stageAttempt: 2,
      now: () => new Date("2026-11-28T12:05:00.000Z"),
      rebuildMode: true,
      clock: () => start,
      invocationStartedAt: start,
      extractProgress: { plannerJobs: { readStudy: saved } },
      investigationEngine: {
        hiveId: HIVE_ID,
        packSource: loaded.source,
        artifacts: loaded.artifacts,
        compiledDigest: loaded.compiledDigest,
        pages: pinPages().filter((entry) => entry.documentId === MAYA_DOCS.iep2025),
      },
    });
    expect(second.ok).toBe(true);
    expect(secondFetch.mock.calls.every((call) => call[1]?.method !== "POST")).toBe(true);
    expect(secondFetch.mock.calls.some((call) => String(call[0]).includes(saved!.case.jobId))).toBe(true);
    expect(secondFetch).toHaveBeenCalled();
  });

  it("resubmits only the customer reader when that answer is not usable JSON", async () => {
    const loaded = edition();
    const pack = domainPackToLegacyPack(loaded.source);
    const row = extraction(MAYA_DOCS.iep2025);
    const document = snapshotDocument(row.documentId, row.fileName, {
      verifiedPageCount: row.coverage.pageCount,
      totalPhysicalPages: row.coverage.pageCount,
    });
    let seq = 0;
    const jobs = new Map<string, { promptId: string; audience: string; retryNote?: string }>();
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as {
          prompt_id: string;
          user_payload: { audience?: string; retryNote?: string };
        };
        seq += 1;
        const jobId = `job-${seq}`;
        jobs.set(jobId, { promptId: body.prompt_id, audience: body.user_payload.audience ?? "", retryNote: body.user_payload.retryNote });
        return jobAccepted(jobId);
      }
      const jobId = decodeURIComponent(String(url).split("/v1/jobs/")[1] ?? "");
      const job = jobs.get(jobId);
      if (job?.audience === "customer" && !job.retryNote) return jobSucceeded(jobId, ["not-an-object"]);
      if (job?.promptId === "hive-read-study-case/2") return jobSucceeded(jobId, recordedStudy());
      if (job?.audience === "professional") return jobSucceeded(jobId, professionalAnswer(pack));
      return jobSucceeded(jobId, customerAnswer(pack));
    });
    const result = await runCanonicalizeForRun({
      deps: depsFor(fetchFn as unknown as typeof fetch, { documents: [document], extractions: [row] }),
      run: runJson("CANONICALIZING", { preparationMode: "REBUILD" }) as never,
      extractions: [row],
      sourceSnapshot: sourceSnapshot({ documents: [document] }),
      catalog: loadPromptCatalog(),
      correlationId: "corr-read-study-retry",
      stageAttempt: 1,
      now: () => new Date("2026-11-28T12:00:00.000Z"),
      rebuildMode: true,
      investigationEngine: {
        hiveId: HIVE_ID,
        packSource: loaded.source,
        artifacts: loaded.artifacts,
        pages: pinPages().filter((entry) => entry.documentId === MAYA_DOCS.iep2025),
      },
    });
    expect(result.ok).toBe(true);
    const posts = fetchFn.mock.calls.filter((call) => call[1]?.method === "POST").map((call) =>
      JSON.parse(String(call[1]?.body)) as {
        prompt_id: string;
        user_payload: { audience?: string; retryNote?: string; caseStudy?: unknown };
      },
    );
    expect(posts.filter((post) => post.prompt_id === "hive-read-study-case/2")).toHaveLength(1);
    expect(posts.filter((post) => post.user_payload.audience === "professional")).toHaveLength(1);
    const customerPosts = posts.filter((post) => post.user_payload.audience === "customer");
    expect(customerPosts).toHaveLength(2);
    expect(customerPosts[1]?.user_payload.retryNote).toContain("could not be used");
    expect(customerPosts[0]?.user_payload.retryNote).toBeUndefined();
    expect(JSON.stringify(customerPosts[0]?.user_payload.caseStudy)).toBe(JSON.stringify(customerPosts[1]?.user_payload.caseStudy));
  }, 20_000);

  it("builds the same case study bytes on a second pass", () => {
    const study = emptyStudy();
    study.domainLabel = "review";
    study.spineSource = "ANCHOR";
    study.documents = [{
      sourceDocumentId: MAYA_DOCS.iep2025,
      role: "ANCHOR",
      typeInPlainWords: "record",
      date: "2025-03-01",
      version: null,
      chainPosition: null,
    }];
    study.spine = [{
      id: "S1",
      label: "The baseline is 62.",
      kind: "figure",
      status: "SUPPORTED",
      supportingFactIds: ["F-baseline"],
      contradictingFactIds: [],
      updatingFactIds: [],
      missing: ["progress data"],
    }];
    study.conflicts = [{ id: "C1", statement: "The counts differ.", factIds: ["F-a", "F-b"] }];
    study.gaps = [{
      id: "X1",
      statement: "The progress record is absent.",
      relatedSpineIds: ["S1"],
      kind: "REQUESTABLE_DOCUMENT",
      title: "Progress record",
      why: "",
      holder: "",
      holderType: "ASKER_OR_CLIENT",
      when: null,
      basisType: "USUALLY_EXPECTED",
      relatedFactIds: [],
    }];
    const first = Buffer.from(JSON.stringify(readStudyCaseContext(study)));
    const second = Buffer.from(JSON.stringify(readStudyCaseContext(study)));
    expect(Buffer.compare(first, second)).toBe(0);
    expect(JSON.parse(first.toString("utf8"))).toEqual({
      domainLabel: "review",
      spineSource: "ANCHOR",
      documents: [{
        sourceDocumentId: MAYA_DOCS.iep2025,
        role: "ANCHOR",
        typeInPlainWords: "record",
        date: "2025-03-01",
      }],
      spine: [{
        id: "S1",
        label: "The baseline is 62.",
        status: "SUPPORTED",
        supportingFactIds: ["F-baseline"],
        contradictingFactIds: [],
        updatingFactIds: [],
        missing: ["progress data"],
      }],
      conflicts: [{ id: "C1", statement: "The counts differ.", factIds: ["F-a", "F-b"] }],
      gaps: [{ id: "X1", kind: "REQUESTABLE_DOCUMENT", title: "Progress record", statement: "The progress record is absent." }],
    });
  });

  it("writes from the edition named in the study notes", () => {
    const loaded = edition();
    const pack = resolveStudyWritePack({
      questionOrder: [
        `pack-id:${loaded.source.identity.packId}`,
        `pack-version:${loaded.source.identity.version}`,
      ],
      packRef: { id: "widget-review", version: 1 },
    });
    expect(pack).not.toBeNull();
    const written = packWriteInput(pack!, "customer", emptyStudy());
    expect(written.reader?.lookingFor).toHaveLength(5);
    expect(written.report?.sections[0]?.heading).toBe("The short answer");
    expect(written.report?.readingGrade).toBeUndefined();
  });

  it("rebuilds on the newest published edition while an older note still resolves 0.5.1", async () => {
    const newest = loadNewestApprovedEdition(PUBLISHED.packId);
    expect(newest?.source.identity.version).toBe("0.6.3");
    const current = resolveStudyWritePack({
      questionOrder: [`pack-id:${PUBLISHED.packId}`, "pack-version:0.5.2"],
    });
    expect(current?.customerReport?.readingGrade).toBe(7);
    expect(current?.customerReport?.sections[0]?.heading).toBe("The quick version");
    expect(packWriteInput(current!, "customer", emptyStudy()).report?.readingGrade).toBe(7);
    const resolved = await resolveInvestigationEnginePin({
      client: {
        rpc: vi.fn(async () => ({
          data: { packId: PUBLISHED.packId, version: "0.5.1", compiledDigest: "ab".repeat(32) },
          error: null,
        })),
      } as never,
      run: runJson("CANONICALIZING", { preparationMode: "REBUILD" }) as never,
      sourceSnapshot: sourceSnapshot({ documents: [] }),
      correlationId: "corr-newest-edition",
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok || !resolved.pin) return;
    expect(resolved.pin.packSource.identity.version).toBe("0.6.3");
  });

  it("runs pack calculations on tagged Maya facts and gives them to the writer and the guard", async () => {
    const loaded = loadApprovedEdition(PUBLISHED.packId, "0.5.9");
    if (!loaded) throw new Error("published edition 0.5.9 missing");
    const pack = domainPackToLegacyPack(loaded.source);
    const fields = calculationFieldsFor(loaded.source);
    const tag = (suffix: string) => {
      const found = fields.find((field) => field.tag.endsWith(`.${suffix}`));
      if (!found) throw new Error(suffix);
      return found;
    };
    const documentId = MAYA_DOCS.iep2025;
    const quotes = {
      grade: "Grade: 2",
      baseline: "reading fluency baseline of 42 WCPM",
      baselineDate: "The academic evaluation dated 2024-10-18 documents a reading fluency baseline of 42 WCPM",
      target: "Target: 75 WCPM",
      goalDate: "Target Date: 2025-11-11",
    };
    const rows = [extraction(documentId)];
    rows[0] = {
      ...rows[0]!,
      facts: [
        fact("F-grade", "2", quotes.grade),
        fact("F-base", "42", quotes.baseline),
        fact("F-base-date", "2024-10-18", quotes.baselineDate),
        fact("F-target", "75", quotes.target),
        fact("F-goal-date", "2025-11-11", quotes.goalDate),
      ],
      coverage: { pageCount: 1, pagesRead: [1], pagesBlankOrUnreadable: [], truncated: false, lastPageCompleted: 1 },
    };
    const documents = rows.map((row) =>
      snapshotDocument(row.documentId, row.fileName, { verifiedPageCount: 1, totalPhysicalPages: 1 }),
    );
    const instance = "reading goal";
    const proposals = [
      { id: "F-grade", field: tag("gradeAsWritten").tag },
      { id: "F-base", field: tag("baselineValue").tag, instance },
      { id: "F-base-date", field: tag("baselineDate").tag, instance },
      { id: "F-target", field: tag("targetValue").tag, instance },
      { id: "F-goal-date", field: tag("goalDate").tag, instance },
    ];
    let seq = 0;
    const jobs = new Map<string, { promptId: string; payload: Record<string, unknown> }>();
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { prompt_id: string; user_payload: Record<string, unknown> };
        seq += 1;
        const jobId = `job-calc-${seq}`;
        jobs.set(jobId, { promptId: body.prompt_id, payload: body.user_payload });
        return jobAccepted(jobId);
      }
      const jobId = decodeURIComponent(String(url).split("/v1/jobs/")[1] ?? "");
      const job = jobs.get(jobId);
      const content = job?.promptId === "hive-read-study-case/2"
        ? {
            spineSource: "ANCHOR",
            documents: [{ sourceDocumentId: documentId, role: "ANCHOR", typeInPlainWords: "record", date: "2024-10-18" }],
            spine: [{ id: "S1", label: "The baseline is 42.", kind: "figure", status: "SUPPORTED", supportingFactIds: ["F-base"] }],
            conflicts: [],
            gaps: [],
            facts: proposals,
          }
        : job?.payload.audience === "professional"
          ? professionalAnswer(pack)
          : customerAnswer(pack);
      return jobSucceeded(jobId, content);
    });
    const result = await runCanonicalizeForRun({
      deps: depsFor(fetchFn as unknown as typeof fetch, { documents, extractions: rows }),
      run: runJson("CANONICALIZING", { preparationMode: "REBUILD" }) as never,
      extractions: rows,
      sourceSnapshot: sourceSnapshot({ documents }),
      catalog: loadPromptCatalog(),
      correlationId: "corr-calc",
      stageAttempt: 1,
      now: () => new Date("2026-11-28T12:00:00.000Z"),
      rebuildMode: true,
      investigationEngine: {
        hiveId: HIVE_ID,
        packSource: loaded.source,
        artifacts: loaded.artifacts,
        compiledDigest: loaded.compiledDigest,
        pages: [{ documentId, pages: [{ pageNumber: 1, text: Object.values(quotes).join("\n") }] }],
      },
    });
    expect(result.ok, result.ok ? "" : JSON.stringify(result.error)).toBe(true);
    if (!result.ok) return;
    const byId = (id: string) => result.study.calculations?.filter((row) => row.id === id) ?? [];
    expect(byId("calculation:C8").map((row) => row.computedValue ?? row.value)).toEqual(["8"]);
    expect(byId("calculation:C9").map((row) => row.computedValue ?? row.value)).toEqual(["8"]);
    const rule = loaded.source.definitions.find((row) => row.id === "judgmentRule:gap-trend");
    if (rule?.kind !== "judgmentRule") throw new Error("missing gap-trend rule");
    expect(judgmentRuleOutcome(rule, new Map([["calculation:C8", "8"], ["calculation:C9", "8"]]))).toEqual({ value: 0, label: "keeps" });
    expect(result.study.calculationSummary).toEqual({
      executable: 13,
      computed: 3,
      notEstablished: 10,
      missingInputsById: {
        "calculation:C1": ["entity:consent.receivedDate", "entity:evaluation.completionDate"],
        "calculation:C14": ["entity:records-request.requestDate", "entity:records-request.responseDate"],
        "calculation:C15": ["entity:iep-meeting.meetingDate", "entity:meeting-notice.noticeDate"],
        "calculation:C2": ["entity:eligibility-determination.determinationDate", "entity:iep.meetingDate"],
        "calculation:C20": ["entity:iee-request.agencyResponseDate", "entity:iee-request.requestDate"],
        "calculation:C21": ["entity:eligibility-determination.determinationDate", "entity:evaluation.completionDate"],
        "calculation:C3": ["entity:iep.meetingDate", "entity:service.startDate"],
        "calculation:C5": ["entity:service.minutesPerWeek", "entity:service.setting"],
        "calculation:C7a": ["entity:iep.meetingDate"],
        "calculation:C7b": ["entity:eligibility-determination.determinationDate"],
      },
    });
    const written = packWriteInput(pack, "professional", result.study).calculations;
    expect(written.find((row) => row.id === "calculation:C8")).toMatchObject({ value: "8", outcome: "COMPUTED" });
    expect(written.find((row) => row.id === "calculation:C9")).toMatchObject({ value: "8", outcome: "COMPUTED" });
    const guarded = dropInvalidJudgments(
      [{
        heading: "The short version",
        paragraphs: [{
          sentences: [{
            text: "The goal keeps the gap the same.",
            factIds: ["F-base"],
            kind: "judgment" as const,
            basis: ["calculation:C8", "calculation:C9"],
          }],
        }],
      }],
      {
        audience: "professional",
        judgmentBasis: [["calculation:C8", "calculation:C9"]],
        facts: [{ id: "F-base", quote: quotes.baseline, valueAsWritten: "42" }],
        calculations: (result.study.calculations ?? []).filter((row) => row.value.trim() !== "").map((row) => ({ id: row.id, value: row.value })),
        checks: [],
        chains: [],
        basisKinds: [
          { id: "calculation:C8", kind: "calculation" },
          { id: "calculation:C9", kind: "calculation" },
        ],
        rules: [rule],
        documentSettledCheckIds: [],
      },
    );
    expect(guarded.dropped.map((drop) => drop.reason)).not.toContain("c");
    expect(guarded.dropped).toEqual([]);
    const evidence = judgmentBasisEvidence({
      basisIds: ["calculation:C8"],
      labels: [],
      calculations: (result.study.calculations ?? []).filter((row) => row.id === "calculation:C8").map((row) => ({
        id: row.id,
        value: row.value,
        ...(row.unit ? { unit: row.unit } : {}),
        ...(row.inputs ? { inputs: row.inputs } : {}),
      })),
      computed: [],
      rules: [rule],
      tables: [],
      checks: [],
      chains: [],
      chainRows: [],
      notes: [],
      facts: rows[0]!.facts.map((item) => ({ id: item.id, quote: item.evidence[0]?.quote ?? "", valueAsWritten: item.valueAsWritten })),
    });
    const calculation = evidence[0];
    expect(calculation?.kind).toBe("calculation");
    if (calculation?.kind !== "calculation") return;
    expect(calculation.value).toBe("8");
    expect(calculation.inputs.some((input) => input.quote.includes("42"))).toBe(true);
  });

  it("keeps separate results for two tagged instances and lists a missing grade", () => {
    const loaded = loadApprovedEdition(PUBLISHED.packId, "0.5.9");
    if (!loaded) throw new Error("published edition 0.5.9 missing");
    const fields = calculationFieldsFor(loaded.source);
    const tag = (suffix: string) => {
      const found = fields.find((field) => field.tag.endsWith(`.${suffix}`));
      if (!found) throw new Error(suffix);
      return found.tag;
    };
    const documentId = MAYA_DOCS.iep2025;
    const study: CanonicalStudy = {
      schema: CANONICAL_STUDY_SCHEMA,
      documents: [{ sourceDocumentId: documentId, role: "ANCHOR", typeInPlainWords: "record", date: "2024-10-18", version: null, chainPosition: null }],
      spineSource: "ANCHOR",
      spine: [],
      outsideSpine: [],
      conflicts: [],
      timeline: [],
      gaps: [],
      domainLabel: "",
    };
    const rows = [extraction(documentId)];
    rows[0] = {
      ...rows[0]!,
      facts: [
        fact("F-grade", "2", "Grade: 2"),
        fact("F-base-1", "42", "reading fluency baseline of 42 WCPM"),
        fact("F-date-1", "2024-10-18", "dated 2024-10-18"),
        fact("F-target-1", "75", "Target: 75 WCPM"),
        fact("F-goal-1", "2025-11-11", "Target Date: 2025-11-11"),
        fact("F-base-2", "30", "baseline of 30 WCPM"),
        fact("F-date-2", "2024-10-18", "dated 2024-10-18"),
        fact("F-target-2", "90", "Target: 90 WCPM"),
        fact("F-goal-2", "2025-04-15", "Target Date: 2025-04-15"),
      ],
    };
    const tagged = (instance: string, ids: { base: string; date: string; target: string; goal: string }) => [
      { id: ids.base, field: tag("baselineValue"), instance },
      { id: ids.date, field: tag("baselineDate"), instance },
      { id: ids.target, field: tag("targetValue"), instance },
      { id: ids.goal, field: tag("goalDate"), instance },
    ];
    const both = applyReadStudyCalculations({
      source: loaded.source,
      study,
      extractions: rows,
      proposals: [
        { id: "F-grade", field: tag("gradeAsWritten") },
        ...tagged("reading goal", { base: "F-base-1", date: "F-date-1", target: "F-target-1", goal: "F-goal-1" }),
        ...tagged("math goal", { base: "F-base-2", date: "F-date-2", target: "F-target-2", goal: "F-goal-2" }),
      ],
    });
    const value = (id: string, instance: string) =>
      both.calculations?.find((row) => row.id === id && row.instance === instance)?.computedValue;
    expect(value("calculation:C8", "reading goal")).toBe("8");
    expect(value("calculation:C9", "reading goal")).toBe("8");
    expect(value("calculation:C8", "math goal")).toBe("20");
    expect(value("calculation:C9", "math goal")).toBe("10");

    const missing = applyReadStudyCalculations({
      source: loaded.source,
      study,
      extractions: rows,
      proposals: tagged("reading goal", { base: "F-base-1", date: "F-date-1", target: "F-target-1", goal: "F-goal-1" }),
    });
    for (const id of ["calculation:C8", "calculation:C9"]) {
      const row = missing.calculations?.find((item) => item.id === id && item.instance === "reading goal");
      expect(row?.outcome).not.toBe("COMPUTED");
      expect(row?.computedValue).toBeUndefined();
      expect(row?.missingInputs?.some((item) => item.endsWith("gradeAsWritten"))).toBe(true);
      expect(missing.calculationSummary?.missingInputsById[id]?.some((item) => item.endsWith("gradeAsWritten"))).toBe(true);
    }
  });
});
