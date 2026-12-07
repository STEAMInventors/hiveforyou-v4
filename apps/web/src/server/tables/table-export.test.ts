import { Workbook } from "exceljs";
import { applyTableView, defaultTableView, tableRowKeys, validateTableSpec, type ExtractedCell, type ExtractedTable, type TableSpec, type TableView } from "@hiveforyou/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { buildSourceRows, buildSourcesCsv, buildWorkbook } from "./table-export-build";
import { exportTableRun } from "./table-export";

const HIVE = "11111111-1111-4111-8111-111111111111";
const RUN = "cccccccc-0000-4000-8000-000000000001";

function specOf(): TableSpec {
  const validated = validateTableSpec({
    schema: "hive.table-spec/1",
    id: "payments",
    title: "Pay:ments!! / odd",
    rowIs: "one payment",
    shape: "party",
    columns: [
      { key: "payer", header: "Payer", type: "text", source: "read", required: true },
      { key: "when", header: "When", type: "date", source: "read", required: true },
      { key: "amount", header: "Amount", type: "money", source: "read", required: true },
      { key: "choice", header: "Choice", type: "option", options: ["keep", "drop"], source: "read" },
      { key: "note", header: "Note", type: "text", source: "followup" },
      { key: "big", header: "Big", type: "yesno", source: "computed", compute: { op: "at_least", column: "amount", value: 10 } },
      { key: "file", header: "File", type: "text", source: "document", document: "fileName" },
    ],
    totals: [{ label: "Sum", column: "amount", op: "sum", where: null }],
  });
  if (!validated.ok) throw new Error(validated.errors.join("\n"));
  return validated.value;
}

function cell(overrides: Partial<ExtractedCell> & Pick<ExtractedCell, "status" | "display">): ExtractedCell {
  return { value: overrides.display, asWritten: null, sources: [], flags: [], ...overrides };
}

function resultOf(spec: TableSpec): ExtractedTable {
  return {
    schema: "hive.extracted-table/1",
    specId: spec.id,
    specTitle: spec.title,
    specDigest: "sha256:abc",
    engineVersion: "table-engine/1",
    caseDate: null,
    columns: spec.columns.map((column) => ({ key: column.key, header: column.header, type: column.type, source: column.source })),
    rows: [
      {
        rowId: "r1",
        flags: [],
        sourceDocumentIds: ["doc-1"],
        cells: {
          payer: cell({
            status: "ok",
            display: "=North, \"A\"",
            value: "=North, \"A\"",
            sources: [{ documentId: "doc-1", fileName: "notes.pdf", page: 2, quote: "=paid" }],
          }),
          when: cell({ status: "ok", display: "2024-02-09", value: "2024-02-09" }),
          amount: cell({ status: "ok", display: "1184.50", value: 1184.5, sources: [{ documentId: "doc-1", fileName: "notes.pdf", page: 2, quote: "1184.50" }] }),
          choice: cell({ status: "ok", display: "+keep", value: "+keep" }),
          note: cell({ status: "followup", display: "", value: null }),
          big: cell({ status: "computed", display: "yes", value: "yes" }),
          file: cell({ status: "ok", display: "notes.pdf", value: "notes.pdf", sources: [{ documentId: "doc-1", fileName: "notes.pdf", page: 1, quote: "file" }] }),
        },
      },
      {
        rowId: "r2",
        flags: [],
        sourceDocumentIds: ["doc-1"],
        cells: {
          payer: cell({ status: "ok", display: "West", value: "West" }),
          when: cell({ status: "ok", display: "2024-03-01", value: "2024-03-01" }),
          amount: cell({
            status: "conflict",
            display: "10.00",
            value: null,
            candidates: [
              { value: 10, display: "10.00", asWritten: "10", sources: [] },
              { value: 12, display: "12.00", asWritten: "12", sources: [] },
            ],
          }),
          big: cell({ status: "computed", display: "yes", value: "yes" }),
        },
      },
      {
        rowId: "r3",
        flags: [],
        sourceDocumentIds: ["doc-1"],
        cells: {
          payer: cell({ status: "ok", display: "East", value: "East" }),
          when: cell({ status: "ok", display: "2024-04-01", value: "2024-04-01" }),
          amount: cell({ status: "ok", display: "20.00", value: 20 }),
          big: cell({ status: "computed", display: "yes", value: "yes" }),
        },
      },
    ],
    totals: [],
    missing: [],
    conflicts: [{ rowId: "r2", column: "amount" }],
    documents: [{ documentId: "doc-1", fileName: "notes.pdf", documentDate: null, pagesRead: [1], pagesUnread: [], rowsFound: 3, status: "read" }],
    stats: { rowsProposed: 3, rowsKept: 3, rowsMerged: 0, cellsProposed: 1, cellsKept: 1, droppedByReason: {}, filteredOut: {}, duplicatesInPart: 0 },
  };
}

function viewFor(spec: TableSpec, patch: Partial<TableView> = {}): TableView {
  const view = defaultTableView(spec);
  return { ...view, ...patch, columns: patch.columns ?? view.columns };
}

function payload(spec: TableSpec, view: TableView, status = "SUCCEEDED") {
  return {
    tableRun: {
      id: RUN,
      status,
      finishedAt: "2026-12-06T20:42:00.000Z",
      documentCount: 1,
    },
    result: resultOf(spec),
    spec,
    view,
    viewVersion: 1,
  };
}

function clientFor(data: unknown) {
  return {
    rpc: vi.fn(async () => ({ data, error: null })),
  };
}

function lines(csv: string): string[] {
  return new TextDecoder().decode(csv instanceof Uint8Array ? csv : new TextEncoder().encode(csv)).split("\r\n").filter((line) => line !== "");
}

function csvRecords(csv: string): string[][] {
  const records: string[][] = [];
  let fields: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < csv.length; index += 1) {
    const char = csv[index]!;
    if (quoted) {
      if (char === '"' && csv[index + 1] === '"') {
        current += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else current += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      fields.push(current);
      current = "";
    } else if (char === "\r" && csv[index + 1] === "\n") {
      fields.push(current);
      records.push(fields);
      fields = [];
      current = "";
      index += 1;
    } else current += char;
  }
  return records;
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("exportTableRun", () => {
  const spec = specOf();

  it("writes CSV with quoting, formula guards, dates, money, and the saved view", async () => {
    const excluded = viewFor(spec);
    const keysReady = await exportTableRun(clientFor(payload(spec, excluded)), {
      hiveId: HIVE,
      tableRunId: RUN,
      format: "csv",
      correlationId: RUN,
    });
    expect(keysReady.status).toBe(200);
    const csv = new TextDecoder().decode(keysReady.bytes);
    expect(csv.endsWith("\r\n")).toBe(true);
    expect(csv.includes("\r\n")).toBe(true);
    expect(csv.startsWith("\uFEFF")).toBe(false);
    const rows = lines(keysReady.bytes!);
    expect(rows[0]).toBe("Payer,When,Amount,Choice,Note,Big,File");
    expect(rows).toHaveLength(3);
    expect(rows[1]).toContain("\"'=North, \"\"A\"\"\"");
    expect(rows[1]).toContain("02/09/2024");
    expect(rows[1]).toContain("1184.50");
    expect(rows[1]).not.toContain("1,184.50");
    expect(rows[1]).toContain("'+keep");
    expect(rows.some((line) => line.includes("West"))).toBe(false);
    expect(rows[2]).toContain("East");
    expect(keysReady.headers?.["Content-Type"]).toBe("text/csv; charset=utf-8");
    expect(keysReady.headers?.["Cache-Control"]).toBe("no-store");
    expect(keysReady.headers?.["Content-Disposition"]).toContain('filename="Payments odd 2026-12-06.csv"');
  });

  it("keeps an unticked row out and blanks an unpicked conflict only when asked", async () => {
    const keys = tableRowKeys(spec, resultOf(spec));
    const unticked = await exportTableRun(clientFor(payload(spec, viewFor(spec, { excludedRows: [keys[2]!] }))), {
      hiveId: HIVE,
      tableRunId: RUN,
      format: "csv",
      correlationId: RUN,
    });
    const decoded = new TextDecoder().decode(unticked.bytes);
    expect(decoded).not.toContain("West");
    expect(decoded).not.toContain("East");
    expect(lines(unticked.bytes!)).toHaveLength(2);
    const blanked = await exportTableRun(clientFor(payload(spec, viewFor(spec, { unpicked: "blank" }))), {
      hiveId: HIVE,
      tableRunId: RUN,
      format: "csv",
      correlationId: RUN,
    });
    const blankLines = lines(blanked.bytes!);
    expect(blankLines.find((line) => line.startsWith("West,"))).toBe("West,03/01/2024,,,,yes,");
    expect(blankLines).toHaveLength(4);
  });

  it("uses renamed headers, hides columns, and writes sources with matching row numbers", async () => {
    const columns = defaultTableView(spec).columns.map((column) => {
      if (column.key === "amount") return { ...column, header: "Paid" };
      if (column.key === "choice") return { ...column, visible: false };
      return column;
    });
    const exported = await exportTableRun(clientFor(payload(spec, viewFor(spec, { columns }))), {
      hiveId: HIVE,
      tableRunId: RUN,
      format: "sources",
      correlationId: RUN,
    });
    const rows = lines(exported.bytes!);
    expect(rows[0]).toBe("Row,Column,Value,Document,Page,Quote");
    expect(rows.some((line) => line.includes("Choice"))).toBe(false);
    expect(rows.some((line) => line.includes(",File,"))).toBe(false);
    expect(rows.some((line) => line.startsWith("1,Payer,"))).toBe(true);
    expect(rows.some((line) => line.includes("Worked out by Hive"))).toBe(true);
    expect(rows.some((line) => line.includes("Paid") && line.includes("1184.50"))).toBe(true);
    expect(rows.some((line) => line.includes("'=paid"))).toBe(true);
    const numbers = rows.slice(1).map((line) => Number(line.split(",")[0]));
    expect(numbers.every((number) => number === 1 || number === 2)).toBe(true);
  });

  it("builds an Excel workbook with typed cells and an About sheet", async () => {
    const exported = await exportTableRun(clientFor(payload(spec, viewFor(spec, { dateFormat: "ISO" }))), {
      hiveId: HIVE,
      tableRunId: RUN,
      format: "xlsx",
      correlationId: RUN,
    });
    expect(exported.headers?.["Content-Type"]).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    const workbook = new Workbook();
    await workbook.xlsx.load(exported.bytes!);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(["Payments!! odd", "Sources", "About"]);
    const sheet = workbook.getWorksheet("Payments!! odd")!;
    expect(sheet.getRow(1).getCell(1).font?.bold).toBe(true);
    expect(sheet.views[0]?.state).toBe("frozen");
    expect(sheet.views[0]?.ySplit).toBe(1);
    expect(sheet.autoFilter).toBeTruthy();
    const when = sheet.getRow(2).getCell(2).value as Date;
    expect(when.getUTCFullYear()).toBe(2024);
    expect(when.getUTCMonth()).toBe(1);
    expect(when.getUTCDate()).toBe(9);
    expect(sheet.getRow(2).getCell(2).numFmt).toBe("yyyy-mm-dd");
    expect(sheet.getRow(2).getCell(3).value).toBe(1184.5);
    expect(sheet.getRow(2).getCell(3).numFmt).toBe("#,##0.00");
    expect(sheet.getRow(2).getCell(1).value).toBe("=North, \"A\"");
    const about = workbook.getWorksheet("About")!;
    expect(about.getRow(1).getCell(1).value).toBe("Table");
    expect(about.getRow(1).getCell(2).value).toBe("Pay:ments!! / odd");
    expect(about.getColumn(1).values).toContain("Rule");
  });

  it("keeps a line break inside one Sources row and guards a leading equals only in the CSV", async () => {
    const validated = validateTableSpec({
      schema: "hive.table-spec/1",
      id: "notes",
      title: "Notes",
      rowIs: "one note",
      shape: "party",
      columns: [{ key: "note", header: "Note", type: "text", source: "read", required: true }],
    });
    if (!validated.ok) throw new Error(validated.errors.join("\n"));
    const noteSpec = validated.value;
    const quote = "=\nquoted line";
    const noteResult: ExtractedTable = {
      schema: "hive.extracted-table/1",
      specId: noteSpec.id,
      specTitle: noteSpec.title,
      specDigest: "sha256:abc",
      engineVersion: "table-engine/1",
      caseDate: null,
      columns: noteSpec.columns.map((column) => ({ key: column.key, header: column.header, type: column.type, source: column.source })),
      rows: [{
        rowId: "R001",
        flags: [],
        sourceDocumentIds: ["doc-1"],
        cells: {
          note: cell({
            status: "ok",
            display: "=North",
            value: "=North",
            sources: [{ documentId: "doc-1", fileName: "notes.pdf", page: 4, quote }],
          }),
        },
      }],
      totals: [],
      missing: [],
      conflicts: [],
      documents: [],
      stats: { rowsProposed: 1, rowsKept: 1, rowsMerged: 0, cellsProposed: 1, cellsKept: 1, droppedByReason: {}, filteredOut: {}, duplicatesInPart: 0 },
    };
    const noteView = viewFor(noteSpec);
    const applied = applyTableView(noteSpec, noteResult, noteView, tableRowKeys(noteSpec, noteResult));
    expect(buildSourceRows(noteSpec, applied, noteView.dateFormat, false)).toEqual([{
      row: 1,
      column: "Note",
      value: "=North",
      document: "notes.pdf",
      page: 4,
      quote,
    }]);
    const records = csvRecords(buildSourcesCsv(noteSpec, applied, noteView.dateFormat, false));
    expect(records).toEqual([
      ["Row", "Column", "Value", "Document", "Page", "Quote"],
      ["1", "Note", "'=North", "notes.pdf", "4", `'${quote}`],
    ]);
    const workbook = new Workbook();
    await workbook.xlsx.load(await buildWorkbook({
      spec: noteSpec,
      result: noteResult,
      view: noteView,
      applied,
      finishedAt: null,
      documentCount: 1,
    }));
    const sources = workbook.getWorksheet("Sources")!;
    expect(sources.actualRowCount).toBe(2);
    expect(sources.getRow(1).getCell(1).font?.bold).toBe(true);
    expect(sources.views[0]?.state).toBe("frozen");
    expect(sources.views[0]?.ySplit).toBe(1);
    expect(sources.autoFilter).toBeTruthy();
    expect(sources.getRow(2).getCell(1).value).toBe(1);
    expect(sources.getRow(2).getCell(3).value).toBe("=North");
    expect(sources.getRow(2).getCell(5).value).toBe(4);
    expect(sources.getRow(2).getCell(6).value).toBe(quote);
  });

  it("refuses a table that is still building", async () => {
    const exported = await exportTableRun(clientFor(payload(spec, viewFor(spec), "RUNNING")), {
      hiveId: HIVE,
      tableRunId: RUN,
      format: "csv",
      correlationId: RUN,
    });
    expect(exported.status).toBe(409);
    expect(exported.body.error).toBe("This table is still building.");
  });
});
