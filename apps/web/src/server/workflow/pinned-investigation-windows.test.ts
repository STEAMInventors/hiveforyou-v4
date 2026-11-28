/**
 * The pinned Rebuild that used to stop at 32 rounds before a model call.
 * A plan with persona obligations now uses the window scheduler and keeps the pinned prompt.
 */
import {
  DOMAIN_INVESTIGATION_PROMPT_V2_ID,
  DOMAIN_PACK_SOURCE_SCHEMA,
  STUDY_AGENT_BUDGET,
  STUDY_AGENT_TURN_CONTRACT_VERSION,
  type DocExtraction,
  type DomainPackSource,
  type ExtractionFact,
} from "@hiveforyou/contracts";
import { prepareInvestigationStudy, type InvestigationEnginePin } from "@hiveforyou/contracts/investigation";
import { describe, expect, it, vi } from "vitest";

import { loadPromptCatalog } from "@/server/study-preparation/prompt-catalog";
import { DOC_1, HIVE_ID, runJson, snapshotDocument, sourceSnapshot } from "@/server/study-preparation/study-preparation.fixtures";

import { runDomainMappingInvestigation } from "./domain-mapping-investigation";
import { PACK_GUIDED_STUDY_ENGINE_ID } from "./pack-guided-selection";
import type { AnalysisWorkflowDeps } from "./analysis-workflow";
import { runCanonicalizeForRun } from "./v5-pipeline-stages";

const PAGE = "Name: North. Started 2024-01-02.";
const MARKER = "ZZZ-CAPACITY-PAGE-200-ZZZ";

function source(): DomainPackSource {
  return {
    schema: DOMAIN_PACK_SOURCE_SCHEMA,
    identity: { packId: "example-review", version: "1.0.0", title: "Example review" },
    ownership: { scope: "PRO", ownerId: "pro-1", authoredBy: "pro-1" },
    applicability: { jurisdiction: "unspecified", verification: "UNVERIFIED" },
    definitions: [
      {
        id: "entity:item", kind: "entity", label: "Item",
        fields: [
          { id: "label", valueType: "TEXT" },
          { id: "startDate", valueType: "DATE" },
        ],
      },
      { id: "check:review", kind: "check", label: "Needs a person", criterion: { op: "REVIEW_REQUIRED" } },
      { id: "term:word", kind: "term", label: "Word", meaning: "A defined word." },
      {
        id: "persona:customer", kind: "persona", label: "Customer", audience: "customer",
        context: "The person asking.", questionIds: [],
        objectives: [{
          id: "objective:review",
          description: "Review the record",
          role: "INVESTIGATE",
          window: "review",
          appliesWhen: { op: "REVIEW_REQUIRED" },
          questionIds: [],
          relatedQuestionIds: [],
          definitionIds: [],
          evidence: { documentIds: [], expected: { kind: "REVIEW_REQUIRED", statement: "The record is present." } },
          reportSectionIds: [],
        }],
      },
    ],
    changes: [],
    review: { status: "DRAFT" },
  };
}

function artifacts(pack: DomainPackSource): InvestigationEnginePin["artifacts"] {
  return {
    ontology: {
      schema: "hive.domain-ontology-spec/1",
      packRef: { packId: pack.identity.packId, version: pack.identity.version },
      entities: [{
        id: "entity:item", factClass: "RECORD",
        fields: [
          { id: "label", valueType: "TEXT" },
          { id: "startDate", valueType: "DATE" },
        ],
        ruleIds: [],
        documentKinds: [],
        identityKeys: ["label"],
      }],
      relationships: [],
      documents: [],
      calculations: [],
    },
    authorityRegister: {
      schema: "hive.domain-authority-register/1",
      authorities: [],
      definitionAuthorityMap: {},
      authorityRoles: {},
      structuralDefinitions: {
        "term:word": "STRUCTURAL - persona/report/intake definition; makes no domain claim.",
      },
      unusedAuthorityDisposition: {},
    },
    conflictPatterns: { schema: "hive.domain-conflict-pattern-spec/1", dp1Supported: false, patterns: [] },
    stateOverlays: { schema: "hive.domain-state-overlay-spec/1", dp1Supported: false, overlays: [] },
    factClasses: { schema: "hive.domain-fact-class-spec/1", dp1Supported: false, classes: ["RECORD"] },
    workflowCoverage: { schema: "hive.domain-workflow-coverage-spec/1", dp1Supported: false, rows: [] },
    unsupportedOperators: { schema: "hive.domain-unsupported-operator-spec/1", dp1Supported: false, operators: [] },
  };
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

function extraction(): DocExtraction {
  return {
    schema: "hive.doc-extraction/1",
    documentId: DOC_1,
    fileName: "record.txt",
    pageRange: null,
    document: {
      titleAsPrinted: "Record", documentType: "record",
      domain: { label: "review", confidence: null }, issuer: null, aboutPeople: [], keyDates: [], summary: "",
    },
    facts: [
      fact("F-label", "North", "Name: North."),
      fact("F-start", "2024-01-02", "Started 2024-01-02."),
    ],
    emptyFields: [],
    referencedDocuments: [],
    glossary: [],
    instructionsIgnored: [],
    coverage: { pageCount: 200, pagesRead: [1], pagesBlankOrUnreadable: [], truncated: false, lastPageCompleted: 1 },
  };
}

function pages() {
  return [{
    documentId: DOC_1,
    pages: Array.from({ length: 200 }, (_, index) => ({
      pageNumber: index + 1,
      text: index === 0 ? PAGE : index === 199 ? MARKER : `Capacity page ${index + 1}.`,
    })),
  }];
}

describe("pinned rebuild investigation windows", () => {
  it("completes the former capacity failure past the 32-round ceiling", async () => {
    const drafted = source();
    const companion = artifacts(drafted);
    const prepared = prepareInvestigationStudy({ packSource: drafted, artifacts: companion });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(prepared.prepared.plan.obligations.length).toBeGreaterThan(0);
    const row = extraction();
    const blocked = await runDomainMappingInvestigation({
      planner: {
        getConfig: () => ({ baseUrl: "https://planner.test", serviceToken: "token", timeoutMs: 1000 }),
        fetchFn: vi.fn(async () => {
          throw new Error("model called");
        }) as unknown as typeof fetch,
      },
      runId: "22222222-2222-4222-8222-222222222222",
      hiveId: HIVE_ID,
      correlationId: "corr-capacity",
      prompt: loadPromptCatalog().investigationV2,
      plan: prepared.prepared.plan,
      pack: prepared.prepared.pack,
      extractions: [row],
      pages: pages(),
      intentText: "",
      clock: () => 1_700_000_000_000,
    });
    expect(blocked.ok).toBe(false);
    if (blocked.ok) return;
    expect(blocked.error.diagnosticReason).toBe("investigation_capacity");
    expect(blocked.totals.rounds).toBe(0);
    const demand = /^budget\.rounds:r(\d+)\/32:/.exec(blocked.error.diagnosticField ?? "");
    expect(Number(demand?.[1])).toBeGreaterThan(STUDY_AGENT_BUDGET.maxRounds);

    let turn = 0;
    const bodies: { prompt_id?: string; messages?: { content?: string }[] }[] = [];
    const engines: string[] = [];
    const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
      turn += 1;
      bodies.push(JSON.parse(String(init?.body)) as { prompt_id?: string; messages?: { content?: string }[] });
      const calls = turn === 1
        ? [
            { id: "field-label", name: "propose_field", arguments: { documentId: DOC_1, extractionFactId: "F-label", entityId: "entity:item", instanceId: "north", fieldId: "label", valueType: "TEXT", value: "North" } },
            { id: "field-start", name: "propose_field", arguments: { documentId: DOC_1, extractionFactId: "F-start", entityId: "entity:item", instanceId: "north", fieldId: "startDate", valueType: "DATE", value: "2024-01-02" } },
          ]
        : turn <= STUDY_AGENT_BUDGET.maxRounds + 1
          ? [{ id: `conflict-${turn}`, name: "propose_conflict", arguments: { statement: `The records differ at step ${turn}.`, factIds: ["F-label", "F-start"] } }]
          : [
              { id: "role-1", name: "propose_document_role", arguments: { documentId: DOC_1, role: "SUPPORTING", page: 1, quote: "Name: North." } },
              { id: "finish-1", name: "finish_investigation", arguments: { ready: true } },
            ];
      return new Response(JSON.stringify({
        contract_version: STUDY_AGENT_TURN_CONTRACT_VERSION,
        model_alias: "heavy_lifter",
        resolved_model: "claude-synthetic",
        message: { content: null, tool_calls: calls.map((call) => ({ id: call.id, name: call.name, arguments: JSON.stringify(call.arguments) })) },
        usage: { prompt_tokens: 20, completion_tokens: 8, total_tokens: 28 },
        latency_ms: 5,
        finish_reason: "tool_calls",
      }), { status: 200 });
    });
    const document = snapshotDocument(DOC_1, "record.txt", { verifiedPageCount: 200, totalPhysicalPages: 200 });
    const rpc = vi.fn(async (fn: string, args?: { p_patch?: { domainPack?: { engine?: string } } }) => {
      if (fn === "get_doc_extractions_for_run") {
        return { data: { extractions: [{ sourceDocumentId: DOC_1, contentDigest: document.pageSetDigest, extraction: row }] }, error: null };
      }
      if (fn === "patch_processing_run_workflow_state") {
        const engine = args?.p_patch?.domainPack?.engine;
        if (engine) engines.push(engine);
        return { data: { applied: true }, error: null };
      }
      return { data: null, error: null };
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
      correlationId: "corr-pinned-windows",
      stageAttempt: 1,
      now: () => new Date("2026-11-27T12:00:00.000Z"),
      rebuildMode: true,
      investigationEngine: {
        hiveId: HIVE_ID,
        packSource: drafted,
        artifacts: companion,
        pages: pages(),
        investigationPromptId: DOMAIN_INVESTIGATION_PROMPT_V2_ID,
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(turn).toBeGreaterThan(STUDY_AGENT_BUDGET.maxRounds);
    expect(result.metric.promptId).toBe(DOMAIN_INVESTIGATION_PROMPT_V2_ID);
    expect(result.study.questionOrder).toEqual(expect.arrayContaining([
      "pack-id:example-review",
      "pack-version:1.0.0",
    ]));
    expect(bodies[0]?.prompt_id).toBe(DOMAIN_INVESTIGATION_PROMPT_V2_ID);
    expect(bodies[0]?.messages?.[0]?.content).toContain("WINDOW ");
    expect(bodies[0]?.messages?.[0]?.content).not.toContain("hive.field-mapping-window/1");
    expect(JSON.stringify(bodies)).not.toContain(MARKER);
    expect(JSON.stringify(bodies)).not.toContain(PAGE);
    expect(engines.length).toBeGreaterThan(0);
    expect(engines.every((engine) => engine === DOMAIN_INVESTIGATION_PROMPT_V2_ID)).toBe(true);
    expect(engines).not.toContain(PACK_GUIDED_STUDY_ENGINE_ID);
  });
});
