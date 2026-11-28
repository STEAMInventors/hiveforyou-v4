/**
 * Window scheduling policy. Synthetic plan data only. No model call.
 */
import { describe, expect, it } from "vitest";
import { STUDY_AGENT_BUDGET, STUDY_RESOURCE_ALLOWANCE, studyResourceGrant } from "../analysis/study-agent";
import {
  applyWindowTurnOutcome,
  buildInvestigationWindowContext,
  investigationMarkAdvanced,
  planInvestigationWindows,
  recordWindowTurn,
  resumeWindowProgress,
  selectNextInvestigationWindow,
  startWindowProgress,
  subdivideInvestigationWindow,
  type InvestigationLedgerMark,
  type InvestigationWindowProgress,
  type PlannedInvestigationWindow,
} from "./investigation-window-plan";

type MutableWindowProgress = Omit<InvestigationWindowProgress, "windows"> & {
  windows: InvestigationWindowProgress["windows"][number][];
};

const emptyMark = (): InvestigationLedgerMark => ({
  evidenceKeys: [],
  factIds: [],
  relationshipIds: [],
  conflictCount: 0,
  resolvedQuestionIds: [],
  resolvedObligationIds: [],
});

function windowFixture(): PlannedInvestigationWindow {
  return {
    windowId: "window:review",
    sourceWindow: "window:review",
    executable: true,
    obligations: [
      {
        obligationId: "obligation:one",
        objectiveId: "objective:one",
        audience: "customer",
        role: "INVESTIGATE",
        disposition: "INVESTIGATION_REQUIRED",
        missingDocumentIds: [],
        documentIds: [],
        questionIds: ["question:one", "question:two"],
        definitionIds: ["term:one", "term:two"],
      },
      {
        obligationId: "obligation:two",
        objectiveId: "objective:two",
        audience: "professional",
        role: "INVESTIGATE",
        disposition: "REVIEW_REQUIRED",
        missingDocumentIds: ["document:later"],
        documentIds: ["document:record"],
        questionIds: ["question:three"],
        definitionIds: ["check:review"],
      },
    ],
    questionIds: ["question:one", "question:two", "question:three"],
    definitionIds: ["check:review", "term:one", "term:two"],
    missingDocumentIds: ["document:later"],
    dependsOnWindowIds: [],
    evidenceRecordDigests: ["a".repeat(64)],
    budget: null,
  };
}

describe("investigation window execution policy", () => {
  it("counts evidence, obligations, facts, relationships, and conflicts", () => {
    const before = emptyMark();
    expect(investigationMarkAdvanced(before, before)).toBe(false);
    expect(investigationMarkAdvanced(before, { ...before, evidenceKeys: ["page:doc-1:1"] })).toBe(true);
    expect(investigationMarkAdvanced(before, { ...before, factIds: ["F-label"] })).toBe(true);
    expect(investigationMarkAdvanced(before, { ...before, relationshipIds: ["relationship:item-other:F-link"] })).toBe(true);
    expect(investigationMarkAdvanced(before, { ...before, conflictCount: 1 })).toBe(true);
    expect(investigationMarkAdvanced(before, { ...before, resolvedObligationIds: ["obligation:one"] })).toBe(true);
    expect(investigationMarkAdvanced(before, { ...before, resolvedQuestionIds: ["question:one"] })).toBe(true);
    expect(investigationMarkAdvanced(
      { ...before, resolvedQuestionIds: ["question:shared"] },
      { ...before, resolvedQuestionIds: ["question:shared"] },
    )).toBe(false);
    expect(investigationMarkAdvanced(
      { ...before, resolvedQuestionIds: ["question:one"] },
      { ...before, resolvedQuestionIds: ["question:one"], resolvedObligationIds: ["obligation:one"] },
    )).toBe(true);
    expect(investigationMarkAdvanced(
      { ...before, factIds: ["F-label"], conflictCount: 1 },
      { ...before, factIds: ["F-label"], conflictCount: 1 },
    )).toBe(false);
  });

  it("blocks a window after the centralized no-progress threshold", () => {
    const plan = planInvestigationWindows({
      intent: "Review the written record",
      plan: { digest: "plan", obligations: [] } as never,
      presentDocumentIds: [],
    });
    const seeded = startWindowProgress({
      ...plan,
      windows: [windowFixture()],
    });
    let progress = seeded;
    for (let turn = 0; turn < STUDY_AGENT_BUDGET.maxNoProgressTurns; turn += 1) {
      progress = recordWindowTurn(progress, "window:review", {
        inputTokens: 1,
        outputTokens: 1,
        toolCalls: 1,
        invalidCalls: 0,
        calls: [],
      });
      progress = applyWindowTurnOutcome(progress, "window:review", { advanced: false, retry: false });
    }
    expect(progress.windows[0]?.status).toBe("blocked");
    expect(progress.windows[0]?.noProgressTurns).toBe(STUDY_AGENT_BUDGET.maxNoProgressTurns);
    const reset = applyWindowTurnOutcome(recordWindowTurn(seeded, "window:review", {
      inputTokens: 1,
      outputTokens: 1,
      toolCalls: 1,
      invalidCalls: 0,
      calls: [],
    }), "window:review", { advanced: true, retry: false });
    expect(reset.windows[0]?.status).toBe("running");
    expect(reset.windows[0]?.noProgressTurns).toBe(0);
  });

  it("splits a window that has more than one clause and keeps the original id", () => {
    const taken = new Set(["window:review"]);
    const parts = subdivideInvestigationWindow(windowFixture(), taken);
    expect(parts).not.toBeNull();
    if (!parts) return;
    expect(parts[0].windowId).toBe("window:review");
    expect(parts[1].windowId).not.toBe(parts[0].windowId);
    expect(parts[1].dependsOnWindowIds).toContain("window:review");
    expect(parts[0].questionIds.length + parts[1].questionIds.length).toBeGreaterThan(1);
    const alone = subdivideInvestigationWindow({
      ...parts[0],
      questionIds: ["question:one"],
      definitionIds: ["term:one"],
      obligations: [{
        ...parts[0].obligations[0]!,
        questionIds: ["question:one"],
        definitionIds: ["term:one"],
      }],
    }, new Set([parts[0].windowId, parts[1].windowId]));
    expect(alone).toBeNull();
  });

  it("builds a compact context from the ledger and the previous result", () => {
    const text = buildInvestigationWindowContext({
      windowId: "window:review",
      questions: ["question:one"],
      missingDocumentIds: ["document:later"],
      unresolvedObligationIds: ["obligation:one"],
      evidenceDigests: ["a".repeat(64)],
      factIds: ["F-label"],
      relationshipIds: ["relationship:item-other:F-link"],
      conflictCount: 2,
      evidenceKeys: ["page:doc-1:1"],
      previousResults: [{ content: "{\"ok\":true,\"kind\":\"search\"}" }],
      promptText: "clause",
      lastOpen: false,
      retryNote: "",
    });
    expect(text.startsWith("WINDOW window:review\nQUESTIONS question:one")).toBe(true);
    expect(text).toContain("FACTS F-label");
    expect(text).toContain("RELATIONSHIPS relationship:item-other:F-link");
    expect(text).toContain("CONFLICTS 2");
    expect(text).toContain("UNRESOLVED obligation:one");
    expect(text).toContain("{\"ok\":true,\"kind\":\"search\"}");
    expect(text).not.toContain("tool_calls");
    expect(text).not.toContain("\"arguments\"");
  });

  it("resumes an older checkpoint past the former round ceiling", () => {
    const plan = planInvestigationWindows({
      intent: "Review the written record",
      plan: { digest: "plan", obligations: [] } as never,
      presentDocumentIds: [],
    });
    const fresh = startWindowProgress({ ...plan, windows: [windowFixture()] });
    const saved = JSON.parse(JSON.stringify(fresh)) as MutableWindowProgress;
    const row = saved.windows[0] as unknown as Record<string, unknown>;
    delete row.noProgressTurns;
    delete row.retryTurns;
    delete row.lastCallIds;
    saved.windows[0] = { ...saved.windows[0]!, roundsUsed: STUDY_AGENT_BUDGET.maxRounds + 5, status: "paused" };
    const resumed = resumeWindowProgress({ ...plan, windows: [windowFixture()] }, saved);
    const state = resumed.windows[0];
    expect(state?.roundsUsed).toBe(STUDY_AGENT_BUDGET.maxRounds + 5);
    expect(state?.status).toBe("pending");
    expect(state?.noProgressTurns).toBe(0);
    expect(state?.lastCallIds).toEqual([]);
    expect(selectNextInvestigationWindow({ ...plan, windows: [windowFixture()] }, resumed)?.windowId).toBe("window:review");
  });

  it("keeps a sliced window call id on the checkpoint", () => {
    const plan = planInvestigationWindows({
      intent: "Review the written record",
      plan: { digest: "plan", obligations: [] } as never,
      presentDocumentIds: [],
    });
    const fresh = startWindowProgress({ ...plan, windows: [windowFixture()] });
    const saved = JSON.parse(JSON.stringify(fresh)) as MutableWindowProgress;
    const callId = "read_pages-window:review~2-1";
    saved.windows[0] = {
      ...saved.windows[0]!,
      status: "paused",
      replay: [{ id: callId, name: "read_pages", arguments: "{\"documentId\":\"doc-1\"}" }],
      lastCallIds: [callId],
    };
    const resumed = resumeWindowProgress({ ...plan, windows: [windowFixture()] }, saved);
    expect(resumed.windows[0]?.replay.map((call) => call.id)).toEqual([callId]);
    expect(resumed.windows[0]?.lastCallIds).toEqual([callId]);
  });

  it("keeps a finite resource grant on the checkpoint and drops an oversized one", () => {
    const plan = planInvestigationWindows({
      intent: "Review the written record",
      plan: { digest: "plan", obligations: [] } as never,
      presentDocumentIds: [],
    });
    const fresh = startWindowProgress({ ...plan, windows: [windowFixture()] });
    const grant = studyResourceGrant({
      inputTokens: STUDY_RESOURCE_ALLOWANCE.inputTokens,
      outputTokens: STUDY_RESOURCE_ALLOWANCE.outputTokens,
      estimatedUsdCents: STUDY_RESOURCE_ALLOWANCE.estimatedUsdCents,
    });
    if (!grant) throw new Error("grant");
    const saved = {
      ...fresh,
      awaitingResourceAuthorization: true,
      resourceGrants: [
        grant,
        { inputTokens: STUDY_RESOURCE_ALLOWANCE.inputTokens + 1, outputTokens: 0, estimatedUsdCents: 0 },
      ],
      resourceAuthorizations: [
        { requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", ...grant },
        { requestId: "not-a-request", ...grant },
      ],
      windows: fresh.windows.map((window) => ({ ...window, inputTokens: 40, outputTokens: 5, status: "running" as const })),
    };
    const resumed = resumeWindowProgress({ ...plan, windows: [windowFixture()] }, saved);
    expect(resumed.schema).toBe("hive.investigation-window-progress/1");
    expect(resumed.awaitingResourceAuthorization).toBe(true);
    expect(resumed.resourceGrants).toEqual([grant]);
    expect(resumed.resourceAuthorizations).toEqual([
      { requestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", ...grant },
    ]);
    expect(resumed.windows[0]?.inputTokens).toBe(40);
    expect(resumed.windows[0]?.outputTokens).toBe(5);
    expect(resumed.windows[0]?.status).toBe("pending");
  });
});
