import { Workbook, type Worksheet } from "exceljs";
import {
  applyTableView,
  describeTableSpec,
  formatCellForView,
  formatTableDates,
  formatViewDate,
  tableRowKeys,
  type ColumnType,
  type ExtractedTable,
  type TableSpec,
  type TableView,
  type ViewCell,
  type ViewTable,
} from "@hiveforyou/contracts";

const TEXT_TYPES = new Set<ColumnType>(["text", "option"]);
const NUMBER_TYPES = new Set<ColumnType>(["money", "number", "integer", "percent", "date"]);

export function sanitizeExportTitle(title: string): string {
  return title.replace(/[^0-9A-Za-z _-]+/g, "").replace(/ +/g, " ").trim().slice(0, 60).trim();
}

export function exportFileName(title: string, finishedAt: string, ext: string): string {
  const cleaned = sanitizeExportTitle(title);
  const stamp = /^(\d{4}-\d{2}-\d{2})/.exec(finishedAt)?.[1] ?? "";
  const base = [cleaned, stamp].filter((part) => part !== "").join(" ");
  return `${base || "Table"}.${ext}`;
}

export function workbookSheetName(title: string): string {
  const cleaned = title.replace(/[:\\/?*[\]]/g, "").replace(/\s+/g, " ").trim().slice(0, 31).trim();
  return cleaned || "Table";
}

export function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7E]+/g, "").replaceAll('"', "");
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

function guardFormula(value: string, enabled: boolean): string {
  if (!enabled || value === "") return value;
  const first = value[0];
  if (first === "=" || first === "+" || first === "@" || first === "\t" || first === "\r") return `'${value}`;
  return value;
}

function csvField(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
  return value;
}

function csvLine(fields: readonly string[]): string {
  return `${fields.map(csvField).join(",")}\r\n`;
}

function visibleColumns(view: ViewTable) {
  return view.columns.filter((column) => column.visible);
}

function exportedValue(cell: ViewCell | undefined, type: ColumnType, dateFormat: TableView["dateFormat"], blankConflict: boolean): string {
  if (blankConflict && cell?.status === "conflict") return "";
  return formatCellForView(cell, type, dateFormat);
}

export function buildTableCsv(spec: TableSpec, result: ExtractedTable, view: TableView): { csv: string; applied: ViewTable } {
  const applied = applyTableView(spec, result, view, tableRowKeys(spec, result));
  const columns = visibleColumns(applied);
  const blank = view.unpicked === "blank";
  let csv = csvLine(columns.map((column) => column.header));
  for (const row of applied.rows) {
    if (!row.included) continue;
    csv += csvLine(columns.map((column) => guardFormula(
      exportedValue(row.cells[column.key], column.type, view.dateFormat, blank),
      TEXT_TYPES.has(column.type),
    )));
  }
  return { csv, applied };
}

function ruleFor(spec: TableSpec, columnKey: string): string {
  const described = describeTableSpec(spec);
  const index = described.actions.findIndex((action) => action?.kind === "computed" && action.columnKey === columnKey);
  return index >= 0 ? (described.rules[index] ?? "") : "";
}

export type SourceRow = {
  row: number;
  column: string;
  value: string;
  document: string;
  page: number | null;
  quote: string;
};

export function buildSourceRows(spec: TableSpec, applied: ViewTable, dateFormat: TableView["dateFormat"], blankConflict: boolean): SourceRow[] {
  const columns = visibleColumns(applied);
  const sources: SourceRow[] = [];
  let line = 0;
  for (const row of applied.rows) {
    if (!row.included) continue;
    line += 1;
    for (const column of columns) {
      if (column.source === "document") continue;
      const cell = row.cells[column.key];
      const value = exportedValue(cell, column.type, dateFormat, blankConflict);
      if (value === "") continue;
      if (column.source === "computed") {
        sources.push({
          row: line,
          column: column.header,
          value,
          document: "Worked out by Hive",
          page: null,
          quote: ruleFor(spec, column.key),
        });
        continue;
      }
      for (const source of cell?.sources ?? []) {
        sources.push({
          row: line,
          column: column.header,
          value,
          document: source.fileName,
          page: source.page,
          quote: source.quote,
        });
      }
    }
  }
  return sources;
}

export function buildSourcesCsv(spec: TableSpec, applied: ViewTable, dateFormat: TableView["dateFormat"], blankConflict: boolean): string {
  const guardValue = new Map(visibleColumns(applied).map((column) => [column.header, !NUMBER_TYPES.has(column.type)]));
  let csv = csvLine(["Row", "Column", "Value", "Document", "Page", "Quote"]);
  for (const source of buildSourceRows(spec, applied, dateFormat, blankConflict)) {
    csv += csvLine([
      String(source.row),
      source.column,
      guardFormula(source.value, guardValue.get(source.column) ?? true),
      source.document,
      source.page === null ? "" : String(source.page),
      guardFormula(source.quote, true),
    ]);
  }
  return csv;
}

function utcDate(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

function writeSheetValue(sheet: Worksheet, rowNumber: number, columnNumber: number, cell: ViewCell | undefined, type: ColumnType, dateFormat: TableView["dateFormat"], blankConflict: boolean): string {
  const target = sheet.getRow(rowNumber).getCell(columnNumber);
  const text = exportedValue(cell, type, dateFormat, blankConflict);
  if (type === "date") {
    const date = cell?.status === "conflict" && blankConflict ? null : typeof cell?.value === "string" ? utcDate(cell.value) : null;
    if (date) {
      target.value = date;
      target.numFmt = dateFormat === "ISO" ? "yyyy-mm-dd" : "mm/dd/yyyy";
      return text;
    }
  }
  if ((type === "money" || type === "number" || type === "percent" || type === "integer") && typeof cell?.value === "number" && !(blankConflict && cell.status === "conflict")) {
    target.value = type === "integer" ? Math.trunc(cell.value) : cell.value;
    if (type === "money") target.numFmt = "#,##0.00";
    return text;
  }
  target.value = text;
  return text;
}

function sizeColumns(sheet: Worksheet, widths: number[]): void {
  widths.forEach((width, index) => {
    sheet.getColumn(index + 1).width = Math.min(50, Math.max(8, width));
  });
}

export async function buildWorkbook(input: {
  spec: TableSpec;
  result: ExtractedTable;
  view: TableView;
  applied: ViewTable;
  finishedAt: string | null;
  documentCount: number;
}): Promise<Uint8Array> {
  const workbook = new Workbook();
  const columns = visibleColumns(input.applied);
  const sheet = workbook.addWorksheet(workbookSheetName(input.spec.title));
  const widths = columns.map((column) => column.header.length + 2);
  columns.forEach((column, index) => {
    const header = sheet.getRow(1).getCell(index + 1);
    header.value = column.header;
    header.font = { bold: true };
  });
  let rowNumber = 1;
  for (const row of input.applied.rows) {
    if (!row.included) continue;
    rowNumber += 1;
    columns.forEach((column, index) => {
      const shown = writeSheetValue(sheet, rowNumber, index + 1, row.cells[column.key], column.type, input.view.dateFormat, input.view.unpicked === "blank");
      widths[index] = Math.max(widths[index] ?? 8, shown.length + 2);
    });
  }
  sizeColumns(sheet, widths);
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  if (columns.length > 0) {
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(rowNumber, 1), column: columns.length } };
  }

  const sources = workbook.addWorksheet("Sources");
  writeSourcesSheet(sources, buildSourceRows(input.spec, input.applied, input.view.dateFormat, input.view.unpicked === "blank"));

  const about = workbook.addWorksheet("About");
  const built = input.finishedAt ? formatTableDates(input.finishedAt.slice(0, 10)) : "";
  const leftUnticked = input.applied.counts.unticked;
  const leftUnpicked = input.applied.rows.filter((row) => row.leftOutReason === "unpicked").length;
  const pairs: [string, string | number][] = [
    ["Table", input.spec.title],
    ["Built", built],
    ["Documents", input.documentCount],
  ];
  if (input.spec.caseDate && input.result.caseDate) {
    pairs.push([input.spec.caseDate.label, formatViewDate(input.result.caseDate, input.view.dateFormat)]);
  }
  pairs.push(
    ["Rows exported", input.applied.counts.included],
    ["Rows left out (unticked)", leftUnticked],
    ["Rows left out (value not picked)", leftUnpicked],
  );
  for (const rule of describeTableSpec(input.spec).rules) pairs.push(["Rule", rule]);
  pairs.forEach((pair, index) => {
    about.getRow(index + 1).getCell(1).value = pair[0];
    about.getRow(index + 1).getCell(2).value = pair[1];
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}

function writeSourcesSheet(sheet: Worksheet, rows: readonly SourceRow[]): void {
  const headers = ["Row", "Column", "Value", "Document", "Page", "Quote"];
  headers.forEach((header, index) => {
    const cell = sheet.getRow(1).getCell(index + 1);
    cell.value = header;
    cell.font = { bold: true };
  });
  rows.forEach((source, index) => {
    const sheetRow = sheet.getRow(index + 2);
    sheetRow.getCell(1).value = source.row;
    sheetRow.getCell(2).value = source.column;
    sheetRow.getCell(3).value = source.value;
    sheetRow.getCell(4).value = source.document;
    if (source.page !== null) sheetRow.getCell(5).value = source.page;
    sheetRow.getCell(6).value = source.quote;
  });
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(rows.length + 1, 1), column: headers.length } };
}
