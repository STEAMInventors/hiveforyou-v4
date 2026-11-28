/**
 * Pack-guided window policy with a scripted planner and a synthetic record.
 * No live model call. The scheduler does not branch on a fixture name.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  STUDY_AGENT_BUDGET,
  type DocExtraction,
  type ExtractionFact,
} from "@hiveforyou/contracts";
import {
  acceptCanonicalInvestigation,
  runInvestigationStudyEngine,
} from "@hiveforyou/contracts/investigation";
import { computeSha256Digest } from "@hiveforyou/contracts/document-read";
import {
  compileEffectiveDomainPack,
  compileInvestigationPrompt,
  specifyCaseInvestigation,
  verifyExtractionEvidence,
} from "@hiveforyou/contracts/study-engine";
import {
  DOMAIN_INVESTIGATION_PROMPT_V2_ID,
  INVESTIGATION_AGENT_TOOL_NAMES,
  planInvestigationWindows,
  presentDocumentKindIds,
  prepareInvestigationStudy,
  startWindowProgress,
  type InvestigationWindowProgress,
} from "@hiveforyou/contracts/investigation";
import { PACK_GUIDED_STUDY_ENGINE_ID } from "./pack-guided-selection";
import { loadPromptCatalog } from "@/server/study-preparation/prompt-catalog";
import { investigationToolResultLeaksRecordText, runInvestigationWindows } from "./investigation-window-runner";
import { scriptWithheldInvestigationTurn } from "./withheld-investigation-script";

const DOC = "doc-1";
const OTHER = "doc-2";
const PAGE = "Name: North. Started 2024-01-02. Other name: South. North authorizes the review of South.";

function source(questions: boolean, third = false) {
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
            ...(third
              ? [{
                  id: "question:three", kind: "question" as const, label: "Three", audience: "professional" as const,
                  text: "What else is written?", appliesWhen: { op: "REVIEW_REQUIRED" as const },
                }]
              : []),
          ]
        : []),
    ],
    changes: [],
    review: { status: "DRAFT" as const },
  };
}

function world(questions = false, third = false, competing = false) {
  const drafted = source(questions, third);
  if (competing) {
    const entity = drafted.definitions.find((item) => item.kind === "entity" && item.id === "entity:item");
    if (entity && entity.kind === "entity") {
      entity.fields = [
        ...entity.fields,
        { id: "serviceStart", valueType: "DATE" },
        { id: "serviceEnd", valueType: "DATE" },
      ];
    }
  }
  const itemFields = [
    { id: "label", valueType: "TEXT" },
    { id: "name", valueType: "TEXT" },
    ...(competing ? [{ id: "serviceStart", valueType: "DATE" as const }, { id: "serviceEnd", valueType: "DATE" as const }] : []),
  ];
  const prepared = prepareInvestigationStudy({
    packSource: drafted,
    artifacts: {
      ontology: {
        schema: "hive.domain-ontology-spec/1",
        packRef: { packId: drafted.identity.packId, version: drafted.identity.version },
        entities: [
          {
            id: "entity:item", factClass: "RECORD",
            fields: itemFields,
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

function fact(
  id: string,
  written: string,
  quote: string,
  labels?: { subject: string; attribute: string; category: string },
): ExtractionFact {
  return {
    id, modelId: id,
    category: labels?.category ?? "record",
    subject: labels?.subject ?? "record",
    attribute: labels?.attribute ?? "value",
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

function obligationOn(window: string, obligationId: string, objectiveId: string, questionIds: string[]) {
  return {
    ...obligation(questionIds),
    obligationId,
    objectiveId,
    window,
    description: objectiveId,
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

function toolResult(calls: { id: string; name: string; arguments: string }[]) {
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
}

function readAndField() {
  return [
    { id: "read-1", name: "read_pages", arguments: JSON.stringify({ documentId: DOC, startPage: 1, endPage: 1 }) },
    { id: "field-label", name: "propose_field", arguments: JSON.stringify({
      documentId: DOC, extractionFactId: "F-label", entityId: "entity:item", instanceId: "north",
      fieldId: "label", valueType: "TEXT", value: "North",
    }) },
  ];
}

function answerCall(id: string, questionId: string, uncertainty?: string) {
  return {
    id,
    name: "propose_answer",
    arguments: JSON.stringify({
      questionId,
      audience: "customer",
      factIds: ["F-label"],
      ...(uncertainty ? { uncertainty } : {}),
    }),
  };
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
    expect(result.progress.windows.some((window) => window.status === "settled" || window.status === "complete")).toBe(false);
  });

  it("blocks a window when every new answer is rejected", async () => {
    const { prepared, effective, specification } = world(false);
    const { pages, extractions } = corpus();
    const prompt = loadPromptCatalog().investigationV2;
    const plan = { ...prepared.plan, obligations: [obligation([])] };
    let now = 0;
    const result = await runInvestigationWindows({
      planner: planner(),
      prompt,
      runId: "run-rejected",
      hiveId: "11111111-1111-4111-8111-111111111111",
      correlationId: "corr-rejected",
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
            id: `rejected-${now}`,
            name: "propose_answer",
            arguments: JSON.stringify({ questionId: "intent:1", audience: "customer", factIds: ["F-missing"] }),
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
    expect(result.error.diagnosticReason).toBe("investigation_incomplete");
    const stalled = result.progress.windows.find((window) => window.windowId === "window:review");
    expect(stalled?.status).toBe("blocked");
    expect(stalled?.noProgressTurns).toBe(STUDY_AGENT_BUDGET.maxNoProgressTurns);
    expect(stalled?.retryTurns).toBe(STUDY_AGENT_BUDGET.maxRetries);
    expect(result.progress.windows.some((window) => window.status === "settled" || window.status === "complete")).toBe(false);
  });

  it("counts each evidence-backed question while the obligation stays open, including after checkpoint replay", async () => {
    const { prepared, effective, specification } = world(true);
    const { pages, extractions } = corpus();
    const prompt = loadPromptCatalog().investigationV2;
    const plan = { ...prepared.plan, obligations: [obligation(["question:one", "question:two"])] };
    const shared = {
      planner: planner(),
      prompt,
      runId: "run-questions",
      hiveId: "11111111-1111-4111-8111-111111111111",
      correlationId: "corr-questions",
      intent: "Review",
      pack: prepared.pack,
      effective,
      specification,
      evidence: verifiedEvidence(),
      plan,
      extractions,
      pages,
      authorizedPages: [] as const,
    };
    let now = 0;
    let turn = 0;
    const firstPrompts: string[] = [];
    const first = await runInvestigationWindows({
      ...shared,
      deadline: 45_000,
      clock: () => now,
      callTurn: (async (_deps: unknown, request: { request: { messages: { content?: string | null }[] } }) => {
        now += 20_000;
        turn += 1;
        firstPrompts.push(String(request.request.messages[0]?.content ?? ""));
        return toolResult(turn === 1 ? readAndField() : [answerCall("answer-q1", "question:one")]);
      }) as never,
    });
    expect(first.ok).toBe(false);
    if (first.ok) return;
    expect(first.resumable).toBe(true);
    expect(first.error.diagnosticReason).toBe("investigation_resource_paused");
    const opened = first.progress.windows.find((window) => window.windowId === "window:review");
    expect(opened?.roundsUsed).toBe(2);
    expect(opened?.noProgressTurns).toBe(0);
    expect(opened?.status).toBe("running");
    expect(firstPrompts[1]).toContain("QUESTIONS question:one question:two");
    expect(firstPrompts[1]).toContain("UNRESOLVED obligation:review");
    expect(opened?.replay.map((call) => call.id)).toEqual(["read-1", "field-label", "answer-q1"]);

    const snapshots: InvestigationWindowProgress[] = [];
    const resumedPrompts: string[] = [];
    let step = 0;
    const second = await runInvestigationWindows({
      ...shared,
      saved: first.progress,
      deadline: now + 400_000,
      clock: () => now,
      onProgress: async (progress) => {
        snapshots.push(progress);
      },
      callTurn: (async (_deps: unknown, request: { request: { messages: { content?: string | null }[] } }) => {
        now += 20_000;
        step += 1;
        resumedPrompts.push(String(request.request.messages[0]?.content ?? ""));
        if (step === 1) return toolResult([answerCall("answer-q1-again", "question:one", "Already recorded.")]);
        if (step === 2) return toolResult([answerCall("answer-q2", "question:two")]);
        return toolResult([answerCall(`answer-q2-${step}`, "question:two", "Repeated.")]);
      }) as never,
    });
    expect(second.ok).toBe(false);
    if (second.ok) return;
    expect(second.error.diagnosticReason).toBe("investigation_incomplete");
    const stalled = second.progress.windows.find((window) => window.windowId === "window:review");
    expect(stalled?.status).toBe("blocked");
    expect(stalled?.noProgressTurns).toBe(STUDY_AGENT_BUDGET.maxNoProgressTurns);
    expect(stalled?.roundsUsed).toBe(8);
    expect(second.progress.windows.some((window) => window.status === "settled" || window.status === "complete")).toBe(false);
    expect(resumedPrompts[0]?.split("\n")[1]).toBe("QUESTIONS question:two");
    expect(resumedPrompts[0]).toContain("UNRESOLVED obligation:review");
    const atRound = (rounds: number) => snapshots
      .map((progress) => progress.windows.find((window) => window.windowId === "window:review"))
      .find((window) => window?.roundsUsed === rounds);
    expect(atRound(3)?.noProgressTurns).toBe(1);
    expect(atRound(3)?.status).toBe("running");
    expect(atRound(4)?.noProgressTurns).toBe(0);
    expect(atRound(4)?.status).toBe("running");
    expect(stalled?.replay.filter((call) => call.id === "answer-q1")).toHaveLength(1);
  });

  it("counts a shared question once across objectives and windows", async () => {
    const { prepared, effective, specification } = world(true, true);
    const { pages, extractions } = corpus();
    const prompt = loadPromptCatalog().investigationV2;
    const plan = {
      ...prepared.plan,
      obligations: [
        obligationOn("window:review", "obligation:alpha", "objective:alpha", ["question:one", "question:two"]),
        obligationOn("window:follow", "obligation:beta", "objective:beta", ["question:one", "question:three"]),
      ],
    };
    let now = 0;
    let turn = 0;
    const prompts: string[] = [];
    const result = await runInvestigationWindows({
      planner: planner(),
      prompt,
      runId: "run-shared",
      hiveId: "11111111-1111-4111-8111-111111111111",
      correlationId: "corr-shared",
      intent: "Review",
      pack: prepared.pack,
      effective,
      specification,
      evidence: verifiedEvidence(),
      plan,
      extractions,
      pages,
      authorizedPages: [],
      deadline: 65_000,
      clock: () => now,
      callTurn: (async (_deps: unknown, request: { request: { messages: { content?: string | null }[] } }) => {
        now += 20_000;
        turn += 1;
        const content = String(request.request.messages[0]?.content ?? "");
        prompts.push(content);
        if (turn === 1) return toolResult(readAndField());
        if (turn === 2) return toolResult([answerCall("answer-shared", "question:one")]);
        return toolResult([answerCall("answer-shared-again", "question:one", "Already recorded.")]);
      }) as never,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.resumable).toBe(true);
    expect(result.error.diagnosticReason).toBe("investigation_resource_paused");
    expect(prompts[0]?.startsWith("WINDOW window:follow")).toBe(true);
    expect(prompts[1]?.startsWith("WINDOW window:review")).toBe(true);
    expect(prompts[1]).toContain("QUESTIONS question:one question:two");
    expect(prompts[1]).toContain("UNRESOLVED obligation:alpha");
    expect(prompts[2]?.startsWith("WINDOW window:follow")).toBe(true);
    expect(prompts[2]?.split("\n")[1]).toBe("QUESTIONS question:three");
    expect(prompts[2]).toContain("UNRESOLVED obligation:beta");
    const follow = result.progress.windows.find((window) => window.windowId === "window:follow");
    const review = result.progress.windows.find((window) => window.windowId === "window:review");
    expect(follow?.roundsUsed).toBe(2);
    expect(follow?.noProgressTurns).toBe(1);
    expect(follow?.status).toBe("running");
    expect(review?.roundsUsed).toBe(1);
    expect(review?.noProgressTurns).toBe(0);
    expect(review?.status).toBe("running");
    expect(result.progress.windows.some((window) => window.status === "settled" || window.status === "complete" || window.status === "blocked")).toBe(false);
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

  it("sends distinguishable semantics on the withheld pinned prompt and checks every outbound surface", async () => {
    const { prepared, effective, specification } = world(true, false, true);
    const documentId = "aaaaaaaa-aaaa-4aaa-8aaa-000000000009";
    const pageText = "Service begins 2024-01-02 and ends 2024-06-01 in room North.";
    const startQuote = "Service begins 2024-01-02";
    const endQuote = "ends 2024-06-01";
    const extractions = [extraction(documentId, [
      fact("F-start", "2024-01-02", startQuote, { subject: "service period", attribute: "start date", category: "schedule" }),
      fact("F-end", "2024-06-01", endQuote, { subject: "service period", attribute: "end date", category: "schedule" }),
      fact("F-room", "North", "room North", { subject: pageText, attribute: "room", category: "place" }),
    ], pageText)];
    const pages = [{ documentId, pages: [{ pageNumber: 1, text: pageText }] }];
    const verified = verifyExtractionEvidence({
      extractions,
      pages: [{ documentId, pageNumber: 1, text: pageText, sourcePageDigest: computeSha256Digest(pageText) }],
    });
    if (!verified.ok) throw new Error(JSON.stringify(verified.issues));
    const evidence = verified.value;
    const prompt = loadPromptCatalog().investigationV2;
    expect(prompt.id).toBe(DOMAIN_INVESTIGATION_PROMPT_V2_ID);
    const before = compileInvestigationPrompt({
      pack: effective,
      specification,
      evidence,
      intent: "Review the written record",
      disclosure: { decision: "WITHHELD" },
      factValues: [],
      privacyPages: [{ text: pageText }],
      windowScope: {
        definitionIds: ["entity:item", "term:word", "check:review"],
        questionIds: ["question:one"],
        toolNames: [...INVESTIGATION_AGENT_TOOL_NAMES],
        missingDocumentIds: [],
        evidenceDocumentIds: [documentId],
      },
    });
    const after = compileInvestigationPrompt({
      pack: effective,
      specification,
      evidence,
      intent: "Review the written record",
      disclosure: { decision: "WITHHELD" },
      factValues: [],
      factSemantics: [
        { extractionFactId: "F-start", subject: "service period", attribute: "start date", category: "schedule" },
        { extractionFactId: "F-end", subject: "service period", attribute: "end date", category: "schedule" },
        { extractionFactId: "F-room", subject: pageText, attribute: "room", category: "place" },
      ],
      privacyPages: [{ text: pageText }],
      windowScope: {
        definitionIds: ["entity:item", "term:word", "check:review"],
        questionIds: ["question:one"],
        toolNames: [...INVESTIGATION_AGENT_TOOL_NAMES],
        missingDocumentIds: [],
        evidenceDocumentIds: [documentId],
      },
    });
    if (!before.ok || !after.ok) throw new Error(JSON.stringify({ before, after }));
    expect(after.value.requestBytes).toBeGreaterThan(before.value.requestBytes);
    const plan = {
      ...prepared.plan,
      obligations: [{
        ...obligation(["question:one"]),
        definitionIds: ["entity:item", "term:word", "check:review"],
      }],
    };
    let now = 0;
    const requests: string[] = [];
    const outboundBytes: number[] = [];
    const opened = await runInvestigationWindows({
      planner: planner(),
      prompt,
      runId: "run-semantics",
      hiveId: "11111111-1111-4111-8111-111111111111",
      correlationId: "corr-semantics",
      intent: "Review the written record",
      pack: prepared.pack,
      effective,
      specification,
      evidence,
      plan,
      extractions,
      pages,
      authorizedPages: [],
      engineId: DOMAIN_INVESTIGATION_PROMPT_V2_ID,
      deadline: 80_000,
      clock: () => now,
      callTurn: (async (_deps: unknown, request: { request: { prompt_id?: string; messages: { content?: string | null }[] } }) => {
        now += 20_000;
        expect(request.request.prompt_id).toBe(DOMAIN_INVESTIGATION_PROMPT_V2_ID);
        const content = String(request.request.messages[0]?.content ?? "");
        requests.push(content);
        outboundBytes.push(Buffer.byteLength(JSON.stringify({ contract_version: "study-agent-turn@1", ...request.request }), "utf8"));
        if (requests.length === 1) {
          return toolResult([
            { id: "read-1", name: "read_pages", arguments: JSON.stringify({ documentId, startPage: 1, endPage: 1 }) },
          ]);
        }
        now = 80_000;
        return toolResult([]);
      }) as never,
    });
    expect(requests.length).toBe(2);
    const first = requests[0] ?? "";
    const second = requests[1] ?? "";
    expect(first).toContain("start date");
    expect(first).toContain("end date");
    expect(first).toContain("\"category\":\"schedule\"");
    expect(first).toContain("serviceStart");
    expect(first).toContain("serviceEnd");
    expect(first).not.toContain(pageText);
    expect(first).not.toContain("2024-01-02");
    expect(first).not.toContain("2024-06-01");
    const head = second.split("\nPREVIOUS\n")[0] ?? second;
    expect(head).not.toContain(pageText);
    expect(second).not.toContain(pageText);
    expect(second).not.toContain("2024-01-02");
    expect(second).not.toContain("2024-06-01");
    expect(second).toContain("F-start");
    expect(second).toContain("start date");
    expect(second).toContain("\"kind\":\"pages\"");
    expect(opened.ok).toBe(false);
    if (opened.ok) return;
    expect(opened.error.diagnosticReason).not.toBe("investigation_record_text_boundary");
    expect(investigationToolResultLeaksRecordText(JSON.stringify({ ok: true, kind: "gap", statement: pageText }), [{ text: pageText }])).toBe(true);
    expect(investigationToolResultLeaksRecordText(JSON.stringify({ ok: true, kind: "pages", pages: [{ page: 1, text: pageText }] }), [{ text: pageText }])).toBe(true);
    expect(investigationToolResultLeaksRecordText(JSON.stringify({ ok: true, kind: "search", hits: [{ snippet: pageText.slice(0, 40) }] }), [{ text: pageText }])).toBe(true);
    const safeDiscovery = JSON.stringify({
      ok: true,
      kind: "pages",
      documentId,
      pages: [{ page: 1, extractions: [{ documentId, extractionFactId: "F-start", page: 1, attribute: "start date", category: "schedule" }] }],
    });
    expect(investigationToolResultLeaksRecordText(safeDiscovery, [{ text: pageText }])).toBe(false);
    const privacy = {
      recordValues: ["2024-01-02", "North", "Service begins 2024-01-02"],
      packVocabulary: ["schedule", "serviceStart", "start date"],
    };
    expect(investigationToolResultLeaksRecordText(JSON.stringify({ ok: true, kind: "pages", note: "North" }), [{ text: pageText }], privacy)).toBe(true);
    expect(investigationToolResultLeaksRecordText(JSON.stringify({ ok: true, kind: "pages", note: "2024-01-02" }), [{ text: pageText }], privacy)).toBe(true);
    expect(investigationToolResultLeaksRecordText(JSON.stringify({ ok: true, kind: "pages", attribute: "start date", fieldId: "serviceStart", category: "schedule" }), [{ text: pageText }], privacy)).toBe(false);
    expect(investigationToolResultLeaksRecordText(JSON.stringify({ ok: true, kind: "pages", label: "schedule" }), [{ text: pageText }], {
      recordValues: ["schedule", "North"],
      packVocabulary: ["schedule"],
    })).toBe(false);
    expect(after.value.requestBytes - before.value.requestBytes).toBeGreaterThan(0);
    expect(outboundBytes).toHaveLength(2);
    const [beforeRequest, afterRequest] = outboundBytes;
    expect(beforeRequest).toBeGreaterThan(0);
    expect(afterRequest).toBeGreaterThan(beforeRequest!);
    const unsafePages = Buffer.byteLength(JSON.stringify({
      ok: true,
      kind: "pages",
      pages: [{ page: 1, text: pageText }],
    }), "utf8");
    expect(Buffer.byteLength(safeDiscovery, "utf8")).toBeGreaterThan(0);
    expect(unsafePages).toBeGreaterThan(0);
  });

  it("replays older tool arguments and keeps replayed page text out of the next request", async () => {
    const { prepared, effective, specification } = world(true, false, true);
    const documentId = "aaaaaaaa-aaaa-4aaa-8aaa-000000000009";
    const pageText = "Service begins 2024-01-02 and ends 2024-06-01 in room North.";
    const extractions = [extraction(documentId, [
      fact("F-start", "2024-01-02", "Service begins 2024-01-02", { subject: "service period", attribute: "start date", category: "schedule" }),
    ], pageText)];
    const pages = [{ documentId, pages: [{ pageNumber: 1, text: pageText }] }];
    const verified = verifyExtractionEvidence({
      extractions,
      pages: [{ documentId, pageNumber: 1, text: pageText, sourcePageDigest: computeSha256Digest(pageText) }],
    });
    if (!verified.ok) throw new Error(JSON.stringify(verified.issues));
    const evidence = verified.value;
    const prompt = loadPromptCatalog().investigationV2;
    const plan = { ...prepared.plan, obligations: [obligation(["question:one"])] };
    const row = extractions[0]!;
    const present = presentDocumentKindIds(prepared.pack.definitions, [
      row.fileName,
      row.document.documentType,
      row.document.titleAsPrinted,
    ]);
    const planned = planInvestigationWindows({ intent: "Review the written record", plan, presentDocumentIds: present });
    const saved = startWindowProgress(planned);
    const oldArguments = JSON.stringify({
      documentId,
      extractionFactId: "F-start",
      entityId: "entity:item",
      instanceId: "period",
      fieldId: "serviceStart",
      valueType: "DATE",
      value: "2024-01-02",
    });
    saved.windows[0] = {
      ...saved.windows[0]!,
      status: "paused",
      replay: [{ id: "field-old", name: "propose_field", arguments: oldArguments }],
      lastCallIds: [],
    };
    let calls = 0;
    let now = 0;
    const resumed = await runInvestigationWindows({
      planner: planner(),
      prompt,
      runId: "run-replay",
      hiveId: "11111111-1111-4111-8111-111111111111",
      correlationId: "corr-replay",
      intent: "Review the written record",
      pack: prepared.pack,
      effective,
      specification,
      evidence,
      plan,
      extractions,
      pages,
      authorizedPages: [],
      saved,
      engineId: DOMAIN_INVESTIGATION_PROMPT_V2_ID,
      deadline: 25_000,
      clock: () => now,
      callTurn: (async (_deps: unknown, request: { request: { messages: { content?: string | null }[] } }) => {
        calls += 1;
        now = 25_000;
        const content = String(request.request.messages[0]?.content ?? "");
        expect(content).toContain("FACTS F-start");
        expect(content).not.toContain(pageText);
        return toolResult([]);
      }) as never,
    });
    expect(calls).toBe(1);
    expect(resumed.ok).toBe(false);
    if (resumed.ok) return;
    expect(resumed.error.diagnosticReason).not.toBe("investigation_record_text_boundary");

    const leaked = startWindowProgress(planned);
    leaked.windows[0] = {
      ...leaked.windows[0]!,
      status: "paused",
      replay: [{ id: "field-leaked", name: "propose_field", arguments: JSON.stringify({ statement: pageText }) }],
    };
    let leakedCalls = 0;
    let leakedNow = 0;
    const replayed = await runInvestigationWindows({
      planner: planner(),
      prompt,
      runId: "run-replay-leak",
      hiveId: "11111111-1111-4111-8111-111111111111",
      correlationId: "corr-replay-leak",
      intent: "Review the written record",
      pack: prepared.pack,
      effective,
      specification,
      evidence,
      plan,
      extractions,
      pages,
      authorizedPages: [],
      saved: leaked,
      deadline: 25_000,
      clock: () => leakedNow,
      callTurn: (async (_deps: unknown, request: { request: { messages: { content?: string | null }[] } }) => {
        leakedCalls += 1;
        leakedNow = 25_000;
        const content = String(request.request.messages[0]?.content ?? "");
        expect(content).not.toContain(pageText);
        return toolResult([]);
      }) as never,
    });
    expect(leakedCalls).toBe(1);
    expect(replayed.ok).toBe(false);
    if (replayed.ok) return;
    expect(replayed.error.diagnosticReason).not.toBe("investigation_record_text_boundary");
  });

  it("accepts a pinned withheld study after search and a field proposal without a copied value", async () => {
    const agentSource = readFileSync(new URL("./withheld-investigation-script.ts", import.meta.url), "utf8");
    expect(agentSource).not.toContain("2024-01-02");
    expect(agentSource).not.toContain("serviceStart");
    expect(agentSource).not.toContain("F-start");
    expect(agentSource).not.toContain("pageText");
    const { prepared, effective, specification } = world(true, false, true);
    const documentId = "aaaaaaaa-aaaa-4aaa-8aaa-000000000009";
    const pageText = "Service begins 2024-01-02 and ends 2024-06-01 in room North.";
    const extractions = [extraction(documentId, [
      fact("F-start", "2024-01-02", "Service begins 2024-01-02", { subject: "service period", attribute: "start date", category: "schedule" }),
    ], pageText)];
    const pages = [{ documentId, pages: [{ pageNumber: 1, text: pageText }] }];
    const verified = verifyExtractionEvidence({
      extractions,
      pages: [{ documentId, pageNumber: 1, text: pageText, sourcePageDigest: computeSha256Digest(pageText) }],
    });
    if (!verified.ok) throw new Error(JSON.stringify(verified.issues));
    const prompt = loadPromptCatalog().investigationV2;
    const plan = {
      ...prepared.plan,
      obligations: [{
        ...obligation(["question:one"]),
        definitionIds: ["entity:item", "term:word", "check:review"],
      }],
    };
    const base = {
      planner: planner(),
      prompt,
      runId: "run-withheld-study",
      hiveId: "11111111-1111-4111-8111-111111111111",
      correlationId: "corr-withheld-study",
      intent: "Review the written record",
      pack: prepared.pack,
      effective,
      specification,
      evidence: verified.value,
      plan,
      extractions,
      pages,
      authorizedPages: [] as { documentId: string; pageNumber: number; sourcePageDigest: string }[],
      engineId: DOMAIN_INVESTIGATION_PROMPT_V2_ID,
    };
    let now = 0;
    const searched = await runInvestigationWindows({
      ...base,
      deadline: 25_000,
      clock: () => now,
      callTurn: (async (_deps: unknown, request: { request: unknown }) => {
        now += 20_000;
        const calls = scriptWithheldInvestigationTurn(JSON.stringify(request.request));
        expect(calls.map((call) => call.name)).toEqual(["search_case"]);
        expect(calls[0]?.arguments).toContain("start date");
        expect(calls[0]?.arguments).not.toContain("2024-01-02");
        expect(calls[0]?.arguments).not.toContain(pageText);
        return toolResult(calls);
      }) as never,
    });
    expect(searched.ok).toBe(false);
    if (searched.ok) return;
    expect(searched.error.diagnosticReason).toBe("investigation_resource_paused");
    expect(searched.progress.windows.some((window) => window.replay.some((call) => call.name === "search_case"))).toBe(true);

    const requests: string[] = [];
    const finished = await runInvestigationWindows({
      ...base,
      saved: searched.progress,
      deadline: 80_000,
      clock: () => now,
      callTurn: (async (_deps: unknown, request: { request: { messages: { content?: string | null }[] } }) => {
        now += 20_000;
        const content = String(request.request.messages[0]?.content ?? "");
        requests.push(content);
        expect(content).not.toContain(pageText);
        expect(content).not.toContain("2024-01-02");
        expect(content).toContain("DISCOVERED");
        expect(content).toContain("F-start");
        expect(content).toContain("start date");
        const calls = scriptWithheldInvestigationTurn(JSON.stringify(request.request));
        expect(calls.map((call) => call.name)).toEqual([
          "propose_field",
          "propose_document_role",
          "propose_answer",
          "propose_answer",
          "finish_investigation",
        ]);
        for (const call of calls) {
          const args = JSON.parse(call.arguments) as { value?: unknown; quote?: unknown };
          expect(args.value).toBeUndefined();
          expect(args.quote).toBeUndefined();
          expect(call.arguments).not.toContain(pageText);
          expect(call.arguments).not.toContain("2024-01-02");
        }
        return toolResult(calls);
      }) as never,
    });
    expect(requests.length).toBeGreaterThan(0);
    expect(finished.ok).toBe(true);
    if (!finished.ok) return;
    expect(finished.progress.windows.some((window) => window.status === "complete")).toBe(true);
    expect(finished.proposal.mappings).toEqual([
      expect.objectContaining({ extractionFactId: "F-start", fieldId: "serviceStart", value: "2024-01-02" }),
    ]);
    const engine = runInvestigationStudyEngine({
      prepared,
      extractions,
      pages,
      proposal: finished.proposal,
      studyDate: "2026-11-28",
      investigation: finished.record,
    });
    const accepted = acceptCanonicalInvestigation(engine);
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.study.schema).toBe("hive.canonical-study/1");
    expect(JSON.stringify(accepted.study)).toContain("F-start");
  });

  it("records a privacy-safe boundary diagnostic and does not call the model", async () => {
    const marker = "violet-marker-441";
    const { prepared, effective, specification } = world(true, false, true);
    const documentId = "aaaaaaaa-aaaa-4aaa-8aaa-000000000009";
    const pageText = "Service begins 2024-01-02 and ends 2024-06-01 in room North.";
    const extractions = [extraction(documentId, [
      fact("F-start", marker, "Service begins 2024-01-02", { subject: "service period", attribute: "start date", category: "schedule" }),
    ], pageText)];
    const pages = [{ documentId, pages: [{ pageNumber: 1, text: pageText }] }];
    const verified = verifyExtractionEvidence({
      extractions,
      pages: [{ documentId, pageNumber: 1, text: pageText, sourcePageDigest: computeSha256Digest(pageText) }],
    });
    if (!verified.ok) throw new Error(JSON.stringify(verified.issues));
    const prompt = loadPromptCatalog().investigationV2;
    const plan = {
      ...prepared.plan,
      obligations: [{
        ...obligation(["question:one"]),
        definitionIds: ["entity:item", "term:word", "check:review"],
      }],
    };
    let calls = 0;
    const logged: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line?: unknown) => {
      logged.push(String(line));
    });
    try {
      const opened = await runInvestigationWindows({
        planner: planner(),
        prompt,
        runId: "run-boundary-diagnostic",
        hiveId: "11111111-1111-4111-8111-111111111111",
        correlationId: "corr-boundary-diagnostic",
        intent: `Review ${marker}`,
        pack: prepared.pack,
        effective,
        specification,
        evidence: verified.value,
        plan,
        extractions,
        pages,
        authorizedPages: [],
        engineId: DOMAIN_INVESTIGATION_PROMPT_V2_ID,
        deadline: 80_000,
        clock: () => 0,
        callTurn: (async () => {
          calls += 1;
          return toolResult([]);
        }) as never,
      });
      expect(calls).toBe(0);
      expect(opened.ok).toBe(false);
      if (opened.ok) return;
      expect(opened.error.diagnosticReason).toBe("investigation_record_text_boundary");
      expect(opened.error.diagnosticField).toBe("b@window:review/c@compiled/p@fence[1].intent/o@written/r@contained/n@24");
      expect(opened.error.safeMessage).not.toContain(marker);
      expect(opened.error.safeMessage).not.toContain(pageText);
      expect(JSON.stringify(opened.error)).not.toContain(marker);
      const record = logged.join("\n");
      expect(record).toContain(opened.error.diagnosticField);
      expect(record).not.toContain(marker);
      expect(record).not.toContain(pageText);
      expect(record).not.toContain("Service begins");
    } finally {
      spy.mockRestore();
    }
  });
});
