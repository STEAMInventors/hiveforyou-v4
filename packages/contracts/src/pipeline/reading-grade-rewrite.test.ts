import { describe, expect, it } from "vitest";

import {
  acceptReadingGradeRewrite,
  applyReadingGradeRewrites,
  cutAtSentenceBoundary,
  offendingReadingSentences,
} from "./reading-grade";

describe("reading grade enforcement", () => {
  const target = 7;

  it("flags a spelled number, a banned word, and a sentence far above the grade", () => {
    const sections = [
      {
        heading: "Notes",
        sentences: [
          { text: "The fee is forty two dollars.", factIds: ["F1"] },
          { text: "The study lists one fee.", factIds: ["F2"] },
          { text: "The fee is 42.", factIds: ["F3"] },
        ],
      },
    ];
    const flagged = offendingReadingSentences(sections, target);
    expect(flagged.map((row) => row.factIds[0])).toEqual(expect.arrayContaining(["F1", "F2"]));
    expect(flagged.find((row) => row.factIds[0] === "F1")?.reason).toContain("numeral");
    expect(flagged.find((row) => row.factIds[0] === "F2")?.reason).toContain("banned");
    expect(flagged.find((row) => row.factIds[0] === "F3")).toBeUndefined();
  });

  it("accepts a rewrite only when the fact ids match and the sentence no longer offends", () => {
    expect(acceptReadingGradeRewrite(["F1"], { text: "The fee is 42.", factIds: ["F1"] }, target)).toBe(true);
    expect(acceptReadingGradeRewrite(["F1"], { text: "The fee is 42.", factIds: ["F2"] }, target)).toBe(false);
    expect(acceptReadingGradeRewrite(["F1"], { text: "The study lists 42.", factIds: ["F1"] }, target)).toBe(false);
    const applied = applyReadingGradeRewrites(
      [{ heading: "Notes", sentences: [{ text: "The fee is forty two.", factIds: ["F1"] }, { text: "The study lists one fee.", factIds: ["F2"] }] }],
      [
        { sectionHeading: "Notes", index: 0, text: "The fee is 42.", factIds: ["F1"] },
        { sectionHeading: "Notes", index: 1, text: "The study still lists one fee.", factIds: ["F2"] },
      ],
      target,
    );
    expect(applied.rewritten).toBe(1);
    expect(applied.kept).toBe(1);
    expect(applied.sections[0]?.sentences[0]?.text).toBe("The fee is 42.");
    expect(applied.sections[0]?.sentences[1]?.text).toBe("The study lists one fee.");
  });

  it("cuts a missing note on a sentence boundary and never adds an ellipsis", () => {
    const long = "The form is missing. ".repeat(20);
    const cut = cutAtSentenceBoundary(long, 200);
    expect(cut.endsWith(".")).toBe(true);
    expect(cut.includes("…")).toBe(false);
    expect(cut.length).toBeLessThanOrEqual(200);
    const one = cutAtSentenceBoundary(`${"word ".repeat(80).trim()}.`, 40);
    expect(one.includes("…")).toBe(false);
    expect(one.length).toBeLessThanOrEqual(40);
  });
});
