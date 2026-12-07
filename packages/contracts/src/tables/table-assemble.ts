import type { Column, ColumnType, Filter, MergePolicy, TableSpec, Total, Window } from "./table-spec";
import {
  canonicalTableJson,
  dateInWindow,
  monthsInWindow,
  perPeriodValue,
  roundHalfAway,
  specDigest,
  TABLE_ENGINE_VERSION,
} from "./table-spec";
import type { TablePart, TablePartStats, VerifiedCell } from "./table-verify";

export const EXTRACTED_TABLE_SCHEMA = "hive.extracted-table/1" as const;

export type CellSource = { documentId: string; fileName: string; page: number; quote: string };
export type CellCandidate = { value: string | number | null; display: string; asWritten: string | null; sources: CellSource[] };

export type ExtractedCell = {
  value: string | number | null;
  display: string;
  status: "ok" | "empty" | "unparsed" | "conflict" | "computed" | "followup";
  asWritten: string | null;
  sources: CellSource[];
  candidates?: CellCandidate[];
  history?: CellCandidate[];
  flags: string[];
};

export type ExtractedRow = {
  rowId: string;
  cells: Record<string, ExtractedCell>;
  flags: string[];
  sourceDocumentIds: string[];
  version?: string | null;
  change?: string;
};

export type ExtractedTable = {
  schema: typeof EXTRACTED_TABLE_SCHEMA;
  specId: string;
  specTitle: string;
  specDigest: string;
  engineVersion: typeof TABLE_ENGINE_VERSION;
  caseDate: string | null;
  columns: { key: string; header: string; type: ColumnType; source: Column["source"] }[];
  rows: ExtractedRow[];
  totals: { label: string; column: string; op: Total["op"]; value: number | null; rowsCounted: number; rowsSkipped: number }[];
  missing: { rowId: string; column: string }[];
  conflicts: { rowId: string; column: string }[];
  documents: {
    documentId: string;
    fileName: string;
    documentDate: string | null;
    pagesRead: number[];
    pagesUnread: { page: number; reason: string }[];
    rowsFound: number;
    status: "rows" | "no_rows" | "unread" | "partly_unread";
  }[];
  stats: {
    rowsProposed: number;
    rowsKept: number;
    rowsMerged: number;
    cellsProposed: number;
    cellsKept: number;
    droppedByReason: Record<string, number>;
    filteredOut: Record<string, number>;
    duplicatesInPart: number;
  };
};

type Origin = { docIndex: number; page: number; position: number };

type WorkRow = {
  cells: Record<string, ExtractedCell>;
  flags: string[];
  sourceDocumentIds: string[];
  origin: Origin;
  version?: string | null;
  change?: string;
};

export type AssembleDocument = { documentId: string; fileName: string; totalPages: number };
export type FailedPage = { page: number; reason: string };

function moneyDisplay(value: number): string {
  const negative = value < 0;
  const cents = roundHalfAway(Math.abs(value) * 100, 0);
  const whole = Math.trunc(cents / 100);
  const frac = Math.trunc(cents % 100);
  return `${negative ? "-" : ""}${whole}.${String(frac).padStart(2, "0")}`;
}

function plainNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  const text = String(roundHalfAway(value, 8));
  return text;
}

export function displayOf(type: ColumnType, value: string | number | null): string {
  if (value === null) return "";
  if (typeof value === "string") return value;
  if (type === "money") return moneyDisplay(value);
  if (type === "percent") return Number.isInteger(value) ? String(value) : moneyDisplay(value);
  if (type === "integer") return String(Math.trunc(value));
  if (type === "number") return plainNumber(value);
  return String(value);
}

function emptyCell(status: ExtractedCell["status"] = "empty", flags: string[] = []): ExtractedCell {
  return { value: null, display: "", status, asWritten: null, sources: [], flags };
}

function foldKey(text: string): string {
  return text
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

/** Same token the merge uses. Text-like types are folded; other types stay as written. */
export function mergeKeyToken(type: ColumnType, token: string): string | null {
  if (token === "") return null;
  if (type === "text" || type === "option" || type === "yesno") {
    const folded = foldKey(token);
    return folded === "" ? null : folded;
  }
  return token;
}

function keyPart(column: Column, cell: ExtractedCell | undefined): string | null {
  if (!cell || cell.status === "empty" || cell.status === "unparsed" || cell.status === "conflict" || cell.value === null || cell.value === "") {
    return null;
  }
  return mergeKeyToken(column.type, String(cell.value));
}

function earlier(a: Origin, b: Origin): Origin {
  if (a.docIndex !== b.docIndex) return a.docIndex < b.docIndex ? a : b;
  if (a.page !== b.page) return a.page < b.page ? a : b;
  return a.position <= b.position ? a : b;
}

function cloneCell(cell: ExtractedCell): ExtractedCell {
  return {
    ...cell,
    flags: [...cell.flags],
    sources: cell.sources.map((source) => ({ ...source })),
    ...(cell.candidates ? { candidates: cell.candidates.map((item) => ({ ...item, sources: item.sources.map((source) => ({ ...source })) })) } : {}),
    ...(cell.history ? { history: cell.history.map((item) => ({ ...item, sources: item.sources.map((source) => ({ ...source })) })) } : {}),
  };
}

function cloneRow(row: WorkRow): WorkRow {
  return {
    ...row,
    flags: [...row.flags],
    sourceDocumentIds: [...row.sourceDocumentIds],
    cells: Object.fromEntries(Object.entries(row.cells).map(([key, cell]) => [key, cloneCell(cell)])),
  };
}

function candidateOf(cell: ExtractedCell): CellCandidate {
  return { value: cell.value, display: cell.display, asWritten: cell.asWritten, sources: cell.sources.map((source) => ({ ...source })) };
}

function sourcesFor(display: string, cells: readonly ExtractedCell[]): CellSource[] {
  return cells.filter((cell) => cell.display === display).flatMap((cell) => cell.sources);
}

function distinctParsed(cells: readonly ExtractedCell[]): ExtractedCell[] {
  const seen = new Set<string>();
  const out: ExtractedCell[] = [];
  for (const cell of cells) {
    if (cell.status !== "ok" && cell.status !== "computed") continue;
    if (seen.has(cell.display)) continue;
    seen.add(cell.display);
    out.push(cell);
  }
  return out;
}

function conflictCell(parsed: readonly ExtractedCell[], history: CellCandidate[]): ExtractedCell {
  return {
    value: null,
    display: "",
    status: "conflict",
    asWritten: null,
    sources: parsed.flatMap((cell) => cell.sources),
    candidates: parsed.map((cell) => ({ ...candidateOf(cell), sources: sourcesFor(cell.display, parsed) })),
    ...(history.length > 0 ? { history } : {}),
    flags: [],
  };
}

function chosenCell(winner: ExtractedCell, all: readonly ExtractedCell[], history: CellCandidate[]): ExtractedCell {
  const cell: ExtractedCell = {
    ...cloneCell(winner),
    sources: sourcesFor(winner.display, all),
    flags: [...winner.flags],
  };
  if (history.length > 0) cell.history = history;
  delete cell.candidates;
  return cell;
}

function byDate(row: WorkRow, key: string): string | null {
  const cell = row.cells[key];
  if (!cell || (cell.status !== "ok" && cell.status !== "computed") || typeof cell.value !== "string" || cell.value === "") return null;
  return cell.value;
}

function pageNumbers(cell: ExtractedCell): number[] {
  const parsed = cell.display
    .split(",")
    .map((part) => part.trim())
    .filter((part) => /^[0-9]+$/.test(part))
    .map((part) => Number(part));
  if (parsed.length > 0 || cell.display === "") return parsed;
  return [...new Set(cell.sources.map((source) => source.page))].sort((a, b) => a - b);
}

/** Page lists in row order (document order), with a page number kept once. */
function joinPageLists(rows: readonly WorkRow[], column: Column): ExtractedCell {
  const present = rows.flatMap((row) => (row.cells[column.key] ? [row.cells[column.key]!] : []));
  if (present.length === 0) return emptyCell();
  const parsed = present.filter((cell) => cell.status === "ok" || cell.status === "computed");
  const unparsed = present.filter((cell) => cell.status === "unparsed").map(candidateOf);
  if (parsed.length === 0) {
    const first = present.find((cell) => cell.status === "unparsed") ?? present[0]!;
    return { ...cloneCell(first), sources: present.flatMap((cell) => cell.sources) };
  }
  const seen = new Set<number>();
  const pages: number[] = [];
  for (const row of rows) {
    const cell = row.cells[column.key];
    if (!cell || (cell.status !== "ok" && cell.status !== "computed")) continue;
    for (const page of pageNumbers(cell)) {
      if (seen.has(page)) continue;
      seen.add(page);
      pages.push(page);
    }
  }
  const text = pages.join(", ");
  const distinct = distinctParsed(parsed);
  if (distinct.length <= 1 && (distinct[0]?.display ?? "") === text) return chosenCell(distinct[0] ?? parsed[0]!, parsed, unparsed);
  return {
    value: text,
    display: text,
    status: "ok",
    asWritten: null,
    sources: parsed.flatMap((cell) => cell.sources),
    flags: [],
  };
}

function policyFor(spec: TableSpec, column: Column): MergePolicy {
  const given = spec.merge!.policies[column.key];
  if (given) return given;
  if (column.source === "document" && (column.document === "fileName" || column.document === "pages")) return { policy: "join" };
  return { policy: "conflict" };
}

function mergeCells(rows: readonly WorkRow[], column: Column, policy: MergePolicy): ExtractedCell {
  const present = rows.flatMap((row) => (row.cells[column.key] ? [row.cells[column.key]!] : []));
  if (present.length === 0) return emptyCell();
  const parsed = present.filter((cell) => cell.status === "ok" || cell.status === "computed");
  const unparsed = present.filter((cell) => cell.status === "unparsed").map(candidateOf);
  if (parsed.length === 0) {
    const first = present.find((cell) => cell.status === "unparsed") ?? present[0]!;
    return { ...cloneCell(first), sources: present.flatMap((cell) => cell.sources) };
  }
  const distinct = distinctParsed(parsed);
  const restHistory = (winner: ExtractedCell | null) => [
    ...distinct.filter((cell) => cell !== winner && cell.display !== winner?.display).map((cell) => ({ ...candidateOf(cell), sources: sourcesFor(cell.display, parsed) })),
    ...unparsed,
  ];
  if (policy.policy === "join") {
    const text = distinct.map((cell) => cell.display).filter((item) => item !== "");
    if (text.length <= 1) return chosenCell(distinct[0] ?? parsed[0]!, parsed, unparsed);
    const joined = text.join(" / ");
    return {
      value: joined,
      display: joined,
      status: "ok",
      asWritten: distinct.map((cell) => cell.asWritten ?? cell.display).join(" / "),
      sources: parsed.flatMap((cell) => cell.sources),
      flags: [],
    };
  }
  if (policy.policy === "prefer_not") {
    const others = distinct.filter((cell) => cell.value !== policy.value);
    if (others.length === 0) return chosenCell(distinct[0]!, parsed, unparsed);
    if (others.length === 1) {
      const dropped = distinct.filter((cell) => cell.value === policy.value).map((cell) => ({ ...candidateOf(cell), sources: sourcesFor(cell.display, parsed) }));
      return chosenCell(others[0]!, parsed, [...dropped, ...unparsed]);
    }
    return conflictCell(others, [...distinct.filter((cell) => cell.value === policy.value).map(candidateOf), ...unparsed]);
  }
  if (policy.policy === "earliest" || policy.policy === "latest") {
    const ranked = [...distinct].sort((a, b) => {
      if (typeof a.value === "number" && typeof b.value === "number") return a.value - b.value;
      return String(a.value).localeCompare(String(b.value));
    });
    const winner = policy.policy === "earliest" ? ranked[0]! : ranked[ranked.length - 1]!;
    if (distinct.length === 1) return chosenCell(winner, parsed, unparsed);
    return chosenCell(winner, parsed, restHistory(winner));
  }
  if (policy.policy === "latest_by") {
    if (rows.some((row) => byDate(row, policy.by) === null)) return conflictCell(distinct, unparsed);
    const ranked = rows
      .map((row) => ({ row, date: byDate(row, policy.by), cell: row.cells[column.key] }))
      .filter((item): item is { row: WorkRow; date: string; cell: ExtractedCell } => item.date !== null && !!item.cell && (item.cell.status === "ok" || item.cell.status === "computed"))
      .sort((a, b) => a.date.localeCompare(b.date));
    const latestDate = ranked[ranked.length - 1]?.date;
    const latest = ranked.filter((item) => item.date === latestDate);
    const latestDistinct = distinctParsed(latest.map((item) => item.cell));
    if (latestDistinct.length === 1) return chosenCell(latestDistinct[0]!, parsed, restHistory(latestDistinct[0]!));
    return conflictCell(distinct, unparsed);
  }
  if (distinct.length === 1) return chosenCell(distinct[0]!, parsed, unparsed);
  return conflictCell(distinct, unparsed);
}

function mergeRows(spec: TableSpec, rows: WorkRow[]): { rows: WorkRow[]; rowsMerged: number } {
  if (!spec.merge) return { rows, rowsMerged: 0 };
  const groups: WorkRow[][] = [];
  const index = new Map<string, WorkRow[]>();
  rows.forEach((row, rowIndex) => {
    const parts = spec.merge!.by.map((key) => keyPart(spec.columns.find((column) => column.key === key)!, row.cells[key]));
    if (parts.some((part) => part === null)) {
      groups.push([row]);
      return;
    }
    const id = parts.join("\u0000");
    let group = index.get(id);
    if (!group) {
      group = [];
      index.set(id, group);
      groups.push(group);
    }
    group.push(row);
    void rowIndex;
  });
  const merged = groups.map((group) => {
    if (group.length === 1) return group[0]!;
    const cells: Record<string, ExtractedCell> = {};
    for (const column of spec.columns) {
      if (column.source === "computed" || column.source === "followup") continue;
      if (spec.merge!.by.includes(column.key)) {
        const first = group.find((row) => row.cells[column.key])?.cells[column.key];
        if (!first) continue;
        cells[column.key] = { ...cloneCell(first), sources: group.flatMap((row) => row.cells[column.key]?.sources ?? []) };
        continue;
      }
      const policy = policyFor(spec, column);
      cells[column.key] = column.source === "document" && column.document === "pages" && policy.policy === "join"
        ? joinPageLists(group, column)
        : mergeCells(group, column, policy);
    }
    return {
      cells,
      flags: [...new Set(group.flatMap((row) => row.flags))],
      sourceDocumentIds: [...new Set(group.flatMap((row) => row.sourceDocumentIds))],
      origin: group.map((row) => row.origin).reduce(earlier),
    } satisfies WorkRow;
  });
  return { rows: merged, rowsMerged: rows.length - merged.length };
}

function inputFlag(cell: ExtractedCell | undefined, key: string): string | null {
  if (!cell || cell.status === "empty" || cell.value === null || cell.value === "") return `input_empty:${key}`;
  if (cell.status === "unparsed") return `input_unparsed:${key}`;
  if (cell.status === "conflict") return `input_conflict:${key}`;
  return null;
}

function computedCell(type: ColumnType, value: string | number, flags: string[] = []): ExtractedCell {
  return { value, display: displayOf(type, value), status: "computed", asWritten: null, sources: [], flags };
}

function applyComputed(spec: TableSpec, row: WorkRow, caseDate: string | null): void {
  for (const column of spec.columns) {
    if (column.source !== "computed" || !column.compute || column.compute.op === "change_from_previous_version") continue;
    const compute = column.compute;
    const fail = (flag: string) => {
      row.cells[column.key] = emptyCell("empty", [flag]);
    };
    if (compute.op === "per_period") {
      const amountFlag = inputFlag(row.cells[compute.amount], compute.amount);
      const perFlag = inputFlag(row.cells[compute.per], compute.per);
      if (amountFlag) {
        fail(amountFlag);
        continue;
      }
      if (perFlag) {
        fail(perFlag);
        continue;
      }
      const amount = row.cells[compute.amount]!.value;
      const per = String(row.cells[compute.per]!.value);
      if (typeof amount !== "number") {
        fail(`input_unparsed:${compute.amount}`);
        continue;
      }
      const value = perPeriodValue(amount, per, compute.to);
      if (value === "cannot_convert_period") fail("cannot_convert_period");
      else row.cells[column.key] = computedCell(column.type, value);
      continue;
    }
    if (compute.op === "in_window") {
      const flag = inputFlag(row.cells[compute.date], compute.date);
      if (flag) {
        fail(flag);
        continue;
      }
      const date = String(row.cells[compute.date]!.value);
      row.cells[column.key] = computedCell(column.type, caseDate && dateInWindow(date, caseDate, compute.window) ? "yes" : "no");
      continue;
    }
    if (compute.op === "at_least") {
      const flag = inputFlag(row.cells[compute.column], compute.column);
      if (flag) {
        fail(flag);
        continue;
      }
      const value = row.cells[compute.column]!.value;
      row.cells[column.key] = computedCell(column.type, typeof value === "number" && value >= compute.value ? "yes" : "no");
      continue;
    }
    if (compute.op === "is_one_of") {
      const flag = inputFlag(row.cells[compute.column], compute.column);
      if (flag) {
        fail(flag);
        continue;
      }
      row.cells[column.key] = computedCell(column.type, compute.values.includes(String(row.cells[compute.column]!.value)) ? "yes" : "no");
      continue;
    }
    if (compute.op === "days_between") {
      const fromFlag = inputFlag(row.cells[compute.from], compute.from);
      if (fromFlag) {
        fail(fromFlag);
        continue;
      }
      const toIso = compute.to === "caseDate" ? caseDate : (typeof row.cells[compute.to]?.value === "string" ? row.cells[compute.to]!.value : null);
      if (compute.to !== "caseDate") {
        const toFlag = inputFlag(row.cells[compute.to], compute.to);
        if (toFlag) {
          fail(toFlag);
          continue;
        }
      } else if (!caseDate) {
        fail("input_empty:caseDate");
        continue;
      }
      const from = String(row.cells[compute.from]!.value);
      const to = String(toIso);
      const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
      row.cells[column.key] = computedCell(column.type, days);
    }
  }
}

function valuePasses(value: string | number | null, filter: Filter, caseDate: string | null): boolean {
  if (filter.op === "equals") return value === filter.value || String(value) === String(filter.value);
  if (filter.op === "one_of") return Array.isArray(filter.value) && filter.value.includes(String(value));
  if (filter.op === "at_least") return typeof value === "number" && typeof filter.value === "number" && value >= filter.value;
  if (filter.op === "at_most") return typeof value === "number" && typeof filter.value === "number" && value <= filter.value;
  return typeof value === "string" && !!filter.window && !!caseDate && dateInWindow(value, caseDate, filter.window);
}

function passesFilter(row: WorkRow, filter: Filter, caseDate: string | null): boolean {
  const cell = row.cells[filter.column];
  if (!cell || cell.status === "empty") {
    if (filter.keepEmpty) {
      row.flags.push(`filter_value_missing:${filter.column}`);
      return true;
    }
    return false;
  }
  if (cell.status === "unparsed") {
    row.flags.push(`filter_value_unreadable:${filter.column}`);
    return true;
  }
  if (cell.status === "conflict") return (cell.candidates ?? []).some((candidate) => valuePasses(candidate.value, filter, caseDate));
  return valuePasses(cell.value, filter, caseDate);
}

function versionStamp(row: WorkRow, key: string): string | null {
  const cell = row.cells[key];
  if (!cell || cell.status === "empty" || cell.status === "unparsed" || cell.status === "conflict" || cell.value === null || cell.value === "") return null;
  return String(cell.value);
}

function show(display: string | undefined): string {
  return display ? display : "blank";
}

function compareRows(spec: TableSpec, previous: WorkRow, row: WorkRow): string {
  const changes: string[] = [];
  for (const key of spec.version?.compare ?? []) {
    const header = spec.columns.find((column) => column.key === key)?.header ?? key;
    const oldDisplay = previous.cells[key]?.display ?? "";
    const newDisplay = row.cells[key]?.display ?? "";
    if (oldDisplay !== newDisplay) changes.push(`${header} ${show(oldDisplay)} → ${show(newDisplay)}`);
  }
  return changes.length === 0 ? "same" : `changed: ${changes.join("; ")}`;
}

function setChange(spec: TableSpec, row: WorkRow, change: string): void {
  row.change = change;
  const column = spec.columns.find((item) => item.compute?.op === "change_from_previous_version");
  if (!column) return;
  row.cells[column.key] = { value: change, display: change, status: "computed", asWritten: null, sources: [], flags: [] };
}

function applyVersions(spec: TableSpec, rows: WorkRow[]): WorkRow[] {
  if (spec.shape !== "version_item" || !spec.version || !spec.merge) return rows;
  const versionKey = spec.version.column;
  const itemKeys = spec.merge.by.filter((key) => key !== versionKey);
  const versions = [...new Set(rows.flatMap((row) => {
    const stamp = versionStamp(row, versionKey);
    return stamp ? [stamp] : [];
  }))].sort();
  const groups = new Map<string, WorkRow[]>();
  const solos: WorkRow[] = [];
  rows.forEach((row, index) => {
    const stamp = versionStamp(row, versionKey);
    if (!stamp) {
      row.flags.push("version_missing");
      solos.push(row);
      return;
    }
    const parts = itemKeys.map((key) => keyPart(spec.columns.find((column) => column.key === key)!, row.cells[key]));
    if (parts.some((part) => part === null)) {
      solos.push(row);
      return;
    }
    const id = parts.join("\u0000");
    const group = groups.get(id) ?? [];
    group.push(row);
    groups.set(id, group);
    void index;
  });
  const produced: WorkRow[] = [...solos];
  for (const group of groups.values()) {
    const byVersion = new Map<string, WorkRow>();
    for (const row of group) {
      const stamp = versionStamp(row, versionKey);
      if (stamp) byVersion.set(stamp, row);
    }
    let previous: WorkRow | null = null;
    for (const version of versions) {
      const row = byVersion.get(version);
      if (row) {
        setChange(spec, row, previous ? compareRows(spec, previous, row) : "new");
        row.version = version;
        produced.push(row);
        previous = row;
      } else if (previous) {
        const removed = cloneRow(previous);
        removed.cells[versionKey] = { value: version, display: version, status: "computed", asWritten: null, sources: [], flags: [] };
        removed.flags.push("removed_in_version");
        removed.version = version;
        setChange(spec, removed, "removed");
        produced.push(removed);
        previous = null;
      }
    }
  }
  return produced;
}

function sortRows(spec: TableSpec, rows: WorkRow[]): WorkRow[] {
  return [...rows].sort((a, b) => {
    for (const key of spec.sort) {
      const left = a.cells[key.column]?.display ?? "";
      const right = b.cells[key.column]?.display ?? "";
      if (left === right) continue;
      const order = left < right ? -1 : 1;
      return key.direction === "asc" ? order : -order;
    }
    if (a.origin.docIndex !== b.origin.docIndex) return a.origin.docIndex - b.origin.docIndex;
    if (a.origin.page !== b.origin.page) return a.origin.page - b.origin.page;
    return a.origin.position - b.origin.position;
  });
}

type TotalCell = {
  value: string | number | null;
  status: string;
  candidates?: readonly { value: string | number | null }[];
};

function whereMatches(row: { cells: Record<string, TotalCell | undefined> }, where: Total["where"]): boolean {
  if (!where) return true;
  const cell = row.cells[where.column];
  if (!cell) return false;
  if (cell.status === "conflict") return (cell.candidates ?? []).some((candidate) => String(candidate.value) === where.equals);
  return String(cell.value) === where.equals;
}

function countable(cell: TotalCell | undefined): cell is TotalCell & { value: number } {
  return !!cell && (cell.status === "ok" || cell.status === "computed" || cell.status === "picked") && typeof cell.value === "number";
}

function skipBucket(cell: TotalCell | undefined): "missing" | "unreadable" | "toPick" {
  if (cell?.status === "conflict") return "toPick";
  if (cell?.status === "unparsed") return "unreadable";
  if (cell && (cell.status === "ok" || cell.status === "computed" || cell.status === "picked") && cell.value !== null && cell.value !== "") {
    return "unreadable";
  }
  return "missing";
}

export type TableTotal = {
  label: string;
  column: string;
  op: Total["op"];
  value: number | null;
  rowsCounted: number;
  rowsSkipped: number;
  skippedReasons: { missing: number; unreadable: number; toPick: number };
};

/** Totals over the given rows. Skipped rows are counted, with a reason when the cell itself cannot be used. */
export function computeTableTotals(
  spec: TableSpec,
  rows: readonly { cells: Record<string, TotalCell | undefined> }[],
  caseDate: string | null,
): TableTotal[] {
  return spec.totals.map((total) => {
    const dateColumn = total.op === "monthly_average_over_window" && total.window ? windowDateColumn(spec, total.window) : null;
    const skippedReasons = { missing: 0, unreadable: 0, toPick: 0 };
    const counted: { cells: Record<string, TotalCell | undefined> }[] = [];
    for (const row of rows) {
      const whereOk = whereMatches(row, total.where);
      const cell = row.cells[total.column];
      const ready = countable(cell);
      let inWindow = true;
      if (total.op === "monthly_average_over_window" && total.window && dateColumn) {
        const date = row.cells[dateColumn];
        inWindow = !!date && typeof date.value === "string" && !!caseDate && dateInWindow(date.value, caseDate, total.window);
      }
      if (whereOk && ready && inWindow) {
        counted.push(row);
        continue;
      }
      if (!whereOk || (ready && !inWindow)) continue;
      skippedReasons[skipBucket(cell)] += 1;
    }
    const rowsCounted = counted.length;
    const rowsSkipped = rows.length - rowsCounted;
    let value: number | null = null;
    if (total.op === "count") value = rowsCounted;
    else if (rowsCounted > 0) {
      const sum = counted.reduce((totalValue, row) => totalValue + (row.cells[total.column]!.value as number), 0);
      if (total.op === "average") value = roundHalfAway(sum / rowsCounted, 2);
      else if (total.op === "monthly_average_over_window" && total.window) {
        const months = monthsInWindow(total.window);
        value = months ? roundHalfAway(sum / months, 2) : null;
      } else value = roundHalfAway(sum, 2);
    }
    return { label: total.label, column: total.column, op: total.op, value, rowsCounted, rowsSkipped, skippedReasons };
  });
}

function windowDateColumn(spec: TableSpec, window: Window): string | null {
  const filters = spec.filters.filter((filter) => filter.op === "in_window");
  const same = filters.filter((filter) => canonicalTableJson(filter.window) === canonicalTableJson(window));
  return (same[0] ?? filters[0])?.column ?? null;
}

function rangeStart(pageRange: string): number {
  return Number(pageRange.split("-")[0] ?? 0);
}

function fromVerified(part: TablePart, cell: VerifiedCell, type: ColumnType): ExtractedCell {
  return {
    value: cell.value,
    display: cell.status === "ok" && cell.value !== null ? displayOf(type, cell.value) : "",
    status: cell.status,
    asWritten: cell.asWritten,
    sources: [{ documentId: part.documentId, fileName: part.fileName, page: cell.source.page, quote: cell.source.quote }],
    flags: [...cell.flags],
  };
}

export function assembleTable(
  spec: TableSpec,
  caseDate: string | null,
  documents: readonly AssembleDocument[],
  parts: readonly TablePart[],
  failedPages: Readonly<Record<string, readonly FailedPage[]>> = {},
): ExtractedTable {
  const docIndex = new Map(documents.map((document, index) => [document.documentId, index]));
  const fallbackDate = new Map<string, string | null>();
  for (const document of documents) {
    const ordered = parts.filter((part) => part.documentId === document.documentId).sort((a, b) => rangeStart(a.pageRange) - rangeStart(b.pageRange));
    fallbackDate.set(document.documentId, ordered.find((part) => part.documentDate)?.documentDate ?? null);
  }
  const initial: WorkRow[] = [];
  for (const part of parts) {
    const index = docIndex.get(part.documentId) ?? documents.length;
    part.rows.forEach((row) => {
      const cells: Record<string, ExtractedCell> = {};
      for (const column of spec.columns) {
        if (column.source === "read" || column.source === "classify") {
          const verified = row.cells[column.key];
          if (verified) cells[column.key] = fromVerified(part, verified, column.type);
        }
      }
      const pages = [...new Set(row.evidence.map((item) => item.page))].sort((a, b) => a - b);
      const evidenceSources = row.evidence.map((item) => ({
        documentId: part.documentId,
        fileName: part.fileName,
        page: item.page,
        quote: item.quote,
      }));
      for (const column of spec.columns) {
        if (column.source !== "document" || !column.document) continue;
        if (column.document === "fileName") {
          cells[column.key] = { value: part.fileName, display: part.fileName, status: "ok", asWritten: null, sources: evidenceSources, flags: [] };
        } else if (column.document === "pages") {
          const text = pages.join(", ");
          cells[column.key] = { value: text, display: text, status: "ok", asWritten: null, sources: evidenceSources, flags: [] };
        } else {
          const date = part.documentDate ?? fallbackDate.get(part.documentId) ?? null;
          cells[column.key] = date
            ? { value: date, display: date, status: "ok", asWritten: null, sources: evidenceSources, flags: [] }
            : emptyCell();
        }
      }
      for (const column of spec.columns) {
        if (column.source === "followup") cells[column.key] = emptyCell("followup");
      }
      initial.push({
        cells,
        flags: [],
        sourceDocumentIds: [part.documentId],
        origin: { docIndex: index, page: row.evidence[0]?.page ?? 0, position: row.position },
      });
    });
  }
  const merged = mergeRows(spec, initial);
  for (const row of merged.rows) applyComputed(spec, row, caseDate);
  const filteredOut: Record<string, number> = {};
  let current = merged.rows;
  spec.filters.forEach((filter, index) => {
    const next: WorkRow[] = [];
    for (const row of current) {
      if (passesFilter(row, filter, caseDate)) next.push(row);
      else filteredOut[String(index)] = (filteredOut[String(index)] ?? 0) + 1;
    }
    current = next;
  });
  current = applyVersions(spec, current);
  const ordered = sortRows(spec, current);
  const rows: ExtractedRow[] = ordered.map((row, index) => ({
    rowId: `R${String(index + 1).padStart(3, "0")}`,
    cells: row.cells,
    flags: row.flags,
    sourceDocumentIds: row.sourceDocumentIds,
    ...(row.version !== undefined ? { version: row.version } : {}),
    ...(row.change !== undefined ? { change: row.change } : {}),
  }));
  const totals = computeTableTotals(spec, rows, caseDate).map((total) => ({
    label: total.label,
    column: total.column,
    op: total.op,
    value: total.value,
    rowsCounted: total.rowsCounted,
    rowsSkipped: total.rowsSkipped,
  }));
  const missing = rows.flatMap((row) =>
    spec.columns
      .filter((column) => column.required && (column.source === "read" || column.source === "classify"))
      .filter((column) => !row.cells[column.key] || row.cells[column.key]!.status === "empty")
      .map((column) => ({ rowId: row.rowId, column: column.key })),
  );
  const conflicts = rows.flatMap((row) =>
    Object.entries(row.cells)
      .filter(([, cell]) => cell.status === "conflict")
      .map(([column]) => ({ rowId: row.rowId, column })),
  );
  const droppedByReason: Record<string, number> = {};
  let rowsProposed = 0;
  let rowsKept = 0;
  let cellsProposed = 0;
  let cellsKept = 0;
  let duplicatesInPart = 0;
  for (const part of parts) {
    rowsProposed += part.stats.rowsProposed;
    rowsKept += part.stats.rowsKept;
    cellsProposed += part.stats.cellsProposed;
    cellsKept += part.stats.cellsKept;
    duplicatesInPart += part.stats.droppedByReason.duplicate_in_part ?? 0;
    for (const [reason, count] of Object.entries(part.stats.droppedByReason)) droppedByReason[reason] = (droppedByReason[reason] ?? 0) + count;
    for (const [reason, count] of Object.entries(part.stats.malformed)) droppedByReason[reason] = (droppedByReason[reason] ?? 0) + count;
  }
  const documentRows = documents.map((document) => {
    const owned = parts.filter((part) => part.documentId === document.documentId);
    const pagesRead = [...new Set(owned.flatMap((part) => part.pagesGiven))].sort((a, b) => a - b);
    const pagesUnread = [...(failedPages[document.documentId] ?? [])];
    const rowsFound = owned.reduce((sum, part) => sum + part.rows.length, 0);
    const status = pagesRead.length === 0 ? "unread" : pagesUnread.length > 0 ? "partly_unread" : rowsFound > 0 ? "rows" : "no_rows";
    return {
      documentId: document.documentId,
      fileName: document.fileName,
      documentDate: fallbackDate.get(document.documentId) ?? null,
      pagesRead,
      pagesUnread,
      rowsFound,
      status,
    } as const;
  });
  return {
    schema: EXTRACTED_TABLE_SCHEMA,
    specId: spec.id,
    specTitle: spec.title,
    specDigest: specDigest(spec),
    engineVersion: TABLE_ENGINE_VERSION,
    caseDate,
    columns: spec.columns.map((column) => ({ key: column.key, header: column.header, type: column.type, source: column.source })),
    rows,
    totals,
    missing,
    conflicts,
    documents: documentRows,
    stats: { rowsProposed, rowsKept, rowsMerged: merged.rowsMerged, cellsProposed, cellsKept, droppedByReason, filteredOut, duplicatesInPart },
  };
}

function partFirstPage(part: TablePart): number {
  let first = Number.POSITIVE_INFINITY;
  for (const page of part.pagesGiven) if (page < first) first = page;
  return first;
}

/** One non-overlapping set per document: earlier first page, then the longer part. */
export function selectNonOverlappingParts(parts: readonly TablePart[]): TablePart[] {
  const byDocument = new Map<string, TablePart[]>();
  for (const part of parts) {
    const list = byDocument.get(part.documentId);
    if (list) list.push(part);
    else byDocument.set(part.documentId, [part]);
  }
  const selected: TablePart[] = [];
  for (const group of byDocument.values()) {
    const sorted = [...group].sort((a, b) => partFirstPage(a) - partFirstPage(b) || b.pagesGiven.length - a.pagesGiven.length);
    const taken = new Set<number>();
    for (const part of sorted) {
      if (part.pagesGiven.length === 0 || part.pagesGiven.some((page) => taken.has(page))) continue;
      for (const page of part.pagesGiven) taken.add(page);
      selected.push(part);
    }
  }
  return selected;
}

export type { TablePartStats };
