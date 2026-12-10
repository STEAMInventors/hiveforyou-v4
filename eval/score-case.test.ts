import { describe, expect, it } from "vitest";

import type { CanonicalChecklistItem, CanonicalGap, CanonicalStudy } from "@hiveforyou/contracts";

import { scoreCase, type EvalCaseKey, type ScoreCaseInput, type ScorePackSource } from "./tools/score-case.mts";

function study(partial: Partial<CanonicalStudy> = {}): CanonicalStudy {
  return {
    schema: "hive.canonical-study/1",
    documents: [],
    spineSource: null,
    spine: [],
    outsideSpine: [],
    conflicts: [],
    timeline: [],
    gaps: [],
    domainLabel: "",
    checklist: [],
    calculations: [],
    ...partial,
  };
}

function gap(partial: Partial<CanonicalGap> & Pick<CanonicalGap, "id" | "title">): CanonicalGap {
  return {
    statement: partial.title,
    relatedSpineIds: [],
    kind: "REQUESTABLE_DOCUMENT",
    why: "",
    holder: "",
    holderType: null,
    when: null,
    basisType: "USUALLY_EXPECTED",
    relatedFactIds: [],
    ...partial,
  };
}

function key(partial: Partial<EvalCaseKey> = {}): EvalCaseKey {
  return {
    schema: "hive.eval-case/1",
    caseId: "sample",
    packId: "sample-pack",
    packVersion: "0.0.1",
    intent: "",
    files: [],
    stage: "SAMPLE",
    chapterRecorded: false,
    checks: {},
    missingDocuments: [],
    allowedExtraMissing: [],
    mustNotBeMissing: [],
    timeline: [],
    calculations: {},
    conflicts: [],
    customerReportMustNot: [],
    ...partial,
  };
}

const pack: ScorePackSource = {
  definitions: [
    {
      kind: "document",
      id: "document:alpha",
      label: "Alpha paper",
      aliases: ["alpha form"],
      plainLabel: "the alpha",
      settlesCheckIds: ["check:A1"],
    },
    {
      kind: "document",
      id: "document:beta",
      label: "Beta paper",
      aliases: [],
      plainLabel: "the beta",
      settlesCheckIds: ["check:B1"],
    },
    {
      kind: "document",
      id: "document:gamma",
      label: "Gamma paper",
      aliases: ["gamma slip"],
      plainLabel: "the gamma",
      settlesCheckIds: ["check:G1"],
    },
    {
      kind: "document",
      id: "document:left-copy",
      label: "Left copy",
      aliases: [],
      settlesCheckIds: ["check:L1"],
    },
    {
      kind: "document",
      id: "document:right-copy",
      label: "Right copy",
      aliases: [],
      settlesCheckIds: ["check:R1"],
    },
  ],
};

function score(partial: Partial<ScoreCaseInput> & Pick<ScoreCaseInput, "caseKey">): ReturnType<typeof scoreCase> {
  return scoreCase({
    packSource: pack,
    study: study(),
    fileNameBySourceDocumentId: { "doc-1": "a.pdf", "doc-2": "b.pdf", "doc-3": "c.pdf" },
    sourceDocumentIdByFactId: { f1: "doc-1", f2: "doc-2", f3: "doc-3" },
    customerReportText: null,
    ...partial,
  });
}

describe("scoreCase checks", () => {
  it("accepts a verdict with or without the check prefix and marks a miss absent", () => {
    const hit = score({
      caseKey: key({ checks: { "check:A1": ["SHOWN", "PARTLY_SHOWN"] } }),
      study: study({ checklist: [{ checkId: "A1", verdict: "PARTLY_SHOWN", factIds: [], note: "" }] }),
    });
    expect(hit.checks.items).toEqual([{ id: "A1", expected: ["SHOWN", "PARTLY_SHOWN"], actual: "PARTLY_SHOWN", ok: true }]);
    expect(hit.checks.accuracy).toBe(1);

    const miss = score({
      caseKey: key({ checks: { B1: ["SHOWN"], C1: ["NOT_SHOWN"] } }),
      study: study({
        checklist: [{ checkId: "check:B1", verdict: "NOT_SHOWN", factIds: [], note: "" } satisfies CanonicalChecklistItem],
      }),
    });
    expect(miss.checks.items.map((item) => [item.id, item.actual, item.ok])).toEqual([
      ["B1", "NOT_SHOWN", false],
      ["C1", "ABSENT", false],
    ]);
    expect(miss.checks.accuracy).toBe(0);
  });
});

describe("scoreCase missing documents", () => {
  it("maps by check overlap before title, then by a title that contains a name", () => {
    const result = score({
      caseKey: key({ missingDocuments: ["alpha", "gamma"], allowedExtraMissing: ["beta"] }),
      study: study({
        gaps: [
          gap({ id: "X1", title: "Beta paper", settlesCheckIds: ["A1"] }),
          gap({ id: "X2", title: "Please send the  Gamma Slip" }),
        ],
      }),
    });
    expect(result.missing.expected.map((entry) => [entry.label, entry.found])).toEqual([
      ["alpha", true],
      ["gamma", true],
    ]);
    expect(result.missing.recall).toBe(1);
    expect(result.missing.falseMissing).toEqual([]);
    expect(result.missing.unmapped).toEqual([]);
  });

  it("counts an any-of entry when one of the documents is asked for, and misses when neither is", () => {
    const hit = score({
      caseKey: key({ missingDocuments: [["left-copy", "right-copy"]] }),
      study: study({ gaps: [gap({ id: "X1", title: "Right copy" })] }),
    });
    expect(hit.missing.expected).toEqual([{ label: "left-copy | right-copy", documentIds: ["left-copy", "right-copy"], found: true }]);
    expect(hit.missing.recall).toBe(1);

    const miss = score({
      caseKey: key({ missingDocuments: [["left-copy", "right-copy"]] }),
      study: study({ gaps: [gap({ id: "X1", title: "Alpha paper" })] }),
    });
    expect(miss.missing.expected[0]?.found).toBe(false);
    expect(miss.missing.recall).toBe(0);
    expect(miss.missing.falseMissing.map((item) => item.documentId)).toEqual(["alpha"]);
  });

  it("recalls 1 when nothing is expected, and lists a forbidden or unknown request without counting an unmapped gap", () => {
    const none = score({ caseKey: key({ missingDocuments: [] }), study: study() });
    expect(none.missing.recall).toBe(1);

    const result = score({
      caseKey: key({
        missingDocuments: ["alpha"],
        allowedExtraMissing: ["beta"],
        mustNotBeMissing: ["gamma"],
      }),
      study: study({
        gaps: [
          gap({ id: "X1", title: "Gamma paper" }),
          gap({ id: "X2", title: "Beta paper" }),
          gap({ id: "X3", title: "Some other paper" }),
          gap({ id: "X4", title: "A note", kind: "OBSERVATION" }),
        ],
      }),
    });
    expect(result.missing.expected[0]?.found).toBe(false);
    expect(result.missing.falseMissing.map((item) => item.documentId)).toEqual(["gamma"]);
    expect(result.missing.unmapped).toEqual([{ gapId: "X3", title: "Some other paper" }]);
  });
});

describe("scoreCase timeline", () => {
  it("finds the date and the file, and keeps a date whose fact is in another file", () => {
    const hit = score({
      caseKey: key({ timeline: [{ date: "2026-10-26", file: "a.pdf" }] }),
      study: study({ timeline: [{ date: "2026-10-26", asWritten: "October 26, 2026", statement: "", factIds: ["f1"] }] }),
    });
    expect(hit.timeline).toEqual([{ date: "2026-10-26", file: "a.pdf", dateFound: true, sourceFound: true }]);

    const miss = score({
      caseKey: key({
        timeline: [
          { date: "2026-10-26", file: "b.pdf" },
          { date: "2026-11-01", file: "a.pdf" },
        ],
      }),
      study: study({ timeline: [{ date: "2026-10-26", asWritten: "October 26, 2026", statement: "", factIds: ["f1"] }] }),
    });
    expect(miss.timeline).toEqual([
      { date: "2026-10-26", file: "b.pdf", dateFound: true, sourceFound: false },
      { date: "2026-11-01", file: "a.pdf", dateFound: false, sourceFound: false },
    ]);
  });
});

describe("scoreCase calculations", () => {
  it("matches a dollar amount after stripping symbols and an ISO date exactly", () => {
    const hit = score({
      caseKey: key({ calculations: { "calculation:C1": "108860", "calculation:C2": "2026-10-26" } }),
      study: study({
        calculations: [
          { id: "C1", value: "$108,860", outcome: "COMPUTED" },
          { id: "calculation:C2", value: "2026-10-26", outcome: "COMPUTED" },
        ],
      }),
    });
    expect(hit.calculations.map((item) => [item.id, item.actual, item.ok])).toEqual([
      ["calculation:C1", "$108,860", true],
      ["calculation:C2", "2026-10-26", true],
    ]);

    const miss = score({
      caseKey: key({ calculations: { "calculation:C1": "108860", "calculation:C2": "2026-10-26" } }),
      study: study({
        calculations: [
          { id: "calculation:C1", value: "$100", outcome: "COMPUTED" },
          { id: "C2", value: "2026-10-27", outcome: "COMPUTED" },
        ],
      }),
    });
    expect(miss.calculations.map((item) => item.ok)).toEqual([false, false]);
    expect(miss.calculations[1]?.actual).toBe("2026-10-27");
  });

  it("treats a calculation that was not computed as absent", () => {
    const result = score({
      caseKey: key({ calculations: { "calculation:C9": "10" } }),
      study: study({ calculations: [{ id: "calculation:C9", value: "10", outcome: "MISSING_INPUTS" }] }),
    });
    expect(result.calculations[0]).toEqual({ id: "calculation:C9", expected: "10", actual: "ABSENT", ok: false });
  });
});

describe("scoreCase conflicts and duplicates", () => {
  it("accepts a study conflict or a checklist conflict that cites two expected files", () => {
    const fromStudy = score({
      caseKey: key({ conflicts: [{ about: "balance", files: ["a.pdf", "b.pdf"] }] }),
      study: study({ conflicts: [{ id: "C1", statement: "differs", factIds: ["f1", "f2"] }] }),
    });
    expect(fromStudy.conflicts[0]?.ok).toBe(true);

    const fromChecklist = score({
      caseKey: key({ conflicts: [{ about: "balance", files: ["A.pdf", "c.pdf"] }] }),
      study: study({
        checklist: [{ checkId: "Q1", verdict: "CONFLICT", factIds: ["f1", "f3"], note: "" }],
      }),
    });
    expect(fromChecklist.conflicts[0]?.ok).toBe(true);

    const miss = score({
      caseKey: key({ conflicts: [{ about: "balance", files: ["a.pdf", "b.pdf"] }] }),
      study: study({ conflicts: [{ id: "C1", statement: "differs", factIds: ["f1"] }] }),
    });
    expect(miss.conflicts[0]?.ok).toBe(false);
  });

  it("lists duplicate pairs and does not score them", () => {
    const result = score({
      caseKey: key({ duplicates: [["one.pdf", "one-copy.pdf"]] }),
      study: study(),
    });
    expect(result.duplicates).toEqual([["one.pdf", "one-copy.pdf"]]);
    expect(result.errors).toEqual([]);
  });
});

describe("scoreCase report", () => {
  it("flags a whole-word phrase and ignores a phrase that is only part of a longer word", () => {
    const hit = score({
      caseKey: key({ customerReportMustNot: ["final plan", "plan"] }),
      customerReportText: "Read the final plan today.",
      study: study(),
    });
    expect(hit.report).toEqual({ violations: ["final plan", "plan"] });

    const miss = score({
      caseKey: key({ customerReportMustNot: ["plan"] }),
      customerReportText: "The planning note is attached.",
      study: study(),
    });
    expect(miss.report).toEqual({ violations: [] });
  });

  it("returns no report when there is no text", () => {
    const result = score({
      caseKey: key({ customerReportMustNot: ["plan"] }),
      customerReportText: null,
      study: study(),
    });
    expect(result.report).toBeNull();
  });
});

describe("scoreCase errors", () => {
  it("records no study and scores the key as missed", () => {
    const result = score({
      caseKey: key({
        checks: { A1: ["SHOWN"] },
        missingDocuments: ["alpha"],
        timeline: [{ date: "2026-01-01", file: "a.pdf" }],
        calculations: { "calculation:C1": "1" },
        conflicts: [{ about: "balance", files: ["a.pdf", "b.pdf"] }],
      }),
      study: null,
    });
    expect(result.errors).toEqual(["no study"]);
    expect(result.checks.items[0]?.actual).toBe("ABSENT");
    expect(result.missing.expected[0]?.found).toBe(false);
    expect(result.timeline[0]?.dateFound).toBe(false);
    expect(result.calculations[0]?.ok).toBe(false);
    expect(result.conflicts[0]?.ok).toBe(false);
  });
});
