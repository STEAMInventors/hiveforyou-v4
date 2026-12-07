import { describe, expect, it } from "vitest";

import { assembleTable, type ExtractedCell, type ExtractedTable } from "./table-assemble";
import { validateTableSpec, type TableSpec } from "./table-spec";
import type { TablePart, VerifiedCell, VerifiedRow } from "./table-verify";
import {
  applyTableView,
  defaultTableView,
  formatCellForView,
  formatMoneyForGrid,
  normalizeTableView,
  tableRowKeys,
  type TableView,
} from "./table-view";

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

function verified(value: string | number, quote = "line", page = 1): VerifiedCell {
  return { value, asWritten: String(value), status: "ok", flags: [], source: { page, quote } };
}

function part(documentId: string, fileName: string, rows: VerifiedRow[]): TablePart {
  return {
    documentId,
    fileName,
    pageRange: "1",
    pagesGiven: [1],
    documentDate: null,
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

function row(cells: Record<string, VerifiedCell>, position = 0, page = 1): VerifiedRow {
  return { cells, evidence: [{ page, quote: "line" }], position };
}

const documents = [
  { documentId: "doc-a", fileName: "a.txt", totalPages: 1 },
  { documentId: "doc-b", fileName: "b.txt", totalPages: 1 },
];

function cell(overrides: Partial<ExtractedCell> & Pick<ExtractedCell, "status" | "display">): ExtractedCell {
  return { value: overrides.display, asWritten: null, sources: [], flags: [], ...overrides };
}

function table(spec: TableSpec, rows: ExtractedTable["rows"], extra: Partial<ExtractedTable> = {}): ExtractedTable {
  return {
    schema: "hive.extracted-table/1",
    specId: spec.id,
    specTitle: spec.title,
    specDigest: "sha256:abc",
    engineVersion: "table-engine/1",
    caseDate: null,
    columns: spec.columns.map((column) => ({ key: column.key, header: column.header, type: column.type, source: column.source })),
    rows,
    totals: [],
    missing: [],
    conflicts: [],
    documents: [],
    stats: {
      rowsProposed: rows.length,
      rowsKept: rows.length,
      rowsMerged: 0,
      cellsProposed: rows.length,
      cellsKept: rows.length,
      droppedByReason: {},
      filteredOut: {},
      duplicatesInPart: 0,
    },
    ...extra,
  };
}

const columns = [
  { key: "name", header: "Name", type: "text", source: "read", required: true },
  { key: "when", header: "When", type: "date", source: "read" },
  { key: "amount", header: "Amount", type: "money", source: "read", required: true },
  { key: "count", header: "Count", type: "integer", source: "read" },
  { key: "share", header: "Share", type: "percent", source: "read" },
  { key: "qty", header: "Qty", type: "number", source: "read" },
  { key: "paid", header: "Paid", type: "yesno", source: "read" },
  { key: "note", header: "Note", type: "text", source: "followup" },
];

describe("tableRowKeys", () => {
  const spec = specOf({
    columns: [
      { key: "name", header: "Name", type: "text", source: "read", required: true },
      { key: "amount", header: "Amount", type: "money", source: "read" },
    ],
    merge: { by: ["name"], policies: {} },
    sort: [{ column: "name", direction: "asc" }],
  });

  it("stays the same when the same parts are assembled in another order", () => {
    const ada = part("doc-a", "a.txt", [row({ name: verified("Ada"), amount: verified(10) })]);
    const bea = part("doc-b", "b.txt", [row({ name: verified("Bea"), amount: verified(20) })]);
    const first = assembleTable(spec, null, documents, [ada, bea]);
    const second = assembleTable(spec, null, documents, [bea, ada]);
    expect(tableRowKeys(spec, first)).toEqual(tableRowKeys(spec, second));
    expect(tableRowKeys(spec, first)[0]).toMatch(/^m:/);
  });

  it("numbers duplicate keys in result order and marks a removed row", () => {
    const plain = specOf({
      columns: [{ key: "name", header: "Name", type: "text", source: "read", required: true }],
    });
    const source = { documentId: "doc-a", fileName: "a.txt", page: 2, quote: "Ada" };
    const result = table(plain, [
      { rowId: "R001", flags: [], sourceDocumentIds: ["doc-a"], cells: { name: cell({ status: "ok", display: "Ada", value: "Ada", sources: [source] }) } },
      { rowId: "R002", flags: ["removed_in_version"], sourceDocumentIds: ["doc-a"], cells: { name: cell({ status: "ok", display: "Ada", value: "Ada", sources: [source] }) } },
      { rowId: "R003", flags: [], sourceDocumentIds: ["doc-a"], cells: { name: cell({ status: "ok", display: "Ada", value: "Ada", sources: [source] }) } },
    ]);
    const keys = tableRowKeys(plain, result);
    expect(keys[0]).toBe("s:doc-a:2:Ada");
    expect(keys[1]).toBe("s:doc-a:2:Ada:removed");
    expect(keys[2]).toBe("s:doc-a:2:Ada#2");
  });

  it("uses the first conflict candidate display, folded the same way as a merge", () => {
    const result = table(spec, [
      {
        rowId: "R001",
        flags: [],
        sourceDocumentIds: ["doc-a"],
        cells: {
          name: cell({
            status: "conflict",
            display: "",
            value: null,
            candidates: [
              { value: "Ada's", display: "Ada's", asWritten: "Ada's", sources: [] },
              { value: "ADA", display: "ADA", asWritten: "ADA", sources: [] },
            ],
          }),
          amount: cell({ status: "ok", display: "10.00", value: 10 }),
        },
      },
    ]);
    expect(tableRowKeys(spec, result)[0]).toBe("m:adas");
  });
});

describe("normalizeTableView", () => {
  const spec = specOf({ columns });

  it("returns the default for an empty value and drops what the spec does not know", () => {
    expect(normalizeTableView(null, spec)).toEqual(defaultTableView(spec));
    const view = normalizeTableView(
      {
        columns: [
          { key: "amount", header: "Paid", visible: false },
          { key: "amount", header: "Again", visible: true },
          { key: "nope", header: "Nope", visible: true },
          { key: "name", header: "", visible: true },
          { key: "when", header: "x".repeat(81), visible: true },
        ],
        sort: { column: "missing", direction: "asc" },
        wrap: "yes",
        dateFormat: "nope",
        unpicked: "drop",
        excludedRows: ["keep-me", "keep-me", 4],
        picks: { "later-row": { amount: "10.00", nope: "x" }, other: "nope" },
      },
      spec,
    );
    expect(view.columns.map((column) => column.key)).toEqual(["amount", "name", "when", "count", "share", "qty", "paid", "note"]);
    expect(view.columns[0]).toEqual({ key: "amount", header: "Paid", visible: false });
    expect(view.columns.find((column) => column.key === "name")?.header).toBe("Name");
    expect(view.columns.find((column) => column.key === "when")?.header).toBe("When");
    expect(view.columns.find((column) => column.key === "note")?.visible).toBe(true);
    expect(view.sort).toBeNull();
    expect(view.wrap).toBe(false);
    expect(view.dateFormat).toBe("MDY");
    expect(view.unpicked).toBe("leave_out");
    expect(view.excludedRows).toEqual(["keep-me"]);
    expect(view.picks).toEqual({ "later-row": { amount: "10.00" } });
  });

  it("drops exclusions and pick cells past the cap", () => {
    const excludedRows = Array.from({ length: 5001 }, (_, index) => `row-${index}`);
    const picks: Record<string, Record<string, string>> = {};
    for (let index = 0; index < 5001; index += 1) picks[`row-${index}`] = { name: "Ada" };
    const view = normalizeTableView({ excludedRows, picks }, spec);
    expect(view.excludedRows).toHaveLength(5000);
    expect(Object.keys(view.picks)).toHaveLength(5000);
  });
});

describe("applyTableView", () => {
  const spec = specOf({
    columns,
    totals: [{ label: "Sum", column: "amount", op: "sum", where: null }],
  });

  function result(): ExtractedTable {
    return table(
      spec,
      [
        {
          rowId: "R001",
          flags: [],
          sourceDocumentIds: ["doc-a"],
          cells: {
            name: cell({ status: "ok", display: "Ada", value: "Ada", sources: [{ documentId: "doc-a", fileName: "a.txt", page: 1, quote: "Ada" }] }),
            when: cell({ status: "ok", display: "2024-02-09", value: "2024-02-09" }),
            amount: cell({
              status: "conflict",
              display: "",
              value: null,
              candidates: [
                { value: 10, display: "10.00", asWritten: "10", sources: [{ documentId: "doc-a", fileName: "a.txt", page: 1, quote: "10" }] },
                { value: 12, display: "12.00", asWritten: "12", sources: [{ documentId: "doc-a", fileName: "a.txt", page: 2, quote: "12" }] },
              ],
            }),
            paid: cell({ status: "ok", display: "yes", value: "yes" }),
            note: cell({ status: "followup", display: "", value: null }),
          },
        },
        {
          rowId: "R002",
          flags: [],
          sourceDocumentIds: ["doc-b"],
          cells: {
            name: cell({ status: "ok", display: "Bea", value: "Bea", sources: [{ documentId: "doc-b", fileName: "b.txt", page: 3, quote: "Bea" }] }),
            when: cell({ status: "empty", display: "", value: null }),
            amount: cell({ status: "ok", display: "20.00", value: 20 }),
            count: cell({ status: "unparsed", display: "", value: null, asWritten: "many" }),
          },
        },
        {
          rowId: "R003",
          flags: [],
          sourceDocumentIds: ["doc-a"],
          cells: {
            name: cell({ status: "ok", display: "cy", value: "cy" }),
            when: cell({ status: "ok", display: "2024-01-02", value: "2024-01-02" }),
            amount: cell({ status: "empty", display: "", value: null }),
          },
        },
      ],
      { missing: [{ rowId: "R003", column: "amount" }], conflicts: [{ rowId: "R001", column: "amount" }] },
    );
  }

  function view(overrides: Partial<TableView> = {}): TableView {
    return { ...defaultTableView(spec), ...overrides };
  }

  it("applies a matching pick, ignores a pick that matches nothing, and leaves unpicked rows out", () => {
    const rows = result();
    const keys = tableRowKeys(spec, rows);
    const applied = applyTableView(spec, rows, view({ picks: { [keys[0]!]: { amount: "10.00" }, [keys[1]!]: { amount: "99.00" } } }), keys);
    expect(applied.rows[0]?.cells.amount.status).toBe("picked");
    expect(applied.rows[0]?.cells.amount.display).toBe("10.00");
    expect(applied.rows[0]?.cells.amount.candidates).toHaveLength(2);
    expect(applied.rows[1]?.cells.amount.display).toBe("20.00");
    expect(applied.rows[0]?.included).toBe(true);
    expect(applied.counts.unpicked).toBe(0);
    expect(applied.counts.toPick).toBe(0);
    const leftOut = applyTableView(spec, rows, view(), keys);
    const conflict = leftOut.rows.find((row) => row.rowId === "R001");
    expect(conflict?.included).toBe(false);
    expect(conflict?.leftOutReason).toBe("unpicked");
    expect(leftOut.counts.included).toBe(2);
    expect(leftOut.counts.unpicked).toBe(1);
    const blank = applyTableView(spec, rows, view({ unpicked: "blank" }), keys);
    expect(blank.rows.find((row) => row.rowId === "R001")?.included).toBe(true);
    expect(blank.counts.included).toBe(3);
  });

  it("leaves an unticked row out and recomputes totals from the rows that remain", () => {
    const rows = result();
    const keys = tableRowKeys(spec, rows);
    const applied = applyTableView(
      spec,
      rows,
      view({ excludedRows: [keys[1]!], picks: { [keys[0]!]: { amount: "12.00" } } }),
      keys,
    );
    const unticked = applied.rows.find((row) => row.rowId === "R002");
    expect(unticked?.included).toBe(false);
    expect(unticked?.leftOutReason).toBe("unticked");
    expect(applied.counts.unticked).toBe(1);
    expect(applied.counts.included).toBe(2);
    const sum = applied.totals[0];
    expect(sum?.value).toBe(12);
    expect(sum?.rowsCounted).toBe(1);
    expect(sum?.rowsSkipped).toBe(1);
    expect(sum?.skippedReasons).toEqual({ missing: 1, unreadable: 0, toPick: 0 });
    expect(applied.counts.missing).toBe(1);
    expect(applied.counts.unreadable).toBe(1);
  });

  it("sorts dates, numbers, and text with empty values last in both directions", () => {
    const rows = result();
    const keys = tableRowKeys(spec, rows);
    const byDate = applyTableView(spec, rows, view({ sort: { column: "when", direction: "asc" } }), keys);
    expect(byDate.rows.map((row) => row.rowId)).toEqual(["R003", "R001", "R002"]);
    const byDateDesc = applyTableView(spec, rows, view({ sort: { column: "when", direction: "desc" } }), keys);
    expect(byDateDesc.rows.map((row) => row.rowId)).toEqual(["R001", "R003", "R002"]);
    const byAmount = applyTableView(spec, rows, view({ sort: { column: "amount", direction: "asc" }, picks: { [keys[0]!]: { amount: "10.00" } } }), keys);
    expect(byAmount.rows.map((row) => row.rowId)).toEqual(["R001", "R002", "R003"]);
    const byName = applyTableView(spec, rows, view({ sort: { column: "name", direction: "asc" } }), keys);
    expect(byName.rows.map((row) => row.rowId)).toEqual(["R001", "R002", "R003"]);
    const byNameDesc = applyTableView(spec, rows, view({ sort: { column: "name", direction: "desc" } }), keys);
    expect(byNameDesc.rows.map((row) => row.rowId)).toEqual(["R003", "R002", "R001"]);
  });
});

describe("formatCellForView", () => {
  it("formats each type and both date formats", () => {
    expect(formatCellForView({ value: "2024-02-09", display: "2024-02-09", status: "ok" }, "date", "MDY")).toBe("02/09/2024");
    expect(formatCellForView({ value: "2024-02-09", display: "2024-02-09", status: "ok" }, "date", "ISO")).toBe("2024-02-09");
    expect(formatCellForView({ value: 1184.5, display: "1184.50", status: "ok" }, "money", "MDY")).toBe("1184.50");
    expect(formatMoneyForGrid("1184.50")).toBe("1,184.50");
    expect(formatMoneyForGrid("-45.00")).toBe("-45.00");
    expect(formatCellForView({ value: -45, display: "-45.00", status: "ok" }, "money", "MDY")).toBe("-45.00");
    expect(formatCellForView({ value: 4.8, display: "4.80", status: "ok" }, "integer", "MDY")).toBe("4");
    expect(formatCellForView({ value: 1.5, display: "1.5", status: "ok" }, "number", "MDY")).toBe("1.5");
    expect(formatCellForView({ value: 12, display: "12", status: "ok" }, "percent", "MDY")).toBe("12");
    expect(formatCellForView({ value: "yes", display: "yes", status: "ok" }, "yesno", "MDY")).toBe("yes");
    expect(formatCellForView({ value: "no", display: "no", status: "ok" }, "yesno", "MDY")).toBe("no");
    expect(formatCellForView({ value: "Ada", display: "Ada", status: "ok" }, "text", "MDY")).toBe("Ada");
    expect(formatCellForView({ value: null, display: "", status: "empty" }, "text", "MDY")).toBe("");
    expect(formatCellForView(undefined, "money", "ISO")).toBe("");
  });
});
