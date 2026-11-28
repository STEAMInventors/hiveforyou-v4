/**
 * Pack-guided window policy with a scripted planner and a synthetic record.
 * No live model call. The scheduler does not branch on a fixture name.
 */
import { describe, expect, it } from "vitest";
import {
  STUDY_AGENT_BUDGET,
  type DocExtraction,
  type ExtractionFact,
} from "@hiveforyou/contracts";
import { computeSha256Digest } from "@hiveforyou/contracts/document-read";
import {
  compileEffectiveDomainPack,
  compileInvestigationPrompt,
  specifyCaseInvestigation,
  verifyExtractionEvidence,
} from "@hiveforyou/contracts/study-engine";
import {
  INVESTIGATION_AGENT_TOOL_NAMES,
  prepareInvestigationStudy,
  type InvestigationWindowProgress,
} from "@hiveforyou/contracts/investigation";
import { PACK_GUIDED_STUDY_ENGINE_ID } from "./pack-guided-selection";
import { loadPromptCatalog } from "@/server/study-preparation/prompt-catalog";
import { runInvestigationWindows } from "./investigation-window-runner";

const DOC = "doc-1";
const OTHER = "doc-2";
const PAGE = "Name: North. Started 2024-01-02. Other name: South. North authorizes the review of South.";

function source(questions: boolean) {
  return {
    schema: "hive.domain-pack-source/1" as const,
    identity: { packId: "example-review", version: "1.0.0", title: "Example review" },
    ownership: { scope: "PRO" as const, ownerId: "pro-1", authoredBy: "pro-1" },
    applicability: { jurisdiction: "unspecified", verification: "UNVERIFIED" as const },
    definitions: [
      {
        id: "entity:item", kind: "entity" as const, label: "Item",
        fields: [{ id: "label", valueType: "TEXT" as const }, { id: "name", valueType: "TEXT" as const }],
      },
      {
        id: "entity:other", kind: "entity" as const, label: "Other",
        fields: [{ id: "name", valueType: "TEXT" as const }],
      },
      {
        id: "relationship:item-other", kind: "relationship" as const, label: "Item to other",
        fromEntityId: "entity:item", toEntityId: "entity:other", evidenceRequired: true,
      },
      {
        id: "document:record", kind: "document" as const, label: "Record", aliases: ["record"],
        appliesWhen: { op: "REVIEW_REQUIRED" as const }, settlesCheckIds: [],
      },
      {
        id: "check:review", kind: "check" as const, label: "Needs a person",
        criterion: { op: "REVIEW_REQUIRED" as const },
      },
      { id: "term:word", kind: "term" as const, label: "Word", meaning: "A defined word." },
      ...(questions
        ? [
            {
              id: "question:one", kind: "question" as const, label: "One", audience: "customer" as const,
              text: "What is written?", appliesWhen: { op: "REVIEW_REQUIRED" as const },
            },
            {
              id: "question:two", kind: "question" as const, label: "Two", audience: "customer" as const,
              text: "What is missing?", appliesWhen: { op: "REVIEW_REQUIRED" as const },
            },
          ]
        : []),
    ],
    changes: [],
    review: { status: "DRAFT" as const },
  };
}

function world(questions = false) {
  const drafted = source(questions);
  const prepared = prepareInvestigationStudy({
    packSource: drafted,
    artifacts: {
      ontology: {
        schema: "hive.domain-ontology-spec/1",
        packRef: { packId: drafted.identity.packId, version: drafted.identity.version },
        entities: [
          {
            id: "entity:item", factClass: "RECORD",
            fields: [{ id: "label", valueType: "TEXT" }, { id: "name", valueType: "TEXT" }],
            ruleIds: [], documentKinds: ["document:record"], identityKeys: ["label"], instanceBoundary: "One record.",
          },
          {
            id: "entity:other", factClass: "RECORD",
            fields: [{ id: "name", valueType: "TEXT" }],
            ruleIds: [], documentKinds: [], identityKeys: ["name"],
          },
        ],
        relationships: [{
          id: "relationship:item-other", fromEntityId: "entity:item", toEntityId: "entity:other",
          evidenceForLink: "The records name one another.", cardinality: "many",
        }],
        documents: [{
          id: "document:record", entities: ["entity:item"], checksSupported: ["check:review"],
          requirementBasis: "PROFESSIONALLY_RECOMMENDED",
        }],
        calculations: [],
      },
      authorityRegister: {
        schema: "hive.domain-authority-register/1",
        authorities: [], definitionAuthorityMap: {}, authorityRoles: {},
        structuralDefinitions: { "term:word": "STRUCTURAL - persona/report/intake definition; makes no domain claim." },
        unusedAuthorityDisposition: {},
      },
      conflictPatterns: { schema: "hive.domain-conflict-pattern-spec/1", dp1Supported: false, patterns: [] },
      stateOverlays: { schema: "hive.domain-state-overlay-spec/1", dp1Supported: false, overlays: [] },
      factClasses: { schema: "hive.domain-fact-class-spec/1", dp1Supported: false, classes: ["RECORD"] },
      workflowCoverage: { schema: "hive.domain-workflow-coverage-spec/1", dp1Supported: false, rows: [] },
      unsupportedOperators: {
        schema: "hive.domain-unsupported-operator-spec/1", dp1Supported: false,
        operators: [{ id: "EVERY", status: "UNSUPPORTED", dp1Predicate: false }],
      },
    },
  });
  if (!prepared.ok) throw new Error(prepared.code);
  const effective = compileEffectiveDomainPack({ base: prepared.prepared.pack });
  if (!effective.ok) throw new Error("effective pack");
  const specification = specifyCaseInvestigation({
    pack: effective.value,
    hiveId: "11111111-1111-4111-8111-111111111111",
    attributes: [],
  });
  if (!specification.ok) throw new Error("specification");
  return { prepared: prepared.prepared, effective: effective.value, specification: specification.value };
}

function fact(id: string, written: string, quote: string): ExtractionFact {
  return {
    id, modelId: id, category: "record", subject: "record", attribute: "value",
    value: written, valueAsWritten: written, unit: null, per: null,
    timeframe: { from: null, to: null, asWritten: null }, modality: "stated",
    attributedTo: null, aboutPersonRef: null, tableContext: null,
    evidence: [{ page: 1, printedPageLabel: null, quote }], confidence: "high",
  };
}

function extraction(documentId: string, facts: ExtractionFact[], text: string): DocExtraction {
  return {
    schema: "hive.doc-extraction/1",
    documentId,
    fileName: documentId + ".txt",
    pageRange: null,
    document: {
      titleAsPrinted: "Record",
      documentType: "record",
      domain: { label: "review", confidence: null },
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
    coverage: { pageCount: 1, pagesRead: [1], pagesBlankOrUnreadable: [], truncated: false, lastPageCompleted: 1 },
  };
}

function corpus() {
  return {
    pages: [
      { documentId: DOC, pages: [{ pageNumber: 1, text: PAGE }] },
      { documentId: OTHER, pages: [{ pageNumber: 1, text: "Second record cover." }] },
    ],
    extractions: [
      extraction(DOC, [
        fact("F-label", "North", "Name: North."),
        fact("F-name", "South", "Other name: South."),
      ], PAGE),
      extraction(OTHER, [], "Second record cover."),
    ],
  };
}

function obligation(questionIds: string[]) {
  return {
    obligationId: "obligation:review",
    objectiveId: "objective:review",
    personaId: "persona:reviewer",
    audience: "customer" as const,
    role: "INVESTIGATE" as const,
    window: "window:review",
    description: "Review the record",
    appliesWhen: { op: "REVIEW_REQUIRED" as const },
    applicability: "REVIEW_REQUIRED" as const,
    questionIds,
    relatedQuestionIds: [],
    definitionIds: questionIds.length > 0 ? ["term:word", "check:review"] : [],
    linkedTaskIds: [],
    documentIds: ["document:record"],
    evidenceKind: "REVIEW_REQUIRED" as const,
    evidenceStatement: "The record is present.",
    reportId: null,
    reportSectionIds: [],
    dependsOn: [],
    branches: [],
  };
}

function planner() {
  return { getConfig: () => ({ baseUrl: "http://127.0.0.1", serviceToken: "test", timeoutMs: 1000 }) };
}

function verifiedEvidence() {
  const documentId = "aaaaaaaa-aaaa-4aaa-8aaa-000000000001";
  const text = "Name: North. Started 2024-01-02. Other name: South.";
  const result = verifyExtractionEvidence({
    extractions: [extraction(documentId, [fact("F-label", "North", "Name: North.")], text)],
    pages: [{ documentId, pageNumber: 1, text, sourcePageDigest: computeSha256Digest(text) }],
  });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

describe("investigation window policy", () => {
  it("completes across invocations after the former study round ceiling", async () => {
    const { prepared, effective, specification } = world(false);
    const { pages, extractions } = corpus();
    const prompt = loadPromptCatalog().investigationV2;
    const plan = { ...prepared.plan, obligations: [obligation([])] };
    let now = 0;
    let turn = 0;
    const turnMs = 25_000;
    const callsPerInvocation = 8;
    let saved: InvestigationWindowProgress | null = null;
    let pausedEngine = "";
    let sawPrevious = false;
    let sawLedger = false;
    let finished: Awaited<ReturnType<typeof runInvestigationWindows>> | null = null;
    for (let invocation = 0; invocation < 8 && !finished?.ok; invocation += 1) {
      const started = now;
      const result = await runInvestigationWindows({
        planner: planner(),
        prompt,
        runId: "run-policy",
        hiveId: "11111111-1111-4111-8111-111111111111",
        correlationId: "corr-policy",
        intent: "Review the written record",
        pack: prepared.pack,
        effective,
        specification,
        evidence: { index: { digest: "b".repeat(64) } },
        plan,
        extractions,
        pages,
        authorizedPages: [],
        saved,
        deadline: started + callsPerInvocation * turnMs + 5_000,
        clock: () => now,
        callTurn: (async (_deps: unknown, request: { request: { messages: { role: string; content?: string | null; tool_calls?: unknown }[] } }) => {
          now += turnMs;
          turn += 1;
          const content = String(request.request.messages[0]?.content ?? "");
          expect(request.request.messages.every((message) => message.role === "user" && message.tool_calls === undefined)).toBe(true);
          if (content.includes("FACTS ")) sawLedger = true;
          if (content.includes("\"kind\":\"conflict\"") || content.includes("\"kind\":\"field\"")) sawPrevious = true;
          const calls = turn === 1
            ? [
                { id: "read-1", name: "read_pages", arguments: JSON.stringify({ documentId: DOC, startPage: 1, endPage: 1 }) },
                { id: "field-label", name: "propose_field", arguments: JSON.stringify({
                  documentId: DOC, extractionFactId: "F-label", entityId: "entity:item", instanceId: "north",
                  fieldId: "label", valueType: "TEXT", value: "North",
                }) },
                { id: "field-name", name: "propose_field", arguments: JSON.stringify({
                  documentId: DOC, extractionFactId: "F-name", entityId: "entity:other", instanceId: "south",
                  fieldId: "name", valueType: "TEXT", value: "South",
                }) },
              ]
            : turn <= STUDY_AGENT_BUDGET.maxRounds + 1
              ? [{
                  id: `conflict-${turn}`,
                  name: "propose_conflict",
                  arguments: JSON.stringify({ statement: `The records differ at step ${turn}.`, factIds: ["F-label", "F-name"] }),
                }]
              : [
                  { id: "role-1", name: "propose_document_role", arguments: JSON.stringify({ documentId: DOC, role: "SUPPORTING", page: 1, quote: "Name: North." }) },
                  { id: "role-2", name: "propose_document_role", arguments: JSON.stringify({ documentId: OTHER, role: "SUPPORTING", page: 1, quote: "Second record cover." }) },
                  { id: "answer-intent", name: "propose_answer", arguments: JSON.stringify({ questionId: "intent:1", audience: "all", factIds: [], uncertainty: "The record does not settle this." }) },
                  { id: "finish-1", name: "finish_investigation", arguments: JSON.stringify({ ready: true }) },
                ];
          return {
            content: null,
            toolCalls: calls,
            modelAlias: "heavy_lifter",
            resolvedModel: "stub",
            usage: { promptTokens: 20, completionTokens: 20, totalTokens: 40 },
            latencyMs: 1,
            finishReason: "tool_calls",
            roundTripMs: 1,
          };
        }) as never,
      });
      if (!result.ok) {
        saved = result.progress;
        expect(result.resumable).toBe(true);
        expect(result.error.diagnosticReason).toBe("investigation_resource_paused");
        expect(result.error.diagnosticField).toContain(PACK_GUIDED_STUDY_ENGINE_ID);
        pausedEngine = result.error.diagnosticField ?? "";
        const rounds = result.progress.windows.reduce((sum, window) => sum + window.roundsUsed, 0);
        expect(rounds).toBeLessThanOrEqual(STUDY_AGENT_BUDGET.maxRounds + 8);
      } else {
        finished = result;
      }
    }
    expect(pausedEngine).toContain("hive.pack-guided-study/1");
    expect(sawLedger).toBe(true);
    expect(sawPrevious).toBe(true);
    expect(finished?.ok).toBe(true);
    if (!finished?.ok) return;
    const rounds = finished.progress.windows.reduce((sum, window) => sum + window.roundsUsed, 0);
    expect(rounds).toBeGreaterThan(STUDY_AGENT_BUDGET.maxRounds);
    expect(finished.progress.windows.some((window) => window.replay.length > 0)).toBe(true);
    const replayIds = finished.progress.windows.flatMap((window) => window.replay.map((call) => call.id));
    expect(new Set(replayIds).size).toBe(replayIds.length);
    expect(finished.proposal.schema).toBe("hive.field-mapping-proposal/1");
  });

  it("does not treat an answered question as progress", async () => {
    const { prepared, effective, specification } = world(false);
    const { pages, extractions } = corpus();
    const prompt = loadPromptCatalog().investigationV2;
    const plan = { ...prepared.plan, obligations: [obligation([])] };
    let now = 0;
    const result = await runInvestigationWindows({
      planner: planner(),
      prompt,
      runId: "run-stall",
      hiveId: "11111111-1111-4111-8111-111111111111",
      correlationId: "corr-stall",
      intent: "What is written in this record?",
      pack: prepared.pack,
      effective,
      specification,
      evidence: { index: { digest: "b".repeat(64) } },
      plan,
      extractions,
      pages,
      authorizedPages: [],
      deadline: 400_000,
      clock: () => now,
      callTurn: (async () => {
        now += 1_000;
        return {
          content: null,
          toolCalls: [{
            id: `answer-${now}`,
            name: "propose_answer",
            arguments: JSON.stringify({ questionId: "intent:1", audience: "customer", factIds: [], uncertainty: "The record does not settle this." }),
          }],
          modelAlias: "heavy_lifter",
          resolvedModel: "stub",
          usage: { promptTokens: 10, completionTokens: 10, totalTokens: 20 },
          latencyMs: 1,
          finishReason: "tool_calls",
          roundTripMs: 1,
        };
      }) as never,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.resumable).toBe(false);
    expect(result.error.diagnosticReason).toBe("investigation_incomplete");
    const stalled = result.progress.windows.find((window) => window.windowId === "window:review");
    expect(stalled?.status).toBe("blocked");
    expect(stalled?.noProgressTurns).toBe(STUDY_AGENT_BUDGET.maxNoProgressTurns);
    expect(stalled?.answeredQuestionIds).toEqual([]);
  });

  it("subdivides a window that exceeds the request limit before a capacity failure", async () => {
    const { prepared, effective, specification } = world(true);
    const evidence = verifiedEvidence();
    const scope = {
      questionIds: [] as string[],
      toolNames: [...INVESTIGATION_AGENT_TOOL_NAMES],
      missingDocumentIds: [] as string[],
      evidenceDocumentIds: [] as string[],
    };
    const compileScope = (definitionIds: string[]) => compileInvestigationPrompt({
      pack: effective,
      specification,
      evidence,
      intent: "Review the written record",
      disclosure: { decision: "WITHHELD" },
      factValues: [],
      authorizedPages: [],
      limits: { maxRequestBytes: 1_000_000, maxInputTokens: 900_000 },
      windowScope: { ...scope, definitionIds, evidenceDocumentIds: [DOC, OTHER].sort() },
    });
    const check = compileScope(["check:review"]);
    const question = compileScope(["question:one"]);
    const both = compileScope(["check:review", "question:one"]);
    if (!check.ok || !question.ok || !both.ok) throw new Error(JSON.stringify({ check, question, both }));
    const larger = Math.max(check.value.requestBytes, question.value.requestBytes);
    const limit = larger + 1;
    expect(both.value.requestBytes).toBeGreaterThan(limit);
    const { pages, extractions } = corpus();
    const prompt = loadPromptCatalog().investigationV2;
    const wide = {
      ...obligation([]),
      definitionIds: ["check:review", "question:one"],
    };
    let now = 0;
    const result = await runInvestigationWindows({
      planner: planner(),
      prompt,
      runId: "run-split",
      hiveId: "11111111-1111-4111-8111-111111111111",
      correlationId: "corr-split",
      intent: "Review the written record",
      pack: prepared.pack,
      effective,
      specification,
      evidence,
      plan: { ...prepared.plan, obligations: [wide] },
      extractions,
      pages,
      authorizedPages: [],
      deadline: 30_000,
      clock: () => now,
      capacityLimits: { maxRequestBytes: limit, maxInputTokens: 900_000 },
      callTurn: (async () => {
        now += 25_000;
        return {
          content: null,
          toolCalls: [{ id: `search-${now}`, name: "search_case", arguments: JSON.stringify({ query: "North" }) }],
          modelAlias: "heavy_lifter",
          resolvedModel: "stub",
          usage: { promptTokens: 10, completionTokens: 10, totalTokens: 20 },
          latencyMs: 1,
          finishReason: "tool_calls",
          roundTripMs: 1,
        };
      }) as never,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.diagnosticReason).not.toBe("investigation_capacity");
    expect(result.progress.windows.filter((window) => window.windowId.startsWith("window:review")).length).toBeGreaterThan(1);
  });

  it("pauses when the cumulative allowance is exhausted and continues only after an explicit grant", async () => {
    const { prepared, effective, specification } = world(false);
    const { pages, extractions } = corpus();
    const prompt = loadPromptCatalog().investigationV2;
    const plan = { ...prepared.plan, obligations: [obligation([])] };
    const published: InvestigationWindowProgress[] = [];
    let calls = 0;
    const run = (saved: InvestigationWindowProgress | null, resourceAuthorization?: unknown) => runInvestigationWindows({
      planner: planner(),
      prompt,
      runId: "run-spend",
      hiveId: "11111111-1111-4111-8111-111111111111",
      correlationId: "corr-spend",
      intent: "Review the written record",
      pack: prepared.pack,
      effective,
      specification,
      evidence: { index: { digest: "b".repeat(64) } },
      plan,
      extractions,
      pages,
      authorizedPages: [],
      saved,
      deadline: 400_000,
      clock: () => 0,
      resourceAuthorization,
      onProgress: async (progress) => {
        published.push(progress);
      },
      callTurn: (async () => {
        calls += 1;
        return {
          content: null,
          toolCalls: [{ id: `search-${calls}`, name: "search_case", arguments: JSON.stringify({ query: "North" }) }],
          modelAlias: "heavy_lifter",
          resolvedModel: "stub",
          usage: { promptTokens: STUDY_AGENT_BUDGET.maxInputTokens, completionTokens: 20, totalTokens: STUDY_AGENT_BUDGET.maxInputTokens + 20 },
          latencyMs: 1,
          finishReason: "tool_calls",
          roundTripMs: 1,
        };
      }) as never,
    });
    const paused = await run(null);
    expect(calls).toBe(1);
    expect(paused.ok).toBe(false);
    if (paused.ok) return;
    expect(paused.resumable).toBe(false);
    expect(paused.error.retryable).toBe(false);
    expect(paused.error.diagnosticReason).toBe("investigation_resource_authorization");
    expect(paused.progress.schema).toBe("hive.investigation-window-progress/1");
    expect(paused.progress.awaitingResourceAuthorization).toBe(true);
    expect(paused.progress.windows.reduce((sum, window) => sum + window.inputTokens, 0)).toBe(STUDY_AGENT_BUDGET.maxInputTokens);
    expect(published.some((progress) => progress.awaitingResourceAuthorization === true)).toBe(true);

    const again = await run(paused.progress);
    expect(calls).toBe(1);
    expect(again.ok).toBe(false);
    if (again.ok) return;
    expect(again.resumable).toBe(false);
    expect(again.error.diagnosticReason).toBe("investigation_resource_authorization");
    expect(again.progress.zeroTurnPauses ?? 0).toBe(0);

    const oversized = await run(again.progress, {
      inputTokens: STUDY_AGENT_BUDGET.maxInputTokens + 1,
      outputTokens: STUDY_AGENT_BUDGET.maxOutputTokens,
      estimatedUsdCents: Math.round(STUDY_AGENT_BUDGET.maxEstimatedUsd * 100),
    });
    expect(calls).toBe(1);
    expect(oversized.ok).toBe(false);
    if (oversized.ok) return;
    expect(oversized.error.diagnosticReason).toBe("investigation_resource_authorization");
    expect(oversized.progress.resourceGrants ?? []).toHaveLength(0);

    const tooSmall = await run(oversized.progress, { inputTokens: 1, outputTokens: 0, estimatedUsdCents: 0 });
    expect(calls).toBe(1);
    expect(tooSmall.ok).toBe(false);
    if (tooSmall.ok) return;
    expect(tooSmall.error.diagnosticReason).toBe("investigation_resource_authorization");
    expect(tooSmall.progress.resourceGrants).toHaveLength(1);

    const continued = await run(paused.progress, {
      inputTokens: STUDY_AGENT_BUDGET.maxInputTokens,
      outputTokens: STUDY_AGENT_BUDGET.maxOutputTokens,
      estimatedUsdCents: Math.round(STUDY_AGENT_BUDGET.maxEstimatedUsd * 100),
    });
    expect(calls).toBe(2);
    expect(continued.ok).toBe(false);
    if (continued.ok) return;
    expect(continued.resumable).toBe(false);
    expect(continued.error.diagnosticReason).toBe("investigation_resource_authorization");
    expect(continued.progress.resourceGrants).toHaveLength(1);
    expect(continued.progress.windows.reduce((sum, window) => sum + window.inputTokens, 0)).toBe(STUDY_AGENT_BUDGET.maxInputTokens * 2);

    const afterGrant = await run(continued.progress);
    expect(calls).toBe(2);
    expect(afterGrant.ok).toBe(false);
    if (afterGrant.ok) return;
    expect(afterGrant.error.diagnosticReason).toBe("investigation_resource_authorization");
    expect(afterGrant.progress.schema).toBe("hive.investigation-window-progress/1");
  });

  it("stops handing off when a resource pause records no round", async () => {
    const { prepared, effective, specification } = world(false);
    const { pages, extractions } = corpus();
    const prompt = loadPromptCatalog().investigationV2;
    const plan = { ...prepared.plan, obligations: [obligation([])] };
    let saved: InvestigationWindowProgress | null = null;
    let calls = 0;
    let last: Awaited<ReturnType<typeof runInvestigationWindows>> | null = null;
    for (let invocation = 0; invocation < STUDY_AGENT_BUDGET.maxNoProgressTurns; invocation += 1) {
      last = await runInvestigationWindows({
        planner: planner(),
        prompt,
        runId: "run-empty-pause",
        hiveId: "11111111-1111-4111-8111-111111111111",
        correlationId: "corr-empty-pause",
        intent: "Review the written record",
        pack: prepared.pack,
        effective,
        specification,
        evidence: { index: { digest: "b".repeat(64) } },
        plan,
        extractions,
        pages,
        authorizedPages: [],
        saved,
        deadline: 0,
        clock: () => 0,
        callTurn: (async () => {
          calls += 1;
          throw new Error("model called");
        }) as never,
      });
      expect(last.ok).toBe(false);
      if (last.ok) return;
      if (invocation < STUDY_AGENT_BUDGET.maxNoProgressTurns - 1) {
        expect(last.resumable).toBe(true);
        expect(last.error.diagnosticReason).toBe("investigation_resource_paused");
      }
      saved = last.progress;
    }
    expect(calls).toBe(0);
    expect(last && !last.ok && last.resumable).toBe(false);
    if (!last || last.ok) return;
    expect(last.error.diagnosticReason).toBe("investigation_scheduler_stalled");
    expect(last.progress.zeroTurnPauses).toBe(STUDY_AGENT_BUDGET.maxNoProgressTurns);
    expect(last.progress.awaitingResourceAuthorization).not.toBe(true);
    expect(last.progress.windows.reduce((sum, window) => sum + window.inputTokens, 0)).toBe(0);
  });
});
