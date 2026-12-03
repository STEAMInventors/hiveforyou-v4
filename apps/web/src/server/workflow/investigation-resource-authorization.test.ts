/**
 * Resource-authorization pause, then one checked grant, then the same run.
 * The planner is a local stand-in. No external model is called.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  DOMAIN_INVESTIGATION_PROMPT_V2_ID,
  STUDY_AGENT_TURN_CONTRACT_VERSION,
  STUDY_RESOURCE_ALLOWANCE,
  type DocExtraction,
  type ExtractionFact,
} from "@hiveforyou/contracts";
import { computePageSetDigest, computeSha256Digest } from "@hiveforyou/contracts/document-read";
import { storedReaderPageText } from "@hiveforyou/contracts/study-engine";
import type { InvestigationWindowProgress } from "@hiveforyou/contracts/investigation";
import { describe, expect, it, vi } from "vitest";

import { clearPipelineThroughputCacheForTests } from "@/server/pipeline/pipeline-throughput";
import { HIVE_ID, INTENTS, RUN_ID, runJson, sourceSnapshot } from "@/server/study-preparation/study-preparation.fixtures";

import { processAnalysisRun, type AnalysisWorkflowDeps } from "./analysis-workflow";
import { authorizeInvestigationResourceGrant } from "./investigation-resource-authorization";
import { PACK_GUIDED_STUDY_ENGINE_ID } from "./pack-guided-selection";

const ROOT = join(import.meta.dirname, "../../../../../");
const PAGES = join(ROOT, "eval/corpora/special-ed-l001/reader-pages");
const INTENT = "What is written in this initial IEP? Which needs and services are shown?";
const REQUEST_ID = "99999999-9999-4999-8999-999999999999";
const OTHER_REQUEST_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const FULL_GRANT = {
  inputTokens: STUDY_RESOURCE_ALLOWANCE.inputTokens,
  outputTokens: STUDY_RESOURCE_ALLOWANCE.outputTokens,
  estimatedUsdCents: STUDY_RESOURCE_ALLOWANCE.estimatedUsdCents,
};

type Actor = "owner" | "member" | "stranger";

function pausedProgress(): InvestigationWindowProgress {
  return {
    schema: "hive.investigation-window-progress/1",
    planDigest: "plan",
    intentDigest: "intent",
    awaitingResourceAuthorization: true,
    windows: [{
      windowId: "window:review",
      status: "pending",
      executable: true,
      roundsUsed: 1,
      toolCallsUsed: 1,
      invalidCallsUsed: 0,
      inputTokens: STUDY_RESOURCE_ALLOWANCE.inputTokens,
      outputTokens: 20,
      modelTurns: 1,
      budgetRounds: 0,
      budgetToolCalls: 0,
      budgetInvalidCalls: 0,
      budgetUsdCents: 0,
      noProgressTurns: 0,
      retryTurns: 0,
      lastCallIds: ["search-1"],
      acceptedFactIds: [],
      answeredQuestionIds: [],
      unresolvedObligationIds: [],
      missingDocumentIds: [],
      replay: [{ id: "search-1", name: "search_case", arguments: "{\"query\":\"record\"}" }],
    }],
  };
}

function grantBody(requestId: string, grant: unknown) {
  return { processingRunId: RUN_ID, requestId, grant };
}

function rejectionHarness(engine: string) {
  clearPipelineThroughputCacheForTests();
  const status = "CANONICALIZING";
  const stageOutputs: { domainPack?: { engine?: string; investigationWindows?: InvestigationWindowProgress } } = {
    domainPack: { engine, investigationWindows: pausedProgress() },
  };
  let revisionId = "previous-revision";
  const calls: string[] = [];
  const service = {
    rpc: vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
      calls.push(fn);
      if (fn === "get_study_preparation_inputs") {
        return {
          data: {
            processingRun: runJson(status, { preparationMode: "REBUILD", hiveId: HIVE_ID }),
            stageOutputs,
            sourceSnapshot: sourceSnapshot(),
            intents: INTENTS,
            snapshotCurrent: true,
          },
          error: null,
        };
      }
      if (fn === "patch_processing_run_workflow_state") {
        if (args.p_expected_status !== status) return { data: { applied: false }, error: null };
        const patch = (args.p_patch as { domainPack?: typeof stageOutputs.domainPack }).domainPack;
        if (patch) stageOutputs.domainPack = patch;
        return { data: { applied: true }, error: null };
      }
      if (fn === "release_processing_run") return { data: { released: true }, error: null };
      if (fn === "accept_study_revision") {
        revisionId = "next-revision";
        return { data: { processingRun: runJson("SUCCEEDED") }, error: null };
      }
      return { data: null, error: null };
    }),
  };
  const user = (actor: Actor) => ({
    rpc: vi.fn(async (fn: string) => {
      if (fn !== "get_hive") return { data: null, error: { message: "unexpected" } };
      if (actor === "stranger") return { data: null, error: { message: "hive_not_found" } };
      if (actor === "member") return { data: { id: HIVE_ID, isOwner: false }, error: null };
      return { data: { id: HIVE_ID, isOwner: true }, error: null };
    }),
  });
  const authorize = (actor: Actor, body: unknown) => authorizeInvestigationResourceGrant({
    userClient: user(actor),
    serviceClient: service,
    hiveId: HIVE_ID,
    rawBody: body,
    correlationId: "corr-grant",
  });
  return { stageOutputs, calls, revisionId: () => revisionId, authorize };
}

describe("investigation resource grant", () => {
  it("rejects unauthorized, duplicate, and invalid grants and keeps a pinned engine", async () => {
    const harness = rejectionHarness(DOMAIN_INVESTIGATION_PROMPT_V2_ID);
    const before = JSON.stringify(harness.stageOutputs.domainPack);

    await expect(harness.authorize("stranger", grantBody(REQUEST_ID, FULL_GRANT))).rejects.toMatchObject({
      diagnosticReason: "resource_grant_unauthorized",
    });
    await expect(harness.authorize("member", grantBody(REQUEST_ID, FULL_GRANT))).rejects.toMatchObject({
      diagnosticReason: "resource_grant_unauthorized",
    });
    await expect(harness.authorize("owner", grantBody(REQUEST_ID, {
      inputTokens: STUDY_RESOURCE_ALLOWANCE.inputTokens + 1,
      outputTokens: 0,
      estimatedUsdCents: 0,
    }))).rejects.toMatchObject({ diagnosticReason: "resource_grant_rejected" });
    await expect(harness.authorize("owner", grantBody(REQUEST_ID, {
      inputTokens: 1.5,
      outputTokens: 0,
      estimatedUsdCents: 0,
    }))).rejects.toMatchObject({ diagnosticReason: "resource_grant_rejected" });
    await expect(harness.authorize("owner", grantBody(REQUEST_ID, {
      inputTokens: 0,
      outputTokens: 0,
      estimatedUsdCents: 0,
    }))).rejects.toMatchObject({ diagnosticReason: "resource_grant_rejected" });
    await expect(harness.authorize("owner", grantBody(REQUEST_ID, {
      inputTokens: 1,
      outputTokens: 0,
      estimatedUsdCents: 0,
    }))).rejects.toMatchObject({ diagnosticReason: "resource_grant_rejected" });
    expect(JSON.stringify(harness.stageOutputs.domainPack)).toBe(before);
    expect(harness.calls).not.toContain("accept_study_revision");
    expect(harness.revisionId()).toBe("previous-revision");

    const granted = await harness.authorize("owner", grantBody(REQUEST_ID, FULL_GRANT));
    expect(granted.resumed).toBe(true);
    expect(granted.grantsRecorded).toBe(1);
    const progress = harness.stageOutputs.domainPack?.investigationWindows;
    expect(harness.stageOutputs.domainPack?.engine).toBe(DOMAIN_INVESTIGATION_PROMPT_V2_ID);
    expect(progress?.resourceGrants).toEqual([FULL_GRANT]);
    expect(progress?.resourceAuthorizations?.map((record) => record.requestId)).toEqual([REQUEST_ID]);
    expect(progress?.awaitingResourceAuthorization).toBe(false);
    expect(progress?.windows[0]?.replay.map((call) => call.id)).toEqual(["search-1"]);
    expect(harness.calls).not.toContain("accept_study_revision");
    expect(harness.revisionId()).toBe("previous-revision");

    const replay = await harness.authorize("owner", grantBody(REQUEST_ID, FULL_GRANT));
    expect(replay.resumed).toBe(true);
    expect(replay.grantsRecorded).toBe(1);
    expect(harness.stageOutputs.domainPack?.investigationWindows?.resourceGrants).toHaveLength(1);

    await expect(harness.authorize("owner", grantBody(OTHER_REQUEST_ID, FULL_GRANT))).rejects.toMatchObject({
      diagnosticReason: "resource_grant_duplicate",
    });
    expect(harness.stageOutputs.domainPack?.engine).toBe(DOMAIN_INVESTIGATION_PROMPT_V2_ID);
    expect(harness.stageOutputs.domainPack?.investigationWindows?.resourceGrants).toHaveLength(1);
  });
});

type Mapped = {
  id: string;
  file: string;
  page: number;
  quote: string;
  written: string;
  entityId: string;
  instanceId: string;
  fieldId: string;
  valueType: "TEXT" | "NUMBER" | "DATE" | "QUANTITY";
};

const MAPPED: Mapped[] = [
  { id: "F-iep-type", file: "08_initial_iep.pdf", page: 1, quote: "Initial Individualized Education Program (IEP)", written: "Initial Individualized Education Program (IEP)", entityId: "entity:iep", instanceId: "iep-doc", fieldId: "iepType", valueType: "TEXT" },
  { id: "F-start", file: "08_initial_iep.pdf", page: 1, quote: "2024-11-12 through 2025-11-11", written: "2024-11-12", entityId: "entity:iep", instanceId: "iep-doc", fieldId: "effectiveStartDate", valueType: "DATE" },
  { id: "F-end", file: "08_initial_iep.pdf", page: 1, quote: "2024-11-12 through 2025-11-11", written: "2025-11-11", entityId: "entity:iep", instanceId: "iep-doc", fieldId: "effectiveEndDate", valueType: "DATE" },
  { id: "F-category", file: "08_initial_iep.pdf", page: 1, quote: "Specific Learning Disability (SLD) - Reading", written: "Specific Learning Disability (SLD) - Reading", entityId: "entity:eligibility-determination", instanceId: "elig", fieldId: "category", valueType: "TEXT" },
  { id: "F-need", file: "08_initial_iep.pdf", page: 1, quote: "The primary educational need is Reading Fluency", written: "The primary educational need is Reading Fluency", entityId: "entity:present-level", instanceId: "present", fieldId: "statementText", valueType: "TEXT" },
  { id: "F-goal", file: "08_initial_iep.pdf", page: 1, quote: "Maya will read at least 75 words correct per minute", written: "Maya will read at least 75 words correct per minute", entityId: "entity:annual-goal", instanceId: "goal", fieldId: "goalText", valueType: "TEXT" },
  { id: "F-speech", file: "06_speech_language_evaluation.pdf", page: 1, quote: "No separate speech-language educational need is identified from this evaluation", written: "No separate speech-language educational need is identified from this evaluation", entityId: "entity:evaluation-finding", instanceId: "speech", fieldId: "findingText", valueType: "TEXT" },
  { id: "F-academic", file: "05_academic_evaluation.pdf", page: 1, quote: "explicit systematic reading instruction", written: "explicit systematic reading instruction", entityId: "entity:evaluation-recommendation", instanceId: "academic-rec", fieldId: "recommendationText", valueType: "TEXT" },
];

type PageDocument = { documentId: string; fileName: string; fileSha: string; pageSetDigest: string; pages: { pageNumber: number; text: string }[] };

function collapsed(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function callId(name: string, windowId: string, n: number): string {
  return `${name}-${windowId}-${n}`.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 128);
}

function mayaCorpus(): { pages: PageDocument[]; extractions: DocExtraction[] } {
  const files = readdirSync(PAGES).filter((name) => name.endsWith(".txt")).sort();
  const byDocument = new Map<string, { fileName: string; pages: { pageNumber: number; text: string }[] }>();
  for (const file of files) {
    const match = /^(.+)\.p(\d+)\.txt$/.exec(file);
    if (!match) continue;
    const fileName = `${match[1]}.pdf`;
    const pageNumber = Number(match[2]);
    const text = storedReaderPageText(readFileSync(join(PAGES, file), "utf8"));
    const document = byDocument.get(fileName) ?? { fileName, pages: [] };
    document.pages.push({ pageNumber, text });
    byDocument.set(fileName, document);
  }
  const documents = [...byDocument.values()].sort((left, right) => left.fileName.localeCompare(right.fileName));
  const pages: PageDocument[] = documents.map((document, index) => {
    const sorted = document.pages.sort((left, right) => left.pageNumber - right.pageNumber);
    const fileSha = (index + 1).toString(16).padStart(64, "c");
    const pageSetDigest = computePageSetDigest({
      sourceSha256: fileSha,
      pageCount: sorted.length,
      pages: sorted.map((page) => ({ pageNumber: page.pageNumber, textSha256: computeSha256Digest(page.text) })),
    });
    return {
      documentId: `aaaaaaaa-aaaa-4aaa-8aaa-${(index + 1).toString(16).padStart(12, "0")}`,
      fileName: document.fileName,
      fileSha,
      pageSetDigest,
      pages: sorted,
    };
  });
  const extractions: DocExtraction[] = pages.map((document) => {
    const facts = MAPPED.filter((row) => row.file === document.fileName).flatMap((row) => {
      const page = document.pages.find((item) => item.pageNumber === row.page);
      if (!page || !collapsed(page.text).includes(collapsed(row.quote)) || !collapsed(row.quote).includes(collapsed(row.written))) return [];
      return [{
        id: row.id,
        modelId: row.id,
        category: "record",
        subject: "record",
        attribute: row.written,
        value: row.written,
        valueAsWritten: row.written,
        unit: null,
        per: null,
        timeframe: { from: null, to: null, asWritten: null },
        modality: "stated" as const,
        attributedTo: null,
        aboutPersonRef: null,
        tableContext: null,
        evidence: [{ page: row.page, printedPageLabel: null, quote: row.quote }],
        confidence: "high" as const,
      } satisfies ExtractionFact];
    });
    return {
      schema: "hive.doc-extraction/1",
      documentId: document.documentId,
      fileName: document.fileName,
      pageRange: null,
      document: {
        titleAsPrinted: document.fileName,
        documentType: document.fileName.replace(/\.pdf$/, "").replace(/_/g, " "),
        domain: { label: "record", confidence: null },
        issuer: null,
        aboutPeople: [],
        keyDates: [],
        summary: "",
      },
      facts,
      emptyFields: [],
      referencedDocuments: [],
      glossary: [],
      instructionsIgnored: [],
      coverage: {
        pageCount: document.pages.length,
        pagesRead: document.pages.map((page) => page.pageNumber),
        pagesBlankOrUnreadable: [],
        truncated: false,
        lastPageCompleted: document.pages.length,
      },
    };
  });
  return { pages, extractions };
}

type WireCall = { id: string; name: string; arguments: string };

function scriptedTurn(pages: PageDocument[], extractions: DocExtraction[]) {
  const submissions: string[] = [];
  const knownRoles = new Set<string>();
  const knownFields = new Set<string>();
  const knownReads = new Map<string, { page: number }>();
  let modelCalls = 0;
  let firstCallId = "";
  const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
    modelCalls += 1;
    if (modelCalls > 80) throw new Error("turn cap");
    const body = JSON.parse(String(init?.body)) as { messages?: { role?: string; content?: string | null }[] };
    const messages = body.messages ?? [];
    const content = messages.map((message) => message.content ?? "").join("\n");
    const windowId = content.split("\n")[0]?.replace("WINDOW ", "") ?? "";
    const questions = (content.split("\n").find((line) => line.startsWith("QUESTIONS ")) ?? "").replace("QUESTIONS ", "").split(" ").filter((id) => id !== "");
    for (const line of content.split("\n")) {
      try {
        const parsed = JSON.parse(line) as Record<string, unknown>;
        if (parsed.kind === "search" || parsed.kind === "pages") {
          expect(JSON.stringify(parsed)).not.toMatch(/"(?:text|snippet|quote|pageText|excerpt)"/);
        }
        if (parsed.kind === "pages" && typeof parsed.documentId === "string" && Array.isArray(parsed.pages)) {
          const page = parsed.pages.find((item) => item && typeof item === "object" && typeof (item as { page?: unknown }).page === "number") as { page?: number } | undefined;
          if (page && typeof page.page === "number") knownReads.set(parsed.documentId, { page: page.page });
        }
        if (parsed.ok !== false && parsed.kind === "document_role" && typeof parsed.documentId === "string") knownRoles.add(parsed.documentId);
        if (parsed.ok !== false && parsed.kind === "field" && typeof parsed.extractionFactId === "string") knownFields.add(parsed.extractionFactId);
      } catch {
        // The window context is not all JSON.
      }
    }
    const calls: WireCall[] = [];
    const push = (name: string, args: Record<string, unknown>) => {
      const argumentsText = JSON.stringify(args);
      const key = `${windowId}\n${name}\n${argumentsText}`;
      if (submissions.includes(key) || calls.some((call) => call.name === name && call.arguments === argumentsText) || calls.length >= 24) return;
      calls.push({ id: callId(name, windowId, submissions.length + calls.length), name, arguments: argumentsText });
    };
    push("search_case", { query: "record" });
    if (modelCalls === 1) {
      push("propose_relationship", {
        documentId: "01",
        extractionFactId: "missing-fact",
        relationshipId: "relationship:not-a-fact",
        fromInstanceId: "a",
        toInstanceId: "b",
      });
    }
    for (const questionId of questions) {
      const answer = JSON.stringify({ questionId, audience: "all", factIds: [], uncertainty: "The saved record does not settle this." });
      if (submissions.some((row) => row === `${windowId}\npropose_answer\n${answer}`) || content.includes(`"questionId":"${questionId}"`)) continue;
      push("propose_answer", { questionId, audience: "all", factIds: [], uncertainty: "The saved record does not settle this." });
    }
    if (content.includes("last open window")) {
      for (const document of pages) {
        if (knownRoles.has(document.documentId)) continue;
        const read = knownReads.get(document.documentId);
        const stored = read ? document.pages.find((page) => page.pageNumber === read.page)?.text : undefined;
        const line = stored?.split(/\n/).map((item) => item.trim()).find((item) => item.length >= 20 && item.length <= 180) ?? null;
        if (!read || !line) {
          push("read_pages", { documentId: document.documentId, startPage: 1, endPage: 1 });
          continue;
        }
        push("propose_document_role", { documentId: document.documentId, role: "SUPPORTING", page: read.page, quote: line });
      }
      for (const row of MAPPED) {
        const document = pages.find((item) => item.fileName === row.file);
        if (!document || knownFields.has(row.id) || !extractions.some((extraction) => extraction.facts.some((fact) => fact.id === row.id))) continue;
        push("propose_field", {
          documentId: document.documentId,
          extractionFactId: row.id,
          entityId: row.entityId,
          instanceId: row.instanceId,
          fieldId: row.fieldId,
          valueType: row.valueType,
          value: row.written,
        });
      }
      if (knownFields.size > 0) {
        push("propose_answer", { questionId: "question:customer:L1", audience: "customer", factIds: ["F-iep-type"] });
        push("propose_answer", { questionId: "question:professional:L1", audience: "professional", factIds: ["F-speech"] });
      }
      if (pages.every((document) => knownRoles.has(document.documentId)) && knownFields.size > 0 || content.includes("completion checks are done")) {
        push("finish_investigation", { ready: true });
      }
    }
    if (!firstCallId && calls[0]) firstCallId = calls[0].id;
    for (const call of calls) submissions.push(`${windowId}\n${call.name}\n${call.arguments}`);
    const promptTokens = modelCalls === 1 ? STUDY_RESOURCE_ALLOWANCE.inputTokens : 30;
    return new Response(JSON.stringify({
      contract_version: STUDY_AGENT_TURN_CONTRACT_VERSION,
      model_alias: "heavy_lifter",
      resolved_model: "stub",
      message: {
        content: null,
        tool_calls: calls.map((call) => ({ id: call.id, name: call.name, arguments: call.arguments })),
      },
      usage: { prompt_tokens: promptTokens, completion_tokens: modelCalls === 1 ? 20 : 30, total_tokens: promptTokens + 30 },
      latency_ms: 1,
      finish_reason: "tool_calls",
    }), { status: 200 });
  });
  return {
    fetchFn,
    calls: () => modelCalls,
    firstCallId: () => firstCallId,
  };
}

describe("investigation resource authorization workflow", () => {
  it("executes, pauses, authorizes, resumes, validates, and accepts", async () => {
    clearPipelineThroughputCacheForTests();
    const { pages, extractions } = mayaCorpus();
    for (const document of pages) {
      expect(document.pages.map((page) => page.pageNumber)).toEqual(document.pages.map((_, index) => index + 1));
    }
    let status = "CANONICALIZING";
    let leased = false;
    let revisionId = "previous-revision";
    let failure: Record<string, unknown> | null = null;
    const stageOutputs: {
      domainPack?: { engine?: string; investigationWindows?: InvestigationWindowProgress };
      canonicalStudy?: { questionOrder?: string[] };
    } = { domainPack: { engine: PACK_GUIDED_STUDY_ENGINE_ID } };
    const dispatches: string[] = [];
    const calls: string[] = [];
    let accepted: { investigation?: { questionOrder?: string[] } } | null = null;
    const documents = pages.map((document) => ({
      sourceDocumentId: document.documentId,
      fileName: document.fileName,
      mimeType: "application/pdf",
      sha256: document.fileSha,
      readId: "99999999-9999-4999-8999-999999999999",
      readStatus: "SUCCEEDED",
      readFingerprint: `fp-${document.documentId.slice(0, 8)}`,
      pageSetDigest: document.pageSetDigest,
      totalPhysicalPages: document.pages.length,
      verifiedPageCount: document.pages.length,
      missingPageNumbers: [],
      emptyPageNumbers: [],
      createdAt: "2026-11-01T10:00:00.000Z",
    }));
    const snapshot = {
      documents,
      excluded: [],
      coverageComplete: true,
    };
    const script = scriptedTurn(pages, extractions);
    const service = {
      rpc: vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
        calls.push(fn);
        if (fn === "claim_processing_run") {
          if (leased || status === "FAILED" || status === "SUCCEEDED") {
            return { data: { claimed: false, processingRun: runJson(status, { preparationMode: "REBUILD", snapshotFrozen: true }) }, error: null };
          }
          leased = true;
          return { data: { claimed: true, processingRun: runJson(status, { preparationMode: "REBUILD", snapshotFrozen: true }) }, error: null };
        }
        if (fn === "get_study_preparation_inputs") {
          return {
            data: {
              processingRun: runJson(status, { preparationMode: "REBUILD", snapshotFrozen: true, hiveId: HIVE_ID }),
              sourceSnapshot: snapshot,
              sourceSnapshotDigest: `sha256:${"c".repeat(64)}`,
              intentSnapshotDigest: `sha256:${"d".repeat(64)}`,
              coverageDigest: `sha256:${"e".repeat(64)}`,
              snapshotCurrent: true,
              stageOutputs,
              intents: [{ id: INTENTS[0]!.id, intentText: INTENT, audience: null }],
            },
            error: null,
          };
        }
        if (fn === "get_doc_extractions_for_run") {
          return {
            data: {
              extractions: extractions.map((extraction) => ({
                sourceDocumentId: extraction.documentId,
                contentDigest: pages.find((document) => document.documentId === extraction.documentId)?.pageSetDigest,
                extraction,
              })),
            },
            error: null,
          };
        }
        if (fn === "get_study_source_pages") return { data: { snapshotCurrent: true, pages: [] }, error: null };
        if (fn === "list_document_pages") {
          const document = pages.find((item) => item.documentId === args.p_source_document_id);
          if (!document) return { data: { found: false, pages: [] }, error: null };
          return {
            data: {
              found: true,
              source_document_id: document.documentId,
              hive_id: HIVE_ID,
              source_sha256: document.fileSha,
              read_fingerprint: `fp-${document.documentId.slice(0, 8)}`,
              page_set_digest: document.pageSetDigest,
              read_status: "SUCCEEDED",
              total_physical_pages: document.pages.length,
              pages: document.pages.map((page) => ({
                page_number: page.pageNumber,
                page_count: document.pages.length,
                page_text: page.text,
                page_text_sha256: computeSha256Digest(page.text),
                page_byte_length: Buffer.byteLength(page.text, "utf8"),
                source_document_id: document.documentId,
                hive_id: HIVE_ID,
                source_sha256: document.fileSha,
                read_fingerprint: `fp-${document.documentId.slice(0, 8)}`,
                page_set_digest: document.pageSetDigest,
              })),
            },
            error: null,
          };
        }
        if (fn === "transition_processing_run") {
          if (args.p_from_status !== status) {
            return { data: { applied: false, processingRun: runJson(status, { preparationMode: "REBUILD" }) }, error: null };
          }
          const details = (args.p_details ?? {}) as { stage_outputs?: Record<string, unknown> };
          Object.assign(stageOutputs, details.stage_outputs ?? {});
          status = String(args.p_to_status);
          if (status === "FAILED") failure = details;
          leased = false;
          return { data: { applied: true, processingRun: runJson(status, { preparationMode: "REBUILD" }) }, error: null };
        }
        if (fn === "patch_processing_run_workflow_state") {
          if (args.p_expected_status !== status) return { data: { applied: false }, error: null };
          const patch = (args.p_patch as { domainPack?: typeof stageOutputs.domainPack }).domainPack;
          if (patch) stageOutputs.domainPack = patch;
          return { data: { applied: true }, error: null };
        }
        if (fn === "release_processing_run") {
          leased = false;
          return { data: { released: true }, error: null };
        }
        if (fn === "accept_study_revision") {
          accepted = args.p_revision as { investigation?: { questionOrder?: string[] } };
          revisionId = "next-revision";
          status = "SUCCEEDED";
          leased = false;
          return { data: { created: true, processingRun: runJson("SUCCEEDED", { preparationMode: "REBUILD" }), reportRuns: [] }, error: null };
        }
        if (fn === "get_hive") return { data: { id: HIVE_ID, isOwner: true }, error: null };
        return { data: null, error: null };
      }),
    };
    const deps = {
      client: service,
      planner: {
        getConfig: () => ({ baseUrl: "https://planner.test", serviceToken: "token", timeoutMs: 1000 }),
        fetchFn: script.fetchFn as unknown as typeof fetch,
      },
      dispatch: vi.fn(async (item: { kind: string; id: string }) => {
        dispatches.push(`${item.kind}:${item.id}`);
      }),
      packsCwd: ROOT,
      now: () => new Date("2026-11-28T12:00:00.000Z"),
      invocationStartedAt: Date.now(),
    } as unknown as AnalysisWorkflowDeps;

    const paused = await processAnalysisRun(deps, RUN_ID);
    expect(failure, JSON.stringify(failure)).toBeNull();
    expect(paused).toBe("CANONICALIZING");
    expect(script.calls()).toBe(1);
    expect(dispatches).toEqual([]);
    expect(revisionId).toBe("previous-revision");
    expect(calls).not.toContain("accept_study_revision");
    const held = stageOutputs.domainPack?.investigationWindows;
    expect(held?.awaitingResourceAuthorization).toBe(true);
    expect(held?.resourceGrants ?? []).toHaveLength(0);
    expect(stageOutputs.domainPack?.engine).toBe(PACK_GUIDED_STUDY_ENGINE_ID);
    const spent = held?.windows.reduce((sum, window) => sum + window.inputTokens, 0) ?? 0;
    expect(spent).toBe(STUDY_RESOURCE_ALLOWANCE.inputTokens);

    const granted = await authorizeInvestigationResourceGrant({
      userClient: service,
      serviceClient: service,
      hiveId: HIVE_ID,
      rawBody: grantBody(REQUEST_ID, FULL_GRANT),
      correlationId: "corr-workflow-grant",
    });
    expect(granted.resumed).toBe(true);
    expect(stageOutputs.domainPack?.engine).toBe(PACK_GUIDED_STUDY_ENGINE_ID);
    expect(stageOutputs.domainPack?.investigationWindows?.resourceGrants).toHaveLength(1);
    expect(stageOutputs.domainPack?.investigationWindows?.awaitingResourceAuthorization).toBe(false);
    expect(calls.filter((call) => call === "accept_study_revision")).toHaveLength(0);

    let resumed = status;
    for (let invocation = 0; invocation < 12 && resumed === "CANONICALIZING"; invocation += 1) {
      const callsBefore = script.calls();
      resumed = (await processAnalysisRun(deps, RUN_ID)) ?? status;
      expect(stageOutputs.domainPack?.investigationWindows?.awaitingResourceAuthorization, JSON.stringify(failure)).not.toBe(true);
      expect(script.calls()).toBeGreaterThan(callsBefore);
      if (failure) break;
    }
    if (resumed === "ACCEPTING_STUDY") resumed = (await processAnalysisRun(deps, RUN_ID)) ?? status;
    expect(failure, JSON.stringify(failure)).toBeNull();
    expect(resumed).toBe("SUCCEEDED");
    expect(revisionId).toBe("next-revision");
    expect(calls.filter((call) => call === "accept_study_revision")).toHaveLength(1);
    expect(accepted?.investigation?.questionOrder).toEqual(expect.arrayContaining(["pack-version:0.5.7"]));
    expect(accepted?.investigation?.questionOrder?.some((item) => item === "pack-version:0.5.0")).toBe(false);
    expect(stageOutputs.domainPack?.engine).toBe(PACK_GUIDED_STUDY_ENGINE_ID);
    const replay = (stageOutputs.domainPack?.investigationWindows?.windows ?? []).flatMap((window) => window.replay.map((call) => call.id));
    expect(replay.length).toBeGreaterThan(0);
    expect(new Set(replay).size).toBe(replay.length);
    expect(replay).toContain(script.firstCallId());
    expect(script.calls()).toBeGreaterThan(1);
  }, 120_000);
});
