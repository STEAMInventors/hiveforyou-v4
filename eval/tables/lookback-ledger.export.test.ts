import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { defaultTableView, tableRowKeys, validateTableSpec, type TableSpec } from "../../packages/contracts/src/index";
import { buildSourcesCsv, buildTableCsv } from "../../apps/web/src/server/tables/table-export-build";

import { runRecorded } from "./recorded-harness";

function specOf(): TableSpec {
  const validated = validateTableSpec(JSON.parse(readFileSync(join(resolve(import.meta.dirname), "templates", "lookback-ledger.json"), "utf8")));
  if (!validated.ok) throw new Error(validated.errors.join("\n"));
  return validated.value;
}

describe("lookback-ledger export", () => {
  it("picks 3000.00 for P1, unticks P10, and exports the adjusted total", () => {
    const recorded = runRecorded("lookback-ledger", "medicaid-lookback", "2026-02-02");
    const spec = specOf();
    const keys = tableRowKeys(spec, recorded.table);
    const p1 = recorded.table.rows.findIndex((row) => row.cells.amount?.candidates?.some((candidate) => candidate.display === "3000.00"));
    const p10 = recorded.table.rows.findIndex((row) => row.cells.date?.value === "2025-10-10" && row.cells.amount?.value === 500);
    expect(p1).toBeGreaterThanOrEqual(0);
    expect(p10).toBeGreaterThanOrEqual(0);
    const view = defaultTableView(spec);
    view.picks = { [keys[p1]!]: { amount: "3000.00" } };
    view.excludedRows = [keys[p10]!];
    const table = buildTableCsv(spec, recorded.table, view);
    const data = table.csv.split("\r\n").filter((line) => line !== "").slice(1);
    expect(data).toHaveLength(9);
    expect(data[0]).toContain("3000.00");
    expect(data[0]).toContain("02/09/2024");
    expect(data.some((line) => line.includes("10/10/2025"))).toBe(false);
    expect(table.applied.totals.find((total) => total.label === "Total listed")?.value).toBe(33490.18);
    const sources = buildSourcesCsv(spec, table.applied, view.dateFormat, false).split("\r\n").filter((line) => line !== "");
    expect(sources[0]).toBe("Row,Column,Value,Document,Page,Quote");
    const numbers = sources.slice(1).map((line) => Number(line.split(",")[0]));
    expect(numbers.every((number) => number >= 1 && number <= data.length)).toBe(true);
    expect(sources.some((line) => line.startsWith("1,Amount,3000.00,"))).toBe(true);
  });
});
