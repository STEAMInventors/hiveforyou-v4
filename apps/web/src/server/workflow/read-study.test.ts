import {
  CANONICAL_STUDY_SCHEMA,
  type CanonicalStudy,
  type DocExtraction,
  type ExtractionFact,
  estimateInputTokensFromUtf8Bytes,
  packWriteInput,
  PLANNER_CONTRACT_VERSION,
  PLANNER_JOB_CONTRACT_VERSION,
} from "@hiveforyou/contracts";
import { MAYA_DOCS, MAYA_FILE_NAMES, MAYA_PAGES } from "@hiveforyou/contracts/testing";
import { describe, expect, it, vi } from "vitest";

import { loadPromptCatalog } from "@/server/study-preparation/prompt-catalog";
import { HIVE_ID, RUN_ID, runJson, snapshotDocument, sourceSnapshot } from "@/server/study-preparation/study-preparation.fixtures";
import * as logger from "@/server/observability/logger";

import type { AnalysisWorkflowDeps } from "./analysis-workflow";
import { loadApprovedEdition } from "./domain-pack-selection";
import { resolveStudyWritePack } from "@/server/pipeline/pack-loader";
import { runInvestigationWindows } from "./investigation-window-runner";
import { acceptanceProvenance, buildV5AcceptRevision, runCanonicalizeForRun } from "./v5-pipeline-stages";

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

function completion(content: unknown) {
  return new Response(JSON.stringify({
    contract_version: PLANNER_CONTRACT_VERSION,
    task: "canonicalize",
    model_alias: "sorter",
    resolved_model: "gpt-4o-mini",
    content_json: content,
    usage: { prompt_tokens: 20, completion_tokens: 8, total_tokens: 28 },
    latency_ms: 5,
    finish_reason: "stop",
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

describe("Read-Study", () => {
  it("sends page text on hive-canonicalize/3 and accepts the study", async () => {
    const loaded = edition();
    const rows = Object.values(MAYA_DOCS).map((documentId) => extraction(documentId));
    const documents = rows.map((row) =>
      snapshotDocument(row.documentId, row.fileName, {
        verifiedPageCount: row.coverage.pageCount,
        totalPhysicalPages: row.coverage.pageCount,
      }),
    );
    const calls: string[] = [];
    const rpc = vi.fn(async (fn: string) => {
      calls.push(fn);
      if (fn === "get_doc_extractions_for_run") {
        return {
          data: {
            extractions: rows.map((row, index) => ({
              sourceDocumentId: row.documentId,
              contentDigest: documents[index]!.pageSetDigest,
              extraction: row,
            })),
          },
          error: null,
        };
      }
      return { data: { applied: true }, error: null };
    });
    const fetchFn = vi.fn(async (url: string) => {
      expect(String(url)).toContain("/v1/plan-completion");
      return completion(recordedStudy());
    });
    const events = vi.spyOn(logger, "emitStructuredEvent").mockImplementation(() => {});
    const result = await runCanonicalizeForRun({
      deps: {
        client: { rpc },
        planner: {
          getConfig: () => ({ baseUrl: "https://planner.test", serviceToken: "token", timeoutMs: 1000 }),
          fetchFn: fetchFn as unknown as typeof fetch,
        },
        dispatch: vi.fn(async () => undefined),
      } as unknown as AnalysisWorkflowDeps,
      run: runJson("CANONICALIZING", { preparationMode: "REBUILD" }) as never,
      extractions: rows,
      sourceSnapshot: sourceSnapshot({ documents }),
      catalog: loadPromptCatalog(),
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
    expect(calls).not.toContain("get_hive_chosen_pack");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const body = JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body)) as {
      prompt_id: string;
      user_payload: {
        pagesOmitted: string[];
        documents: { sourceDocumentId: string; pages?: { page: number; text: string }[] }[];
      };
    };
    expect(body.prompt_id).toBe("hive-canonicalize/3");
    expect(body.user_payload.pagesOmitted).toEqual([]);
    const sent = new Map(
      body.user_payload.documents.map((document) => [document.sourceDocumentId, (document.pages ?? []).map((page) => page.text)]),
    );
    for (const [key, text] of Object.entries(MAYA_PAGES)) {
      const documentId = key.slice(0, key.lastIndexOf(":"));
      expect(sent.get(documentId)).toContain(text);
    }
    const bytes = Buffer.byteLength(JSON.stringify(body.user_payload), "utf8");
    const tokens = estimateInputTokensFromUtf8Bytes(bytes);
    console.info(`maya-read-study payload_bytes=${bytes} estimated_tokens=${tokens}`);
    expect(bytes).toBeGreaterThan(0);
    expect(result.study.spine).toEqual(expect.arrayContaining([
      expect.objectContaining({ supportingFactIds: ["F-baseline"], status: "SUPPORTED" }),
      expect.objectContaining({ status: "UNSUPPORTED", supportingFactIds: [] }),
    ]));
    expect(result.study.questionOrder).toEqual(expect.arrayContaining([
      `pack-id:${loaded.source.identity.packId}`,
      `pack-version:${loaded.source.identity.version}`,
      `pack-digest:${loaded.compiledDigest}`,
      "study-engine:read-study/1",
    ]));
    expect(result.metric.promptId).toBe("hive-canonicalize/3");
    expect(result.metric.promptDigest).toBe(loadPromptCatalog().canonicalizeV3.digest);
    expect(acceptanceProvenance(result.study, result.metric.promptId)).toMatchObject({
      investigationEngine: "hive-canonicalize/3",
      domainPackId: loaded.source.identity.packId,
      domainPackVersion: loaded.source.identity.version,
      domainPackDigest: loaded.compiledDigest,
    });
    expect(buildV5AcceptRevision({
      study: result.study,
      intents: [],
      canonicalMetric: result.metric,
      catalog: loadPromptCatalog(),
    }).prompt_digest).toBe(loadPromptCatalog().canonicalizeV3.digest);
    const logged = JSON.stringify(events.mock.calls);
    expect(logged).not.toContain(PAGE_SENTENCE);
    expect(events).toHaveBeenCalledWith(expect.objectContaining({
      eventName: "pipeline.canonicalize.read_study_started",
      diagnosticReason: "read_study_started",
      componentCount: Object.keys(MAYA_DOCS).length,
      outputCount: 0,
    }));
    expect(events).toHaveBeenCalledWith(expect.objectContaining({
      eventName: "pipeline.canonicalize.read_study_accepted",
      diagnosticReason: "read_study_accepted",
      rejectionSummary: expect.stringMatching(/unknown_fact_ids:[1-9]/),
    }));
    events.mockRestore();
  });

  it("does not fall back to hive-canonicalize/1 when the answer is unusable", async () => {
    const loaded = edition();
    const row = extraction(MAYA_DOCS.iep2025);
    const document = snapshotDocument(row.documentId, row.fileName, { verifiedPageCount: 2, totalPhysicalPages: 2 });
    const promptIds: string[] = [];
    const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { prompt_id: string };
      promptIds.push(body.prompt_id);
      return completion(["not-an-object"]);
    });
    const rpc = vi.fn(async (fn: string) => {
      if (fn === "get_doc_extractions_for_run") {
        return { data: { extractions: [{ sourceDocumentId: row.documentId, contentDigest: document.pageSetDigest, extraction: row }] }, error: null };
      }
      return { data: { applied: true }, error: null };
    });
    const result = await runCanonicalizeForRun({
      deps: {
        client: { rpc },
        planner: {
          getConfig: () => ({ baseUrl: "https://planner.test", serviceToken: "token", timeoutMs: 1000 }),
          fetchFn: fetchFn as unknown as typeof fetch,
        },
        dispatch: vi.fn(async () => undefined),
      } as unknown as AnalysisWorkflowDeps,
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
    expect(promptIds.every((id) => id === "hive-canonicalize/3")).toBe(true);
    expect(runInvestigationWindows).not.toHaveBeenCalled();
  });

  it("hands a still-running canonicalize job back for the next step", async () => {
    const loaded = edition();
    const row = extraction(MAYA_DOCS.iep2025);
    const document = snapshotDocument(row.documentId, row.fileName, { verifiedPageCount: 2, totalPhysicalPages: 2 });
    const previous = process.env.PLANNER_ASYNC_JOBS_TASKS;
    process.env.PLANNER_ASYNC_JOBS_TASKS = "canonicalize";
    const start = 1_700_000_000_000;
    let ticks = 0;
    const patches: unknown[] = [];
    const fetchFn = vi.fn(async (url: string) => {
      if (!String(url).includes("/v1/jobs")) throw new Error(`unexpected ${url}`);
      return new Response(JSON.stringify({
        contract_version: PLANNER_JOB_CONTRACT_VERSION,
        job_id: "job-read-study-1",
      }), { status: 202 });
    });
    const events = vi.spyOn(logger, "emitStructuredEvent").mockImplementation(() => {});
    const rpc = vi.fn(async (fn: string, args?: { p_patch?: unknown }) => {
      if (fn === "get_doc_extractions_for_run") {
        return { data: { extractions: [{ sourceDocumentId: row.documentId, contentDigest: document.pageSetDigest, extraction: row }] }, error: null };
      }
      if (fn === "patch_processing_run_workflow_state") {
        patches.push(args?.p_patch);
        return { data: { applied: true }, error: null };
      }
      return { data: null, error: { message: "no" } };
    });
    try {
      const result = await runCanonicalizeForRun({
        deps: {
          client: { rpc },
          planner: {
            getConfig: () => ({ baseUrl: "https://planner.test", serviceToken: "token", timeoutMs: 1000 }),
            fetchFn: fetchFn as unknown as typeof fetch,
          },
          dispatch: vi.fn(async () => undefined),
        } as unknown as AnalysisWorkflowDeps,
        run: runJson("CANONICALIZING", { preparationMode: "REBUILD" }) as never,
        extractions: [row],
        sourceSnapshot: sourceSnapshot({ documents: [document] }),
        catalog: loadPromptCatalog(),
        correlationId: "corr-read-study-handoff",
        stageAttempt: 1,
        now: () => new Date("2026-11-28T12:00:00.000Z"),
        rebuildMode: true,
        clock: () => {
          ticks += 1;
          return ticks === 1 ? start : start + 400_000;
        },
        invocationStartedAt: start,
        investigationEngine: {
          hiveId: HIVE_ID,
          packSource: loaded.source,
          artifacts: loaded.artifacts,
          pages: pinPages().filter((entry) => entry.documentId === MAYA_DOCS.iep2025),
        },
      });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.errorCode).toBe("MODEL_TIMEOUT");
      expect(result.error.retryable).toBe(true);
      expect(result.error.diagnosticReason).toBe("planner_job_handoff");
      expect(result.error.safeMessage).toBe("The analysis model is still running. It will continue on the next step.");
      expect(JSON.stringify(patches)).toContain("job-read-study-1");
      expect(runInvestigationWindows).not.toHaveBeenCalled();
      expect(events).toHaveBeenCalledWith(expect.objectContaining({
        eventName: "pipeline.canonicalize.read_study_handoff",
        severity: "INFO",
        diagnosticReason: "read_study_handoff",
        correlationId: "corr-read-study-handoff",
        hiveId: HIVE_ID,
        processingRunId: RUN_ID,
        inputCount: expect.any(Number),
        componentCount: expect.any(Number),
        outputCount: expect.any(Number),
        rejectionSummary: expect.stringContaining("unknown_fact_ids:0"),
      }));
      expect(JSON.stringify(events.mock.calls)).not.toContain("read_study_failed");
    } finally {
      events.mockRestore();
      if (previous === undefined) delete process.env.PLANNER_ASYNC_JOBS_TASKS;
      else process.env.PLANNER_ASYNC_JOBS_TASKS = previous;
    }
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
  });
});
