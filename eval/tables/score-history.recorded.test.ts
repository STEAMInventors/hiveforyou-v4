import { describe, expect, it } from "vitest";

import { runRecorded } from "./recorded-harness";

describe("score-history recorded answers", () => {
  const { table, reasons, golden } = runRecorded("score-history", "special-ed-history", null);

  it("matches the golden, including the planted score conflict", () => {
    expect(golden.rowCount).toBe(13);
    const conflict = table.rows.find((row) => row.cells.score?.status === "conflict");
    expect(conflict?.cells.score?.candidates?.map((item) => item.display)).toEqual(["84", "87"]);
    const grade = table.rows.find((row) => row.cells.scoreType?.display === "grade equivalent");
    expect(grade?.cells.score?.display).toBe("2.4");
    const percentile = table.rows.find((row) => row.cells.scoreType?.display === "percentile");
    expect(percentile?.cells.score?.display).toBe("12");
  });

  it("drops a score that is not in its quote", () => {
    expect(reasons.cell_not_in_quote).toBeGreaterThan(0);
    expect(reasons["required_missing:score"]).toBeGreaterThan(0);
  });
});
