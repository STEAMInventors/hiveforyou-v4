import { describe, expect, it } from "vitest";

import {
  describeJudgmentDrop,
  dropInvalidJudgments,
  dropRepeatedSentences,
  judgmentFailureAfterRewrite,
  judgmentRewriteKeepsGrounding,
  type JudgmentGuardInput,
  type JudgmentRule,
} from "./judgment-guard";

const RULE: JudgmentRule = {
  id: "judgmentRule:gap-trend",
  basis: ["calculation:C9", "calculation:C8"],
  compute: "DIFFERENCE(calculation:C9, calculation:C8)",
  labels: [
    { name: "closes", max: -3, words: ["close", "closes", "closing", "narrow", "narrows", "catch up", "smaller"] },
    { name: "keeps", min: -3, max: 3, words: ["same", "keep", "keeps", "as far behind", "no closer", "unchanged"] },
    { name: "widens", min: 3, words: ["widen", "widens", "wider", "further behind", "fall further"] },
  ],
};

function guard(overrides: Partial<JudgmentGuardInput> = {}): JudgmentGuardInput {
  return {
    audience: "customer",
    judgmentBasis: [["calculation:C8", "calculation:C9"]],
    facts: [{ id: "F1", quote: "The score is 75.", valueAsWritten: "75" }],
    calculations: [
      { id: "calculation:C8", value: "8" },
      { id: "calculation:C9", value: "8" },
    ],
    checks: [{ id: "check:T0", verdict: "NOT_SHOWN" }],
    chains: [{ id: "chain:CH2", rows: 2 }],
    basisKinds: [
      { id: "calculation:C8", kind: "calculation" },
      { id: "calculation:C9", kind: "calculation" },
      { id: "check:T0", kind: "check" },
      { id: "chain:CH2", kind: "chain" },
      { id: "note:N4", kind: "note" },
      { id: "referenceTable:oral-reading-fluency-norms", kind: "referenceTable" },
    ],
    rules: [RULE],
    documentSettledCheckIds: [],
    ...overrides,
  };
}

function section(text: string, basis: string[] = ["calculation:C8", "calculation:C9"], factIds: string[] = ["F1"]) {
  return {
    heading: "The short version",
    paragraphs: [{ sentences: [{ text, factIds, kind: "judgment" as const, basis }] }],
  };
}

function reasons(text: string, input: Partial<JudgmentGuardInput> = {}, basis?: string[]) {
  const result = dropInvalidJudgments([section(text, basis)], guard(input));
  return { kept: result.sections[0]?.paragraphs.flatMap((paragraph) => paragraph.sentences) ?? [], dropped: result.dropped };
}

function dropped(
  reason: string,
  text: string,
  options: { section?: string; factIds?: string[]; basis?: string[] } = {},
) {
  return {
    reason,
    section: options.section ?? "The short version",
    text,
    factIds: options.factIds ?? ["F1"],
    basis: options.basis ?? ["calculation:C8", "calculation:C9"],
  };
}

describe("judgment guard", () => {
  it("keeps a judgment with verified facts and a present basis", () => {
    const result = reasons("The goal keeps the gap the same.");
    expect(result.dropped).toEqual([]);
    expect(result.kept.map((sentence) => sentence.text)).toEqual(["The goal keeps the gap the same."]);
  });

  it("drops a judgment for each of a through g and records the reason", () => {
    expect(reasons("The goal keeps the gap the same.", { judgmentBasis: [null] }).dropped).toEqual([
      dropped("a", "The goal keeps the gap the same."),
    ]);
    expect(reasons("The goal keeps the gap the same.", {}, ["calculation:C1"]).dropped).toEqual([
      dropped("a", "The goal keeps the gap the same.", { basis: ["calculation:C1"] }),
    ]);
    expect(reasons("The goal keeps the gap the same.", {}, ["calculation:C8", "calculation:C9"]).dropped[0]?.reason).not.toBe("a");
    const missingFact = dropInvalidJudgments(
      [{ heading: "H", paragraphs: [{ sentences: [{ text: "The goal keeps the gap the same.", factIds: [], kind: "judgment" as const, basis: ["calculation:C8", "calculation:C9"] }] }] }],
      guard(),
    );
    expect(missingFact.dropped).toEqual([
      dropped("b", "The goal keeps the gap the same.", { section: "H", factIds: [] }),
    ]);
    expect(reasons("The goal keeps the gap the same.", { facts: [] }).dropped).toEqual([
      dropped("b", "The goal keeps the gap the same."),
    ]);
    expect(reasons("The goal keeps the gap the same.", { calculations: [{ id: "calculation:C8", value: "8" }] }).dropped).toEqual([
      dropped("c", "The goal keeps the gap the same."),
    ]);
    expect(reasons("This plan is illegal and keeps the gap the same.").dropped).toEqual([
      dropped("d", "This plan is illegal and keeps the gap the same."),
    ]);
    const capped = dropInvalidJudgments(
      [
        {
          heading: "H",
          paragraphs: [
            {
              sentences: [
                { text: "The goal keeps the gap the same.", factIds: ["F1"], kind: "judgment" as const, basis: ["calculation:C8", "calculation:C9"] },
                { text: "It keeps the gap unchanged.", factIds: ["F1"], kind: "judgment" as const, basis: ["calculation:C8", "calculation:C9"] },
                { text: "It stays the same.", factIds: ["F1"], kind: "judgment" as const, basis: ["calculation:C8", "calculation:C9"] },
              ],
            },
          ],
        },
      ],
      guard(),
    );
    expect(capped.dropped).toEqual([dropped("e", "It stays the same.", { section: "H" })]);
    expect(capped.kept).toBe(2);
    expect(reasons("The plan adds 30 minutes a day and keeps the gap the same.").dropped).toEqual([
      dropped("f", "The plan adds 30 minutes a day and keeps the gap the same."),
    ]);
    expect(reasons("The goal closes the gap.").dropped).toEqual([dropped("g", "The goal closes the gap.")]);
  });

  it("accepts a number that appears in a cited fact and drops one that does not", () => {
    expect(reasons("The score of 75 keeps the gap the same.").dropped).toEqual([]);
    expect(reasons("The plan adds 30 minutes a day and keeps the gap the same.").dropped).toEqual([
      dropped("f", "The plan adds 30 minutes a day and keeps the gap the same."),
    ]);
  });

  it("keeps the same-gap read and drops a closing read when the difference is zero", () => {
    expect(reasons("The goal keeps the gap the same.").dropped).toEqual([]);
    expect(reasons("The goal closes the gap.").dropped).toEqual([dropped("g", "The goal closes the gap.")]);
  });

  it("reads rather than, instead of, and without as negation, and still rejects a closing read", () => {
    const norms = ["calculation:C4", "calculation:C8", "calculation:C9", "referenceTable:oral-reading-fluency-norms"];
    const note = ["calculation:C8", "calculation:C9", "note:N4"];
    const withBasis = (basis: string[]) => ({ judgmentBasis: [basis] });
    expect(reasons(
      "The target keeps the gap the same rather than closing it; raise at the meeting whether the goal is ambitious enough to make progress toward grade-level performance.",
      {
        ...withBasis(norms),
        calculations: [
          { id: "calculation:C4", value: "0.6" },
          { id: "calculation:C8", value: "8" },
          { id: "calculation:C9", value: "8" },
        ],
      },
      norms,
    ).dropped).toEqual([]);
    expect(reasons(
      "At the start of the plan, Maya was about as far behind typical second-grade readers as the goal would leave her at the end, so the gap stays the same size rather than closing.",
      withBasis(note),
      note,
    ).dropped).toEqual([]);
    expect(reasons("The goal keeps the gap instead of narrowing it.").dropped).toEqual([]);
    expect(reasons("The goal keeps her behind without closing the gap.").dropped).toEqual([]);
    expect(reasons("The goal closes the gap rather than keeping it the same.").dropped).toEqual([
      dropped("g", "The goal closes the gap rather than keeping it the same."),
    ]);
    expect(reasons("The goal closes the gap.").dropped).toEqual([dropped("g", "The goal closes the gap.")]);
  });

  it("reads a negated direction word as the opposite label", () => {
    expect(reasons("The goal won't close the gap.").dropped).toEqual([]);
    expect(reasons("The goal doesn't narrow the gap.").dropped).toEqual([]);
    const closes = reasons("The goal will not close the gap.", {
      calculations: [
        { id: "calculation:C8", value: "8" },
        { id: "calculation:C9", value: "0" },
      ],
    });
    expect(closes.dropped).toEqual([dropped("g", "The goal will not close the gap.")]);
  });

  it("drops every judgment that cites both gaps when one value is missing", () => {
    const result = reasons("The goal keeps the gap the same.", { calculations: [{ id: "calculation:C8", value: "8" }] });
    expect(result.kept).toEqual([]);
    expect(result.dropped).toEqual([dropped("c", "The goal keeps the gap the same.")]);
  });

  it("rejects a rewrite that changes the basis or the fact ids", () => {
    const sentence = { text: "The goal keeps the gap the same.", factIds: ["F1"], kind: "judgment" as const, basis: ["calculation:C8", "calculation:C9"] };
    expect(judgmentRewriteKeepsGrounding(sentence, { factIds: ["F1"], basis: ["calculation:C8", "calculation:C9"] })).toBe(true);
    expect(judgmentRewriteKeepsGrounding(sentence, { factIds: ["F2"], basis: ["calculation:C8", "calculation:C9"] })).toBe(false);
    expect(judgmentRewriteKeepsGrounding(sentence, { factIds: ["F1"], basis: ["calculation:C8"] })).toBe(false);
  });

  it("drops an exact repeat after normalising and counts it", () => {
    const result = dropRepeatedSentences([
      {
        paragraphs: [
          { sentences: [{ text: "Ask for the draft." }] },
          { sentences: [{ text: "ask for the draft" }] },
        ],
      },
    ]);
    expect(result.dropped).toBe(1);
    expect(result.sections[0]?.paragraphs).toHaveLength(1);
  });

  it("drops an exact repeat and a near-duplicate after the rewrite, and keeps a distinct sentence", () => {
    const first = "We didn't find a place in the plan that says who teaches the sessions.";
    const near = "We did not find a place in the plan that says who teaches those sessions.";
    const number = "A number would make it easier to see the gap.";
    const bring = "You can bring someone to the meeting.";
    const distinct = "The papers list the fee.";
    const result = dropRepeatedSentences([
      {
        paragraphs: [
          {
            sentences: [
              { text: first },
              { text: number },
              { text: bring },
              { text: "Ask who teaches the sessions." },
              { text: first },
              { text: number },
              { text: bring },
              { text: "Ask who teaches the sessions." },
              { text: near },
              { text: distinct },
            ],
          },
        ],
      },
    ]);
    const kept = result.sections[0]?.paragraphs.flatMap((paragraph) => paragraph.sentences.map((sentence) => sentence.text));
    expect(kept).toEqual([first, number, bring, "Ask who teaches the sessions.", distinct]);
    expect(result.dropped).toBe(5);
  });

  it("drops a missing-record judgment after a failed rewrite and keeps one that names the file", () => {
    const basis = ["check:S3", "chain:CH1"];
    const input: Partial<JudgmentGuardInput> = {
      judgmentBasis: [basis],
      checks: [{ id: "check:S3", verdict: "PARTLY_SHOWN" }],
      chains: [{ id: "chain:CH1", rows: 1, missing: true }],
      recordPhrases: [
        "not in the record provided",
        "in the record provided",
        "the record",
        "in the file",
        "the file",
        "in what was provided",
      ],
      documentSettledCheckIds: ["check:S3"],
      rules: [],
    };
    const missing = "Without these records, the eligibility documentation is incomplete for the SLD category.";
    const named = "The file does not show the SLD findings the regulation requires; if the district cannot produce them, this is the strongest procedural point.";
    const sentence = (text: string, sentenceBasis: string[] = basis) => ({
      text,
      factIds: ["F1"],
      kind: "judgment" as const,
      basis: sentenceBasis,
    });
    expect(judgmentFailureAfterRewrite(sentence(missing), missing, guard(input))).toBe("i");
    expect(judgmentFailureAfterRewrite(sentence(named), named, guard(input))).toBeNull();
    expect(judgmentFailureAfterRewrite(sentence("The goal keeps the gap the same.", ["calculation:C8", "calculation:C9"]), "The goal keeps the gap the same.", guard())).toBeNull();
  });

  it("requires a record phrase only for an absence that a missing document would settle", () => {
    const phrases = [
      "not in the record provided",
      "in the record provided",
      "the record",
      "in the file",
      "the file",
      "in what was provided",
    ];
    const confirm = "Confirm which plan the family is being asked to sign before doing anything else.";
    const programming = "This is the strongest programming gap because the need is documented in two places and the plan does not address it.";
    const parent = "The reading goal has clear numbers and a way to measure it, which is a strong start. But the testing also found that understanding what she reads is hard, and the plan doesn't have a goal for that yet.";
    const without = "Without these records, the eligibility documentation is incomplete.";
    const named = "The file does not show the exclusionary-factors review; if the district cannot produce it, this is the strongest procedural point.";
    const sentence = (text: string, basis: string[]) => ({ text, factIds: ["F1"], kind: "judgment" as const, basis });
    const settled = (basis: string[], extra: Partial<JudgmentGuardInput> = {}) =>
      guard({
        judgmentBasis: [basis],
        checks: [],
        chains: [],
        recordPhrases: phrases,
        documentSettledCheckIds: ["check:E4"],
        rules: [],
        ...extra,
      });
    expect(judgmentFailureAfterRewrite(sentence(confirm, ["check:T0"]), confirm, settled(["check:T0"]))).toBeNull();
    expect(judgmentFailureAfterRewrite(sentence(programming, ["check:G1"]), programming, settled(["check:G1"], { documentSettledCheckIds: [] }))).toBeNull();
    expect(judgmentFailureAfterRewrite(sentence(parent, ["check:G1"]), parent, settled(["check:G1"], { documentSettledCheckIds: [] }))).toBeNull();
    expect(judgmentFailureAfterRewrite(sentence(without, ["check:E4"]), without, settled(["check:E4"]))).toBe("i");
    expect(judgmentFailureAfterRewrite(sentence(named, ["check:E4"]), named, settled(["check:E4"]))).toBeNull();
    const menu = [{ id: "rankGroup:eligibility-record", checks: [{ id: "check:E4" }] }];
    expect(judgmentFailureAfterRewrite(
      sentence(without, ["rankGroup:eligibility-record"]),
      without,
      settled(["rankGroup:*"], { issueMenus: [menu] }),
    )).toBe("i");
  });

  it("cuts stored judgment text and the checker reason to 400 characters", () => {
    const long = "A".repeat(500);
    const recorded = describeJudgmentDrop("h", "Notes", { text: long, factIds: ["F1"], basis: ["note:N1"] }, { verdict: "UNSURE", reason: "B".repeat(500) });
    expect(recorded.text).toHaveLength(400);
    expect(recorded.checkerReason).toHaveLength(400);
    expect(recorded.checkerVerdict).toBe("UNSURE");
    expect(recorded.section).toBe("Notes");
    expect(recorded.factIds).toEqual(["F1"]);
    expect(recorded.basis).toEqual(["note:N1"]);
  });
});
