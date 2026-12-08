import { describe, expect, it } from "vitest";

import {
  PARENT_OVERVIEW_ACTIONS,
  flagsFromDocumentRows,
  parentGaps,
  parentMissingPreview,
  parentOverviewPrimary,
  parentOverviewSentence,
  parentQuestionLines,
  type ParentOverviewSummary,
} from "./parent-overview";

function summary(overrides: Partial<ParentOverviewSummary> = {}): ParentOverviewSummary {
  return {
    reading: false,
    documentsDone: 0,
    documentsTotal: 0,
    paperCount: 2,
    missingInside: 0,
    toReview: 0,
    papersToCome: 0,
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
    expect(parentOverviewSentence(summary({ missingInside: 1, toReview: 1, papersToCome: 1 }))).toBe(
      "Your papers are read. 1 thing in them needs an answer. One thing needs your eye. 1 paper we'd expect isn't here yet.",
    );
  });

  it("uses the plural clauses and skips zeros", () => {
    expect(parentOverviewSentence(summary({ missingInside: 4, papersToCome: 6 }))).toBe(
      "Your papers are read. 4 things in them need an answer. 6 papers we'd expect aren't here yet.",
    );
  });
});

describe("parentOverviewPrimary", () => {
  it("opens what's missing when a paper or something inside is waiting", () => {
    expect(parentOverviewPrimary(summary({ papersToCome: 1, toReview: 4 }))).toBe("missing");
    expect(parentOverviewPrimary(summary({ missingInside: 1 }))).toBe("missing");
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

describe("parentGaps", () => {
  const checklist = [
    { id: "G1", title: "Progress report", status: "not_in" },
    { id: "G2", title: "Meeting notes", status: "not_in" },
    { id: "G3", title: "Old report", status: "not_in" },
    { id: "G4", title: "Consent form", status: "in" },
  ];

  it("counts a missing paper that is also not in once, under papers", () => {
    const gaps = parentGaps(
      [
        { id: "gap-G1", kind: "missing", title: "Progress report" },
        { id: "request-G1", kind: "missing", title: "Progress report" },
        { id: "gap-blank", kind: "missing", title: "A score line was left blank" },
      ],
      checklist,
      null,
    );
    expect(gaps.papersToCome.map((item) => item.title)).toEqual(["Progress report", "Meeting notes", "Old report"]);
    expect(gaps.missingInside.map((item) => item.title)).toEqual(["A score line was left blank"]);
    expect(gaps.mightHelp).toEqual([]);
  });

  it("sends optional papers to might help and leaves them out of the papers to come", () => {
    const flags = flagsFromDocumentRows([
      { document: "Progress report", mode: "ask" },
      { document: "Meeting notes", mode: "ask" },
      { document: "Old report", mode: "ifYouHaveIt" },
      { document: "Enrollment record", mode: "never" },
    ]);
    const gaps = parentGaps(
      [{ id: "gap-G3", kind: "missing", title: "Old report" }],
      [...checklist, { id: "G5", title: "Enrollment record", status: "not_in" }],
      flags,
    );
    expect(gaps.mightHelp.map((item) => item.title)).toEqual(["Old report"]);
    expect(gaps.papersToCome.map((item) => item.title)).toEqual(["Progress report", "Meeting notes"]);
    expect(gaps.missingInside).toEqual([]);
    expect(parentOverviewSentence(summary({ papersToCome: gaps.papersToCome.length, missingInside: 0 }))).toBe(
      "Your papers are read. 2 papers we'd expect aren't here yet.",
    );
    expect(parentOverviewSentence(summary({ papersToCome: gaps.papersToCome.length }))).not.toMatch(/Old report|might help/);
  });

  it("keeps every not-in paper when the pack has no flag, without counting it twice", () => {
    expect(flagsFromDocumentRows([{ document: "Progress report", mode: null }])).toBeNull();
    const gaps = parentGaps(
      [
        { id: "gap-G1", kind: "missing", title: "Progress report" },
        { id: "request-G1", kind: "missing", title: "Progress report notice" },
      ],
      checklist,
      null,
    );
    expect(gaps.papersToCome).toHaveLength(3);
    expect(gaps.mightHelp).toEqual([]);
    expect(gaps.missingInside).toEqual([]);
  });

  it("keeps a missed source id off the paper list unless the title is that paper", () => {
    const gaps = parentGaps(
      [
        { id: "gap-other", kind: "missing", title: "A score line was left blank", checklistId: "not-a-paper" },
        { id: "gap-same", kind: "missing", title: "Progress report", checklistId: "not-a-paper" },
        { id: "loose", kind: "missing", title: "Meeting notes form" },
      ],
      checklist,
      null,
    );
    expect(gaps.missingInside.map((item) => item.title)).toEqual(["A score line was left blank"]);
    expect(gaps.papersToCome.map((item) => item.title)).toEqual(["Progress report", "Meeting notes", "Old report"]);
  });
});

describe("parentMissingPreview", () => {
  it("collapses papers into one row when they would pass three", () => {
    const inside = [{ id: "a", title: "A blank line" }];
    const papers = [
      { id: "p1", title: "One" },
      { id: "p2", title: "Two" },
      { id: "p3", title: "Three" },
      { id: "p4", title: "Four" },
    ];
    expect(parentMissingPreview(inside, papers)).toEqual([
      { kind: "inside", id: "a", title: "A blank line" },
      { kind: "papers", id: "papers-to-come", title: "4 papers we'd expect aren't here yet", count: 4 },
    ]);
  });
});

describe("parentQuestionLines", () => {
  it("shows the question and never the check statement", () => {
    const check = "The record is current: the study date falls within the record dates.";
    expect(
      parentQuestionLines(
        [{ statement: "Is this record still current?" }, { statement: check }],
        [check],
      ),
    ).toEqual(["Is this record still current?"]);
  });
});
