/**
 * Aggregate resource authorization. No model call.
 * Provider request limits and per-invocation ceilings stay on STUDY_AGENT_BUDGET.
 */
import { describe, expect, it } from "vitest";
import {
  authorizeStudyResources,
  STUDY_AGENT_BUDGET,
  STUDY_RESOURCE_ALLOWANCE,
  STUDY_RESOURCE_MAX_GRANTS,
  readStudyResourceGrants,
  studyResourceCents,
  studyResourceGrant,
} from "./study-agent";

const fullGrant = {
  inputTokens: STUDY_RESOURCE_ALLOWANCE.inputTokens,
  outputTokens: STUDY_RESOURCE_ALLOWANCE.outputTokens,
  estimatedUsdCents: STUDY_RESOURCE_ALLOWANCE.estimatedUsdCents,
};

describe("study resource authorization", () => {
  it("uses the same numbers as the provider ceilings without treating them as one request", () => {
    expect(STUDY_RESOURCE_ALLOWANCE.inputTokens).toBe(STUDY_AGENT_BUDGET.maxInputTokens);
    expect(STUDY_RESOURCE_ALLOWANCE.outputTokens).toBe(STUDY_AGENT_BUDGET.maxOutputTokens);
    expect(STUDY_RESOURCE_ALLOWANCE.estimatedUsdCents).toBe(Math.round(STUDY_AGENT_BUDGET.maxEstimatedUsd * 100));
    expect(STUDY_AGENT_BUDGET.maxRequestBytes).toBe(1_000_000);
  });

  it("authorizes a turn inside the allowance and pauses when any cumulative dimension is exhausted", () => {
    expect(authorizeStudyResources({
      spentInputTokens: 0,
      spentOutputTokens: 0,
      nextInputTokens: 1,
      nextOutputTokens: 1,
    }).decision).toBe("authorized");
    expect(authorizeStudyResources({
      spentInputTokens: STUDY_RESOURCE_ALLOWANCE.inputTokens,
      spentOutputTokens: 0,
      nextInputTokens: 1,
      nextOutputTokens: 1,
    }).decision).toBe("pause");
    expect(authorizeStudyResources({
      spentInputTokens: 0,
      spentOutputTokens: STUDY_RESOURCE_ALLOWANCE.outputTokens,
      nextInputTokens: 1,
      nextOutputTokens: 1,
    }).decision).toBe("pause");
    const costPause = authorizeStudyResources({
      spentInputTokens: 700_000,
      spentOutputTokens: 20_000,
      nextInputTokens: 0,
      nextOutputTokens: 1,
    });
    expect(studyResourceCents(700_000, 20_001)).toBeGreaterThan(STUDY_RESOURCE_ALLOWANCE.estimatedUsdCents);
    expect(700_000).toBeLessThan(STUDY_RESOURCE_ALLOWANCE.inputTokens);
    expect(20_001).toBeLessThan(STUDY_RESOURCE_ALLOWANCE.outputTokens);
    expect(costPause.decision).toBe("pause");
  });

  it("accepts one finite grant and refuses an open-ended or empty grant", () => {
    const grant = studyResourceGrant(fullGrant);
    expect(grant).toEqual(fullGrant);
    expect(studyResourceGrant({ ...fullGrant, inputTokens: fullGrant.inputTokens + 1 })).toBeNull();
    expect(studyResourceGrant({ inputTokens: 0, outputTokens: 0, estimatedUsdCents: 0 })).toBeNull();
    expect(studyResourceGrant({ inputTokens: 1.5, outputTokens: 0, estimatedUsdCents: 0 })).toBeNull();
    expect(studyResourceGrant(null)).toBeNull();
    const continued = authorizeStudyResources({
      spentInputTokens: STUDY_RESOURCE_ALLOWANCE.inputTokens,
      spentOutputTokens: 20,
      nextInputTokens: 1,
      nextOutputTokens: STUDY_AGENT_BUDGET.minTurnOutputTokens,
      grants: grant ? [grant] : [],
    });
    expect(continued.decision).toBe("authorized");
    const stillBounded = authorizeStudyResources({
      spentInputTokens: STUDY_RESOURCE_ALLOWANCE.inputTokens * 2,
      spentOutputTokens: 20,
      nextInputTokens: 1,
      nextOutputTokens: 1,
      grants: grant ? [grant] : [],
    });
    expect(stillBounded.decision).toBe("pause");
  });

  it("keeps only the maximum number of finite grants", () => {
    const grant = studyResourceGrant({ inputTokens: 1, outputTokens: 0, estimatedUsdCents: 0 });
    const stored = readStudyResourceGrants([
      ...Array.from({ length: STUDY_RESOURCE_MAX_GRANTS + 3 }, () => grant),
      { inputTokens: STUDY_RESOURCE_ALLOWANCE.inputTokens + 5, outputTokens: 0, estimatedUsdCents: 0 },
    ]);
    expect(stored).toHaveLength(STUDY_RESOURCE_MAX_GRANTS);
    const decision = authorizeStudyResources({
      spentInputTokens: STUDY_RESOURCE_ALLOWANCE.inputTokens + STUDY_RESOURCE_MAX_GRANTS,
      spentOutputTokens: 0,
      nextInputTokens: 1,
      nextOutputTokens: 1,
      grants: stored,
    });
    expect(decision.decision).toBe("pause");
  });
});
