import { describe, expect, it } from "vitest";

import { runRecorded } from "./recorded-harness";

describe("services-across-plans recorded answers", () => {
  const { table, reasons, golden } = runRecorded("services-across-plans", "special-ed-history", null);

  it("matches the golden and the two change strings", () => {
    expect(golden.rowCount).toBe(10);
    const changes = table.rows.map((row) => row.change);
    expect(changes).toContain("changed: Minutes 150 → 120; Per week → month");
    expect(changes).toContain("changed: Minutes 120 → 90; Per month → week");
    expect(changes.filter((change) => change === "removed")).toHaveLength(1);
    const changed = table.rows.find((row) => row.change === "changed: Minutes 150 → 120; Per week → month");
    expect(changed?.cells.minutes?.display).toBe("120");
    expect(changed?.cells.minutesPerWeek?.display).toBe("27.69");
    expect(table.rows.some((row) => row.cells.minutes?.asWritten === "27.69")).toBe(false);
  });

  it("drops minutes the model computed instead of reading", () => {
    expect(reasons.cell_not_in_quote).toBeGreaterThan(0);
    expect(reasons["required_missing:minutes"]).toBeGreaterThan(0);
  });
});