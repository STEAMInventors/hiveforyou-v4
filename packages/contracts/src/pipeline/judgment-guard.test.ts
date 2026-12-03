import { describe, expect, it } from "vitest";

import {
  dropInvalidJudgments,
  dropRepeatedSentences,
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

describe("judgment guard", () => {
  it("keeps a judgment with verified facts and a present basis", () => {
    const result = reasons("The goal keeps the gap the same.");
    expect(result.dropped).toEqual([]);
    expect(result.kept.map((sentence) => sentence.text)).toEqual(["The goal keeps the gap the same."]);
  });

  it("drops a judgment for each of a through g and records the reason", () => {
    expect(reasons("The goal keeps the gap the same.", { judgmentBasis: [null] }).dropped).toEqual([{ reason: "a" }]);
    expect(reasons("The goal keeps the gap the same.", {}, ["calculation:C1"]).dropped).toEqual([{ reason: "a" }]);
    expect(reasons("The goal keeps the gap the same.", {}, ["calculation:C8", "calculation:C9"]).dropped[0]?.reason).not.toBe("a");
    const missingFact = dropInvalidJudgments(
      [{ heading: "H", paragraphs: [{ sentences: [{ text: "The goal keeps the gap the same.", factIds: [], kind: "judgment" as const, basis: ["calculation:C8", "calculation:C9"] }] }] }],
      guard(),
    );
    expect(missingFact.dropped).toEqual([{ reason: "b" }]);
    expect(reasons("The goal keeps the gap the same.", { facts: [] }).dropped).toEqual([{ reason: "b" }]);
    expect(reasons("The goal keeps the gap the same.", { calculations: [{ id: "calculation:C8", value: "8" }] }).dropped).toEqual([{ reason: "c" }]);
    expect(reasons("This plan is illegal and keeps the gap the same.").dropped).toEqual([{ reason: "d" }]);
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
    expect(capped.dropped).toEqual([{ reason: "e" }]);
    expect(capped.kept).toBe(2);
    expect(reasons("The plan adds 30 minutes a day and keeps the gap the same.").dropped).toEqual([{ reason: "f" }]);
    expect(reasons("The goal closes the gap.").dropped).toEqual([{ reason: "g" }]);
  });

  it("accepts a number that appears in a cited fact and drops one that does not", () => {
    expect(reasons("The score of 75 keeps the gap the same.").dropped).toEqual([]);
    expect(reasons("The plan adds 30 minutes a day and keeps the gap the same.").dropped).toEqual([{ reason: "f" }]);
  });

  it("keeps the same-gap read and drops a closing read when the difference is zero", () => {
    expect(reasons("The goal keeps the gap the same.").dropped).toEqual([]);
    expect(reasons("The goal closes the gap.").dropped).toEqual([{ reason: "g" }]);
  });

  it("drops every judgment that cites both gaps when one value is missing", () => {
    const result = reasons("The goal keeps the gap the same.", { calculations: [{ id: "calculation:C8", value: "8" }] });
    expect(result.kept).toEqual([]);
    expect(result.dropped).toEqual([{ reason: "c" }]);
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
});
