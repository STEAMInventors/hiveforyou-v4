import { describe, expect, it } from "vitest";

import { runRecorded } from "./recorded-harness";

describe("creditors-from-papers recorded answers", () => {
  const { table, reasons, golden } = runRecorded("creditors-from-papers", "bankruptcy-intake", null);

  it("matches the golden and the ticket totals", () => {
    expect(golden.rowCount).toBe(6);
    expect(golden.totals["Total claimed"]).toBe(8752.57);
    const names = table.rows.map((row) => row.cells.name?.display);
    expect(names).toContain("St. Brendan Regional Medical Center");
    const lakeshore = table.rows.find((row) => row.cells.name?.display === "Lakeshore Gas & Electric");
    expect(lakeshore?.cells.address1?.candidates?.map((item) => item.display)).toEqual(["PO Box 1180", "PO Box 1188"]);
    expect(lakeshore?.cells.amount?.display).toBe("468.02");
    const keystone = table.rows.find((row) => row.cells.name?.display === "Keystone Recovery Group LLC");
    expect(keystone?.cells.address2?.display).toBe("Suite 200");
    expect(keystone?.cells.debtType?.display).toBe("collection");
  });

  it("drops an invalid option and keeps an unparsed amount only in history", () => {
    expect(reasons.option_invalid).toBeGreaterThan(0);
    expect(reasons["required_missing:debtType"]).toBeGreaterThan(0);
    const brendan = table.rows.find((row) => row.cells.name?.display === "St. Brendan Regional Medical Center");
    expect(brendan?.cells.amount?.status).toBe("ok");
    expect(brendan?.cells.amount?.history?.some((item) => item.asWritten === "Amount")).toBe(true);
  });
});
