import { describe, expect, it } from "vitest";

import { assembleTable, displayOf, selectNonOverlappingParts, type ExtractedCell } from "./table-assemble";
import { validateTableSpec, type TableSpec } from "./table-spec";
import type { TablePart, VerifiedCell, VerifiedRow } from "./table-verify";

function specOf(raw: Record<string, unknown>): TableSpec {
  const validated = validateTableSpec({
    schema: "hive.table-spec/1",
    id: "shipments",
    title: "Shipments",
    rowIs: "one shipment",
    shape: "party",
    ...raw,
  });
  if (!validated.ok) throw new Error(validated.errors.join("\n"));
  return validated.value;
}

function verified(value: string | number, quote = "line"): VerifiedCell {
  return { value, asWritten: String(value), status: "ok", flags: [], source: { page: 1, quote } };
}

function row(cells: Record<string, VerifiedCell>, position = 0): VerifiedRow {
  return { cells, evidence: [{ page: cells.name?.source.page ?? 1, quote: "line" }], position };
}

function part(documentId: string, fileName: string, rows: VerifiedRow[], pageRange = "1", documentDate: string | null = null): TablePart {
  return {
    documentId,
    fileName,
    pageRange,
    pagesGiven: [1],
    documentDate,
    rows,
    pagesWithNoRows: [],
    instructionsIgnored: [],
    stats: {
      rowsProposed: rows.length,
      rowsKept: rows.length,
      cellsProposed: rows.length,
      cellsKept: rows.length,
      droppedByReason: {},
      malformed: {},
    },
  };
}

const documents = [
  { documentId: "doc-a", fileName: "a.txt", totalPages: 1 },
  { documentId: "doc-b", fileName: "b.txt", totalPages: 1 },
];

describe("assembleTable", () => {
  const party = specOf({
    columns: [
      { key: "name", header: "Name", type: "text", source: "read", required: true },
      { key: "account", header: "Account", type: "text", source: "read" },
      { key: "amount", header: "Amount", type: "money", source: "read" },
      { key: "when", header: "When", type: "date", source: "read" },
      { key: "note", header: "Note", type: "text", source: "read" },
      { key: "place", header: "Place", type: "text", source: "read" },
      { key: "kind", header: "Kind", type: "option", source: "classify", options: ["box", "crate", "other"] },
    ],
    merge: {
      by: ["name", "account"],
      policies: {
        amount: { policy: "latest_by", by: "when" },
        when: { policy: "earliest" },
        note: { policy: "join" },
        kind: { policy: "prefer_not", value: "other" },
      },
    },
    sort: [{ column: "name", direction: "asc" }],
    totals: [{ label: "Claimed", column: "amount", op: "sum" }],
  });

  it("merges on a folded key, keeps the first display, and applies policies", () => {
    const table = assembleTable(party, null, documents, [
      part("doc-a", "a.txt", [row({
        name: { ...verified("St. Brendan Center"), source: { page: 1, quote: "St. Brendan Center" } },
        account: verified("1180"),
        amount: verified(412.77),
        when: verified("2025-11-04"),
        note: verified("first note"),
        place: verified("dock"),
        kind: verified("other"),
      })]),
      part("doc-b", "b.txt", [row({
        name: { ...verified("ST. BRENDAN CENTER"), source: { page: 2, quote: "ST. BRENDAN CENTER" } },
        account: verified("1180"),
        amount: verified(468.02),
        when: verified("2026-02-20"),
        note: verified("second note"),
        place: verified("dock"),
        kind: verified("box"),
      })]),
    ]);
    expect(table.rows).toHaveLength(1);
    expect(table.rows[0]?.cells.name?.display).toBe("St. Brendan Center");
    expect(table.rows[0]?.cells.amount?.value).toBe(468.02);
    expect(table.rows[0]?.cells.amount?.history?.[0]?.value).toBe(412.77);
    expect(table.rows[0]?.cells.when?.value).toBe("2025-11-04");
    expect(table.rows[0]?.cells.note?.display).toBe("first note / second note");
    expect(table.rows[0]?.cells.kind?.value).toBe("box");
    expect(table.stats.rowsMerged).toBe(1);
    expect(table.totals[0]?.value).toBe(468.02);
  });

  it("conflicts when displays differ and never merges an empty key", () => {
    const table = assembleTable(party, null, documents, [
      part("doc-a", "a.txt", [
        row({ name: verified("Lakeshore"), account: verified(""), amount: verified(10), when: verified("2026-01-01"), note: verified("po box 1180"), place: verified("dock"), kind: verified("box") }, 0),
        row({ name: verified("Lakeshore"), account: verified(""), amount: verified(12), when: verified("2026-02-01"), note: verified("po box 1188"), place: verified("dock"), kind: verified("box") }, 1),
      ]),
    ]);
    expect(table.rows).toHaveLength(2);
    const conflicted = assembleTable(party, null, documents, [
      part("doc-a", "a.txt", [row({ name: verified("Lakeshore"), account: verified("9"), amount: verified(10), when: verified("2026-01-01"), note: verified("same"), place: verified("PO Box 1180"), kind: verified("box") })]),
      part("doc-b", "b.txt", [row({ name: verified("Lakeshore"), account: verified("9"), amount: verified(10), when: verified("2026-01-01"), note: verified("same"), place: verified("PO Box 1188"), kind: verified("box") })]),
    ]);
    expect(conflicted.rows[0]?.cells.place?.status).toBe("conflict");
    expect(conflicted.rows[0]?.cells.place?.candidates?.map((item) => item.display)).toEqual(["PO Box 1180", "PO Box 1188"]);
    expect(conflicted.conflicts).toEqual([{ rowId: "R001", column: "place" }]);
  });

  it("filters by amount, skips a conflict that no candidate passes, and sums the rest", () => {
    const ledger = specOf({
      shape: "transaction",
      caseDate: { label: "Opened", required: true },
      columns: [
        { key: "when", header: "When", type: "date", source: "read", required: true },
        { key: "amount", header: "Amount", type: "money", source: "read", required: true },
        { key: "detail", header: "Detail", type: "text", source: "read", required: true },
        { key: "kind", header: "Kind", type: "option", source: "classify", options: ["cash", "transfer"], required: true },
        { key: "explain", header: "Explain", type: "yesno", source: "computed", compute: { op: "is_one_of", column: "kind", values: ["cash"] } },
      ],
      merge: { by: ["when", "detail"], policies: {} },
      filters: [
        { column: "amount", op: "at_least", value: 500 },
        { column: "when", op: "in_window", window: { before: { months: 60 } } },
      ],
      totals: [
        { label: "Listed", column: "amount", op: "sum" },
        { label: "Cash", column: "amount", op: "sum", where: { column: "explain", equals: "yes" } },
      ],
    });
    const make = (when: string, amount: number, detail: string, kind: string): VerifiedRow => row({
      when: verified(when),
      amount: verified(amount),
      detail: verified(detail),
      kind: verified(kind),
    });
    const table = assembleTable(ledger, "2026-02-02", documents, [
      part("doc-a", "a.txt", [
        make("2024-06-03", 800, "cash draw", "cash"),
        make("2025-03-03", 499.99, "small draw", "cash"),
        make("2020-01-01", 900, "too old", "cash"),
      ]),
    ]);
    expect(table.rows.map((item) => item.cells.detail?.display)).toEqual(["cash draw"]);
    expect(table.totals[0]?.value).toBe(800);
    expect(table.totals[1]?.value).toBe(800);
    expect(table.stats.filteredOut["0"]).toBe(1);
    expect(table.stats.filteredOut["1"]).toBe(1);
  });

  it("converts a period, writes version changes, and removes a missing item once", () => {
    const plans = specOf({
      shape: "version_item",
      columns: [
        { key: "edition", header: "Edition", type: "date", source: "document", document: "documentDate" },
        { key: "item", header: "Item", type: "text", source: "read", required: true },
        { key: "minutes", header: "Minutes", type: "integer", source: "read", required: true },
        { key: "every", header: "Per", type: "option", source: "read", options: ["week", "month", "day"], required: true },
        { key: "perWeek", header: "Per week", type: "number", source: "computed", compute: { op: "per_period", amount: "minutes", per: "every", to: "week" } },
        { key: "delta", header: "Delta", type: "text", source: "computed", compute: { op: "change_from_previous_version" } },
      ],
      merge: { by: ["edition", "item"], policies: {} },
      version: { column: "edition", compare: ["minutes", "every"] },
      sort: [{ column: "edition", direction: "asc" }, { column: "item", direction: "asc" }],
    });
    const line = (item: string, minutes: number, every: string): VerifiedRow => row({
      item: verified(item),
      minutes: verified(minutes),
      every: verified(every),
    });
    const table = assembleTable(plans, null, documents, [
      part("doc-a", "plan-a.txt", [line("alpha", 150, "week"), line("beta", 30, "week")], "1", "2024-04-18"),
      part("doc-b", "plan-b.txt", [line("alpha", 120, "month")], "1", "2025-04-17"),
    ]);
    const alpha = table.rows.filter((item) => item.cells.item?.value === "alpha");
    const beta = table.rows.filter((item) => item.cells.item?.value === "beta");
    expect(alpha.map((item) => item.change)).toEqual(["new", "changed: Minutes 150 → 120; Per week → month"]);
    expect(alpha[0]?.cells.perWeek?.display).toBe("150");
    expect(alpha[1]?.cells.perWeek?.value).toBe(27.69);
    expect(beta.map((item) => item.change)).toEqual(["new", "removed"]);
    expect(beta[1]?.flags).toContain("removed_in_version");
    expect(beta[1]?.cells.edition?.value).toBe("2025-04-17");
    expect(beta.filter((item) => item.change === "removed")).toHaveLength(1);
  });

  it("averages a calendar window and rounds half away from zero", () => {
    const income = specOf({
      shape: "transaction",
      caseDate: { label: "Opened", required: true },
      columns: [
        { key: "when", header: "When", type: "date", source: "read", required: true },
        { key: "amount", header: "Amount", type: "money", source: "read", required: true },
        { key: "payer", header: "Payer", type: "text", source: "read", required: true },
      ],
      filters: [{ column: "when", op: "in_window", window: { before: { calendarMonths: 6 } } }],
      totals: [{ label: "Monthly", column: "amount", op: "monthly_average_over_window", window: { before: { calendarMonths: 6 } } }],
    });
    const table = assembleTable(income, "2026-03-16", documents, [
      part("doc-a", "a.txt", [
        row({ when: verified("2026-02-27"), amount: verified(1815.75), payer: verified("north") }),
        row({ when: verified("2026-03-13"), amount: verified(1640), payer: verified("north") }),
      ]),
    ]);
    expect(table.rows).toHaveLength(1);
    expect(table.totals[0]?.value).toBe(302.63);
    expect(displayOf("number", 27.69)).toBe("27.69");
    expect(displayOf("money", 150)).toBe("150.00");
    expect(displayOf("percent", 45)).toBe("45");
    expect(displayOf("percent", 45.5)).toBe("45.50");
  });

  it("joins document and pages from two documents and does not conflict", () => {
    const joined = specOf({
      columns: [
        { key: "name", header: "Name", type: "text", source: "read", required: true },
        { key: "document", header: "Document", type: "text", source: "document", document: "fileName" },
        { key: "pages", header: "Pages", type: "text", source: "document", document: "pages" },
        { key: "issued", header: "Issued", type: "date", source: "document", document: "documentDate" },
      ],
      merge: { by: ["name"], policies: {} },
    });
    const named = (pages: number[]): VerifiedRow => ({
      cells: { name: { ...verified("Ada"), source: { page: pages[0] ?? 1, quote: "Ada" } } },
      evidence: pages.map((page) => ({ page, quote: "Ada" })),
      position: 0,
    });
    const docs = [
      { documentId: "doc-a", fileName: "a.pdf", totalPages: 2 },
      { documentId: "doc-b", fileName: "b.pdf", totalPages: 2 },
    ];
    const table = assembleTable(joined, null, docs, [
      part("doc-a", "a.pdf", [named([1, 2])], "1-2", "2024-01-01"),
      part("doc-b", "b.pdf", [named([2])], "2", "2024-06-01"),
    ]);
    expect(table.rows).toHaveLength(1);
    expect(table.rows[0]?.cells.document?.display).toBe("a.pdf / b.pdf");
    expect(table.rows[0]?.cells.document?.status).toBe("ok");
    expect(table.rows[0]?.cells.pages?.display).toBe("1, 2");
    expect(table.rows[0]?.cells.pages?.status).toBe("ok");
    expect(table.rows[0]?.cells.issued?.status).toBe("conflict");
    expect(table.conflicts.map((item) => item.column)).toEqual(["issued"]);

    const forced = specOf({
      columns: [
        { key: "name", header: "Name", type: "text", source: "read", required: true },
        { key: "document", header: "Document", type: "text", source: "document", document: "fileName" },
      ],
      merge: { by: ["name"], policies: { document: { policy: "conflict" } } },
    });
    const conflicted = assembleTable(forced, null, docs, [
      part("doc-a", "a.pdf", [row({ name: verified("Ada") })]),
      part("doc-b", "b.pdf", [row({ name: verified("Ada") })]),
    ]);
    expect(conflicted.rows[0]?.cells.document?.status).toBe("conflict");
  });

  it("flags a day period that cannot be converted", () => {
    const plans = specOf({
      shape: "party",
      columns: [
        { key: "item", header: "Item", type: "text", source: "read", required: true },
        { key: "minutes", header: "Minutes", type: "integer", source: "read", required: true },
        { key: "every", header: "Per", type: "option", source: "read", options: ["week", "day"], required: true },
        { key: "perWeek", header: "Per week", type: "number", source: "computed", compute: { op: "per_period", amount: "minutes", per: "every", to: "week" } },
      ],
    });
    const table = assembleTable(plans, null, documents, [
      part("doc-a", "a.txt", [row({ item: verified("alpha"), minutes: verified(10), every: verified("day") })]),
    ]);
    const cell: ExtractedCell | undefined = table.rows[0]?.cells.perWeek;
    expect(cell?.status).toBe("empty");
    expect(cell?.flags).toContain("cannot_convert_period");
  });
});

function coveragePart(documentId: string, pagesGiven: number[]): TablePart {
  const first = Math.min(...pagesGiven);
  const last = Math.max(...pagesGiven);
  return {
    documentId,
    fileName: "notes.txt",
    pageRange: first === last ? String(first) : `${first}-${last}`,
    pagesGiven,
    documentDate: null,
    rows: [],
    pagesWithNoRows: [],
    instructionsIgnored: [],
    stats: { rowsProposed: 0, rowsKept: 0, cellsProposed: 0, cellsKept: 0, droppedByReason: {}, malformed: {} },
  };
}

describe("selectNonOverlappingParts", () => {
  it("keeps the longer part when ranges overlap", () => {
    const selected = selectNonOverlappingParts([
      coveragePart("doc-a", [1, 2]),
      coveragePart("doc-a", [3]),
      coveragePart("doc-a", [1, 2, 3]),
    ]);
    expect(selected.map((part) => part.pagesGiven)).toEqual([[1, 2, 3]]);
  });

  it("keeps parts that do not share a page", () => {
    const selected = selectNonOverlappingParts([
      coveragePart("doc-a", [1, 2, 3]),
      coveragePart("doc-a", [5]),
      coveragePart("doc-b", [1, 2]),
    ]);
    expect(selected.map((part) => [part.documentId, part.pagesGiven])).toEqual([
      ["doc-a", [1, 2, 3]],
      ["doc-a", [5]],
      ["doc-b", [1, 2]],
    ]);
  });

  it("uses the earliest page when pagesGiven is unsorted", () => {
    const selected = selectNonOverlappingParts([
      coveragePart("doc-a", [1, 2]),
      coveragePart("doc-a", [3, 1, 2]),
    ]);
    expect(selected.map((part) => part.pagesGiven)).toEqual([[3, 1, 2]]);
  });
});
