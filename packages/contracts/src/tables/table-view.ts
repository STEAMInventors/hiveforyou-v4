import {
  computeTableTotals,
  displayOf,
  mergeKeyToken,
  type ExtractedCell,
  type ExtractedRow,
  type ExtractedTable,
} from "./table-assemble";
import type { Column, ColumnType, TableSpec } from "./table-spec";

export const TABLE_VIEW_SCHEMA = "hive.table-view/1" as const;

const HEADER_MAX = 80;
const LIST_CAP = 5000;

export type TableViewColumn = { key: string; header: string; visible: boolean };

export type TableView = {
  schema: typeof TABLE_VIEW_SCHEMA;
  columns: TableViewColumn[];
  sort: { column: string; direction: "asc" | "desc" } | null;
  wrap: boolean;
  excludedRows: string[];
  picks: Record<string, Record<string, string>>;
  dateFormat: "MDY" | "ISO";
  unpicked: "leave_out" | "blank";
};

export type ViewCell = Omit<ExtractedCell, "status"> & { status: ExtractedCell["status"] | "picked" };

export type ViewRow = {
  rowKey: string;
  rowId: string;
  included: boolean;
  leftOutReason: null | "unticked" | "unpicked";
  flags: string[];
  change?: string;
  cells: Record<string, ViewCell>;
};

export type ViewTable = {
  columns: { key: string; header: string; type: ColumnType; source: Column["source"]; visible: boolean }[];
  rows: ViewRow[];
  counts: {
    rows: number;
    included: number;
    unticked: number;
    unpicked: number;
    toPick: number;
    missing: number;
    unreadable: number;
  };
  totals: {
    label: string;
    value: number | null;
    rowsCounted: number;
    rowsSkipped: number;
    skippedReasons: { missing: number; unreadable: number; toPick: number };
  }[];
};

export function defaultTableView(spec: TableSpec): TableView {
  return {
    schema: TABLE_VIEW_SCHEMA,
    columns: spec.columns.map((column) => ({ key: column.key, header: column.header, visible: true })),
    sort: null,
    wrap: false,
    excludedRows: [],
    picks: {},
    dateFormat: "MDY",
    unpicked: "leave_out",
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeTableView(raw: unknown, spec: TableSpec): TableView {
  const specByKey = new Map(spec.columns.map((column) => [column.key, column]));
  const columns: TableViewColumn[] = [];
  const seen = new Set<string>();
  if (isRecord(raw) && Array.isArray(raw.columns)) {
    for (const item of raw.columns) {
      if (!isRecord(item) || typeof item.key !== "string") continue;
      const column = specByKey.get(item.key);
      if (!column || seen.has(item.key)) continue;
      seen.add(item.key);
      const header = typeof item.header === "string" ? item.header.trim() : "";
      columns.push({
        key: item.key,
        header: header.length >= 1 && header.length <= HEADER_MAX ? header : column.header,
        visible: item.visible !== false,
      });
    }
  }
  for (const column of spec.columns) {
    if (!seen.has(column.key)) columns.push({ key: column.key, header: column.header, visible: true });
  }

  let sort: TableView["sort"] = null;
  if (isRecord(raw) && isRecord(raw.sort) && typeof raw.sort.column === "string" && specByKey.has(raw.sort.column)) {
    if (raw.sort.direction === "asc" || raw.sort.direction === "desc") {
      sort = { column: raw.sort.column, direction: raw.sort.direction };
    }
  }

  const excludedRows: string[] = [];
  const excludedSeen = new Set<string>();
  if (isRecord(raw) && Array.isArray(raw.excludedRows)) {
    for (const item of raw.excludedRows) {
      if (typeof item !== "string" || item === "" || excludedSeen.has(item)) continue;
      excludedSeen.add(item);
      excludedRows.push(item);
      if (excludedRows.length === LIST_CAP) break;
    }
  }

  const picks: Record<string, Record<string, string>> = {};
  let pickCells = 0;
  if (isRecord(raw) && isRecord(raw.picks)) {
    for (const [rowKey, cols] of Object.entries(raw.picks)) {
      if (pickCells >= LIST_CAP || !isRecord(cols)) continue;
      const rowPicks: Record<string, string> = {};
      for (const [columnKey, value] of Object.entries(cols)) {
        if (pickCells >= LIST_CAP) break;
        if (!specByKey.has(columnKey) || typeof value !== "string" || value === "") continue;
        rowPicks[columnKey] = value;
        pickCells += 1;
      }
      if (Object.keys(rowPicks).length > 0) picks[rowKey] = rowPicks;
    }
  }

  return {
    schema: TABLE_VIEW_SCHEMA,
    columns,
    sort,
    wrap: isRecord(raw) && raw.wrap === true,
    excludedRows,
    picks,
    dateFormat: isRecord(raw) && raw.dateFormat === "ISO" ? "ISO" : "MDY",
    unpicked: isRecord(raw) && raw.unpicked === "blank" ? "blank" : "leave_out",
  };
}

function mergeDisplay(cell: ExtractedCell | undefined): string {
  if (!cell) return "";
  if (cell.status === "conflict") return cell.candidates?.[0]?.display ?? "";
  return cell.display;
}

function firstSource(spec: TableSpec, row: ExtractedRow): { documentId: string; page: number } {
  for (const column of spec.columns) {
    const source = row.cells[column.key]?.sources[0];
    if (source) return { documentId: source.documentId, page: source.page };
  }
  return { documentId: row.sourceDocumentIds[0] ?? "", page: 0 };
}

function rowKeyBase(spec: TableSpec, row: ExtractedRow): string {
  const removed = row.flags.includes("removed_in_version") ? ":removed" : "";
  if (spec.merge) {
    const tokens = spec.merge.by.map((key) => {
      const column = spec.columns.find((item) => item.key === key);
      if (!column) return null;
      const display = mergeDisplay(row.cells[key]);
      if (display === "") return null;
      return mergeKeyToken(column.type, display);
    });
    if (tokens.every((token): token is string => token !== null && token !== "")) {
      return `m:${tokens.join("|")}${removed}`;
    }
  }
  const source = firstSource(spec, row);
  const displays = spec.columns
    .filter((column) => column.required && (column.source === "read" || column.source === "classify"))
    .map((column) => row.cells[column.key]?.display ?? "");
  return `s:${source.documentId}:${source.page}:${displays.join("|")}${removed}`;
}

export function tableRowKeys(spec: TableSpec, result: ExtractedTable): string[] {
  const seen = new Map<string, number>();
  return result.rows.map((row) => {
    const base = rowKeyBase(spec, row);
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base}#${count}`;
  });
}

function applyPick(cell: ExtractedCell, pick: string | undefined): ViewCell {
  if (!pick || cell.status !== "conflict") return cell;
  const match = (cell.candidates ?? []).find((candidate) => candidate.display === pick);
  if (!match) return cell;
  return {
    ...cell,
    value: match.value,
    display: match.display,
    asWritten: match.asWritten,
    sources: match.sources.map((source) => ({ ...source })),
    status: "picked",
  };
}

function isEmptySort(cell: ViewCell | undefined): boolean {
  if (!cell) return true;
  if (cell.status === "empty" || cell.status === "followup" || cell.status === "conflict" || cell.status === "unparsed") return true;
  return cell.value === null || cell.value === "";
}

function compareCells(left: ViewCell | undefined, right: ViewCell | undefined, type: ColumnType, direction: "asc" | "desc"): number {
  const leftEmpty = isEmptySort(left);
  const rightEmpty = isEmptySort(right);
  if (leftEmpty || rightEmpty) {
    if (leftEmpty && rightEmpty) return 0;
    return leftEmpty ? 1 : -1;
  }
  let order = 0;
  if ((type === "date" || type === "money" || type === "number" || type === "integer" || type === "percent") && typeof left!.value === "number" && typeof right!.value === "number") {
    order = left!.value - right!.value;
  } else if (type === "date") {
    order = String(left!.value).localeCompare(String(right!.value));
  } else {
    order = left!.display.localeCompare(right!.display, undefined, { sensitivity: "accent" });
  }
  return direction === "desc" ? -order : order;
}

function visibleConflict(columns: ViewTable["columns"], cells: Record<string, ViewCell>): boolean {
  // A document column can disagree after a merge. That does not hold the row out of the export.
  return columns.some((column) => column.visible && column.source !== "document" && cells[column.key]?.status === "conflict");
}

export function applyTableView(spec: TableSpec, result: ExtractedTable, view: TableView, rowKeys: readonly string[]): ViewTable {
  const byKey = new Map(spec.columns.map((column) => [column.key, column]));
  const columns = view.columns.map((column) => {
    const specColumn = byKey.get(column.key)!;
    return { key: column.key, header: column.header, type: specColumn.type, source: specColumn.source, visible: column.visible };
  });
  const excluded = new Set(view.excludedRows);
  const missingRows = new Set(result.missing.filter((item) => byKey.has(item.column)).map((item) => item.rowId));
  const built = result.rows.map((row, index) => {
    const rowKey = rowKeys[index] ?? `s::0:`;
    const cells: Record<string, ViewCell> = {};
    for (const column of spec.columns) {
      const cell = row.cells[column.key];
      if (!cell) continue;
      cells[column.key] = applyPick(cell, view.picks[rowKey]?.[column.key]);
    }
    const unpicked = visibleConflict(columns, cells);
    const unticked = excluded.has(rowKey);
    const leftOutReason: "unticked" | "unpicked" | null = unticked ? "unticked" : unpicked && view.unpicked === "leave_out" ? "unpicked" : null;
    return {
      rowKey,
      rowId: row.rowId,
      included: leftOutReason === null,
      leftOutReason,
      flags: row.flags,
      ...(row.change !== undefined ? { change: row.change } : {}),
      cells,
      unpicked,
      unticked,
    };
  });
  const sort = view.sort;
  const sorted = sort
    ? built
        .map((row, index) => ({ row, index }))
        .sort((left, right) => {
          const column = byKey.get(sort.column);
          const order = column
            ? compareCells(left.row.cells[sort.column], right.row.cells[sort.column], column.type, sort.direction)
            : 0;
          return order === 0 ? left.index - right.index : order;
        })
        .map((item) => item.row)
    : built;

  const includedRows = sorted.filter((row) => row.included);
  const totals = computeTableTotals(spec, includedRows, result.caseDate).map((total) => ({
    label: total.label,
    value: total.value,
    rowsCounted: total.rowsCounted,
    rowsSkipped: total.rowsSkipped,
    skippedReasons: total.skippedReasons,
  }));

  let toPick = 0;
  for (const row of sorted) {
    for (const column of columns) {
      if (column.visible && row.cells[column.key]?.status === "conflict") toPick += 1;
    }
  }

  return {
    columns,
    rows: sorted.map((row) => ({
      rowKey: row.rowKey,
      rowId: row.rowId,
      included: row.included,
      leftOutReason: row.leftOutReason,
      flags: row.flags,
      ...(row.change !== undefined ? { change: row.change } : {}),
      cells: row.cells,
    })),
    counts: {
      rows: sorted.length,
      included: includedRows.length,
      unticked: sorted.filter((row) => row.unticked).length,
      unpicked: sorted.filter((row) => row.unpicked).length,
      toPick,
      missing: sorted.filter((row) => missingRows.has(row.rowId)).length,
      unreadable: sorted.filter((row) => columns.some((column) => column.visible && row.cells[column.key]?.status === "unparsed")).length,
    },
    totals,
  };
}

export function formatCellForView(
  cell: { value: string | number | null; display: string; status: string } | undefined,
  type: ColumnType,
  dateFormat: "MDY" | "ISO",
): string {
  if (!cell || cell.status === "empty" || cell.status === "followup" || cell.status === "conflict" || cell.status === "unparsed") return "";
  if (cell.value === null || cell.value === "" || cell.display === "") return "";
  if (type === "date") return formatViewDate(typeof cell.value === "string" ? cell.value : cell.display, dateFormat);
  if (type === "money") return typeof cell.value === "number" ? displayOf("money", cell.value) : cell.display;
  if (type === "integer") return typeof cell.value === "number" ? displayOf("integer", cell.value) : cell.display;
  if (type === "number" || type === "percent") return cell.display;
  if (type === "yesno") {
    const text = String(cell.value).toLowerCase();
    return text === "yes" || text === "no" ? text : cell.display;
  }
  return cell.display;
}

export function formatViewDate(iso: string, dateFormat: "MDY" | "ISO"): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return "";
  if (dateFormat === "ISO") return `${match[1]}-${match[2]}-${match[3]}`;
  return `${match[2]}/${match[3]}/${match[1]}`;
}

/** Thousands separator for money shown in the grid. Export keeps the plain form. */
export function formatMoneyForGrid(plain: string): string {
  const match = /^(-?)(\d+)\.(\d{2})$/.exec(plain);
  if (!match) return plain;
  const whole = match[2]!.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${match[1]}${whole}.${match[3]}`;
}

export function formatCellForGrid(
  cell: { value: string | number | null; display: string; status: string } | undefined,
  type: ColumnType,
  dateFormat: "MDY" | "ISO",
): string {
  const text = formatCellForView(cell, type, dateFormat);
  return type === "money" && text !== "" ? formatMoneyForGrid(text) : text;
}
