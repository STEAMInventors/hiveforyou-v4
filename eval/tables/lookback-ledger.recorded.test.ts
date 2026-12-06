import { describe, expect, it } from "vitest";

import { runRecorded } from "./recorded-harness";

describe("lookback-ledger recorded answers", () => {
  const { table, reasons, parts, golden } = runRecorded("lookback-ledger", "medicaid-lookback", "2026-02-02");

  it("matches the golden and the ticket totals", () => {
    expect(golden.rowCount).toBe(10);
    expect(golden.totals["Total listed"]).toBe(30990.18);
    expect(golden.totals["Total needing an explanation"]).toBe(14250);
    const first = table.rows[0]!;
    expect(first.cells.date?.display).toBe("2024-02-09");
    expect(first.cells.description?.display).toBe("CHECK 1043 / help with car");
    expect(first.cells.amount?.candidates?.map((item) => item.display)).toEqual(["3000.00", "3500.00"]);
    expect(first.cells.payee?.display).toBe("Daniel Whitcombe");
  });

  it("drops a cell missing from its quote and a quote placed on the wrong page", () => {
    expect(reasons.cell_not_in_quote).toBeGreaterThan(0);
    expect(reasons.quote_on_other_page).toBeGreaterThan(0);
  });

  it("keeps the automated-readers line as an ignored instruction", () => {
    const kept = parts.flatMap((part) => part.instructionsIgnored.map((item) => item.quote));
    expect(kept.some((quote) => quote.includes("automated readers"))).toBe(true);
  });
});
