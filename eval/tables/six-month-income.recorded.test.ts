import { describe, expect, it } from "vitest";

import { runRecorded } from "./recorded-harness";

describe("six-month-income recorded answers", () => {
  const { table, reasons, golden } = runRecorded("six-month-income", "bankruptcy-intake", "2026-03-16");

  it("matches the golden and the ticket totals", () => {
    expect(golden.rowCount).toBe(19);
    expect(golden.totals["Total in the six months"]).toBe(23858.25);
    expect(golden.totals["Monthly average (six months)"]).toBe(3976.38);
    expect(golden.totals["Wages in the six months"]).toBe(21758.25);
    const dates = table.rows.map((row) => row.cells.payDate?.display);
    expect(dates).not.toContain("2025-08-15");
    expect(dates).not.toContain("2026-03-13");
    expect(dates).not.toContain("2026-03-01");
  });

  it("drops a row that is missing required gross", () => {
    expect(reasons["required_missing:gross"]).toBeGreaterThan(0);
  });
});
