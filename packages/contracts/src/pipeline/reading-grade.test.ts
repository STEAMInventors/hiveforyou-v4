import { describe, expect, it } from "vitest";

import { formatReadingGradeLog, readingGrade } from "./reading-grade";

describe("readingGrade", () => {
  it("scores a short sentence below a long one", () => {
    const easy = readingGrade("The cat sat on the mat.");
    const hard = readingGrade(
      "The authorization documentation requires additional verification before the organization releases the information.",
    );
    expect(easy).toBeCloseTo(-1.45, 2);
    expect(hard).toBeGreaterThan(easy);
    expect(hard).toBeGreaterThan(8);
  });

  it("counts a fragment as one sentence and empty text as zero", () => {
    expect(readingGrade("")).toBe(0);
    expect(readingGrade("   ")).toBe(0);
    expect(readingGrade("One clear idea")).toBeCloseTo(readingGrade("One clear idea."), 5);
  });

  it("formats section grades and the average without the words", () => {
    const field = formatReadingGradeLog([4.24, 6.18]);
    expect(field).toBe("1:4.2,2:6.2,avg:5.2");
    expect(field).not.toMatch(/[A-Za-z]{4}/);
  });
});
