import { describe, expect, it } from "vitest";

import {
  PARENT_OVERVIEW_ACTIONS,
  parentOverviewPrimary,
  parentOverviewSentence,
  type ParentOverviewSummary,
} from "./parent-overview";

function summary(overrides: Partial<ParentOverviewSummary> = {}): ParentOverviewSummary {
  return {
    reading: false,
    documentsDone: 0,
    documentsTotal: 0,
    paperCount: 2,
    missing: 0,
    toReview: 0,
    stillToCome: 0,
    ...overrides,
  };
}

describe("parentOverviewSentence", () => {
  it("says how many papers are done while reading", () => {
    expect(
      parentOverviewSentence(summary({ reading: true, documentsDone: 1, documentsTotal: 3, paperCount: 0 })),
    ).toBe("We're reading your papers. 1 of 3 are done.");
  });

  it("leaves no papers to the empty state", () => {
    expect(parentOverviewSentence(summary({ paperCount: 0 }))).toBeNull();
  });

  it("says nothing is missing when the papers are read and nothing is waiting", () => {
    expect(parentOverviewSentence(summary())).toBe("Your papers are read. Nothing is missing.");
  });

  it("uses the singular clause for one of each", () => {
    expect(parentOverviewSentence(summary({ missing: 1, toReview: 1, stillToCome: 1 }))).toBe(
      "Your papers are read. One thing is missing. One thing needs your eye. One paper is still to come.",
    );
  });

  it("uses the plural clauses and skips zeros", () => {
    expect(parentOverviewSentence(summary({ missing: 2, stillToCome: 3 }))).toBe(
      "Your papers are read. 2 things are missing. 3 papers are still to come.",
    );
  });
});

describe("parentOverviewPrimary", () => {
  it("opens what's missing first", () => {
    expect(parentOverviewPrimary(summary({ missing: 1, toReview: 4 }))).toBe("missing");
    expect(PARENT_OVERVIEW_ACTIONS.missing).toBe("See what's missing");
  });

  it("opens what needs an eye when nothing is missing", () => {
    expect(parentOverviewPrimary(summary({ toReview: 2 }))).toBe("review");
    expect(PARENT_OVERVIEW_ACTIONS.review).toBe("See what needs your eye");
  });

  it("opens the report when nothing is missing and nothing needs an eye", () => {
    expect(parentOverviewPrimary(summary())).toBe("report");
    expect(PARENT_OVERVIEW_ACTIONS.report).toBe("Read the report");
  });
});
