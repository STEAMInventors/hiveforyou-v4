import { parseFindingDateTokenToIso } from "../analysis/study-verification";
import { checkQuote, normalizeQuoteText, type VerificationPage } from "../pipeline/verify-quotes";
import type { AnswerCell, AnswerRow, TableAnswer } from "./table-answer";
import type { Column, TableSpec } from "./table-spec";

export type VerifiedCell = {
  value: string | number | null;
  asWritten: string;
  status: "ok" | "unparsed";
  flags: string[];
  source: { page: number; quote: string };
};

export type VerifiedRow = {
  cells: Record<string, VerifiedCell>;
  evidence: { page: number; quote: string }[];
  position: number;
};

export type TablePartStats = {
  rowsProposed: number;
  rowsKept: number;
  cellsProposed: number;
  cellsKept: number;
  droppedByReason: Record<string, number>;
  malformed: Record<string, number>;
};

export type TablePart = {
  documentId: string;
  fileName: string;
  pageRange: string;
  pagesGiven: number[];
  documentDate: string | null;
  rows: VerifiedRow[];
  pagesWithNoRows: number[];
  instructionsIgnored: { page: number; quote: string }[];
  stats: TablePartStats;
};

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

const OPTION_ALIASES: Record<string, string> = {
  weekly: "week",
  monthly: "month",
  quarterly: "quarter",
  yearly: "year",
  annually: "year",
  daily: "day",
  biweekly: "two weeks",
  "every two weeks": "two weeks",
  "every other week": "two weeks",
  "semi-monthly": "half month",
  "twice a month": "half month",
};

function bump(counts: Record<string, number>, reason: string): void {
  counts[reason] = (counts[reason] ?? 0) + 1;
}

function yearsOnPages(pages: readonly VerificationPage[]): number[] {
  const years = new Set<number>();
  for (const page of pages) {
    for (const match of page.text.matchAll(/\b(?:19|20)\d{2}\b/g)) years.add(Number(match[0]));
  }
  return [...years];
}

function monthDayWithoutYear(asWritten: string): { month: number; day: number } | null {
  const numeric = /^(\d{1,2})[/-](\d{1,2})$/.exec(asWritten.trim());
  if (numeric) return { month: Number(numeric[1]), day: Number(numeric[2]) };
  const named = /^([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?$/.exec(asWritten.trim());
  if (!named) return null;
  const month = MONTHS[named[1]!.toLowerCase()];
  return month ? { month, day: Number(named[2]) } : null;
}

function isoParts(iso: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

function withinOneYear(year: number, anchors: readonly number[]): boolean {
  return anchors.some((anchor) => Math.abs(year - anchor) <= 1);
}

function parseMoneyLike(asWritten: string, percent: boolean): number | null {
  let text = asWritten.trim().replace(/[$€£¥]/g, "").replace(/\s+/g, "");
  if (percent) text = text.replace(/%$/, "");
  let negative = false;
  if (text.startsWith("(") && text.endsWith(")")) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (text.startsWith("-")) {
    negative = true;
    text = text.slice(1);
  } else if (text.endsWith("-")) {
    negative = true;
    text = text.slice(0, -1);
  }
  text = text.replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const value = Number(text);
  return negative ? -value : value;
}

function parseInteger(asWritten: string): number | null {
  const text = asWritten.trim().replace(/,/g, "").replace(/\s+/g, "");
  if (!/^-?\d+$/.test(text)) return null;
  return Number(text);
}

function mapOption(asWritten: string, options: readonly string[]): string | null {
  if (options.includes(asWritten)) return asWritten;
  let words = asWritten.trim().toLowerCase();
  const exact = options.find((option) => option.toLowerCase() === words);
  if (exact) return exact;
  for (const prefix of ["per ", "a ", "each "]) {
    if (words.startsWith(prefix)) words = words.slice(prefix.length).trim();
  }
  const mapped = OPTION_ALIASES[words] ?? words;
  return options.find((option) => option.toLowerCase() === mapped) ?? null;
}

function mapYesNo(asWritten: string): "yes" | "no" | null {
  const word = asWritten.trim().toLowerCase();
  if (word === "yes" || word === "y" || word === "x" || word === "checked" || word === "true") return "yes";
  if (word === "no" || word === "n" || word === "false" || word === "unchecked") return "no";
  return null;
}

type Dated = { value: string | number | null; flags: string[]; status: "ok" | "unparsed" };

function parseDateCell(
  asWritten: string,
  modelValue: string | number | null,
  documentDate: string | null,
  pageYears: readonly number[],
): Dated {
  const flags: string[] = [];
  const parsed = parseFindingDateTokenToIso(asWritten);
  if (parsed) {
    if (typeof modelValue === "string" && modelValue !== parsed) flags.push("model_value_differs");
    return { value: parsed, flags, status: "ok" };
  }
  if (/^[A-Za-z]+\.?\s+\d{4}$/.test(asWritten.trim())) return { value: null, flags, status: "unparsed" };
  const monthDay = monthDayWithoutYear(asWritten);
  const model = typeof modelValue === "string" ? isoParts(modelValue) : null;
  if (monthDay && model && model.month === monthDay.month && model.day === monthDay.day) {
    const anchors = documentDate ? [Number(documentDate.slice(0, 4))] : pageYears;
    if (anchors.length > 0 && withinOneYear(model.year, anchors)) {
      flags.push("year_from_document");
      return { value: modelValue as string, flags, status: "ok" };
    }
  }
  return { value: null, flags, status: "unparsed" };
}

function typedValue(column: Column, asWritten: string, modelValue: string | number | null, documentDate: string | null, pageYears: readonly number[]): Dated & { text?: string } {
  if (column.type === "text") return { value: normalizeQuoteText(asWritten), flags: [], status: "ok" };
  if (column.type === "date") return parseDateCell(asWritten, modelValue, documentDate, pageYears);
  if (column.type === "money") {
    const value = parseMoneyLike(asWritten, false);
    return value === null ? { value: null, flags: [], status: "unparsed" } : { value, flags: [], status: "ok" };
  }
  if (column.type === "number" || column.type === "percent") {
    const value = parseMoneyLike(asWritten, column.type === "percent");
    return value === null ? { value: null, flags: [], status: "unparsed" } : { value, flags: [], status: "ok" };
  }
  if (column.type === "integer") {
    const value = parseInteger(asWritten);
    return value === null ? { value: null, flags: [], status: "unparsed" } : { value, flags: [], status: "ok" };
  }
  if (column.type === "option") {
    const value = mapOption(asWritten, column.options ?? []);
    return value === null ? { value: null, flags: [], status: "unparsed" } : { value, flags: [], status: "ok" };
  }
  const yesNo = mapYesNo(asWritten);
  return yesNo === null ? { value: null, flags: [], status: "unparsed" } : { value: yesNo, flags: [], status: "ok" };
}

function contained(needle: string, quote: string): "exact" | "case" | "no" {
  const left = normalizeQuoteText(needle);
  const right = normalizeQuoteText(quote);
  if (left !== "" && right.includes(left)) return "exact";
  if (left !== "" && right.toLowerCase().includes(left.toLowerCase())) return "case";
  return "no";
}

function verifyRow(
  row: AnswerRow,
  spec: TableSpec,
  pages: ReadonlyMap<number, string>,
  documentDate: string | null,
  pageYears: readonly number[],
  dropped: Record<string, number>,
  position: number,
): { row: VerifiedRow | null; cellsProposed: number; cellsKept: number } {
  const evidence: { page: number; quote: string }[] = [];
  for (const item of row.evidence) {
    const reason = checkQuote(item, pages);
    if (reason) {
      bump(dropped, reason);
      continue;
    }
    evidence.push(item);
  }
  if (evidence.length === 0) {
    bump(dropped, "row_evidence_rejected");
    return { row: null, cellsProposed: Object.keys(row.cells).length, cellsKept: 0 };
  }
  const cells: Record<string, VerifiedCell> = {};
  let cellsProposed = 0;
  let cellsKept = 0;
  for (const [key, raw] of Object.entries(row.cells)) {
    const column = spec.columns.find((item) => item.key === key);
    if (!column || (column.source !== "read" && column.source !== "classify")) continue;
    cellsProposed += 1;
    const kept = verifyCell(column, raw, evidence, pages, documentDate, pageYears, dropped);
    if (!kept) continue;
    cells[key] = kept;
    cellsKept += 1;
  }
  for (const column of spec.columns) {
    if (!column.required || (column.source !== "read" && column.source !== "classify")) continue;
    if (!cells[column.key]) {
      bump(dropped, `required_missing:${column.key}`);
      return { row: null, cellsProposed, cellsKept: 0 };
    }
  }
  return { row: { cells, evidence, position }, cellsProposed, cellsKept };
}

function verifyCell(
  column: Column,
  raw: AnswerCell,
  evidence: readonly { page: number; quote: string }[],
  pages: ReadonlyMap<number, string>,
  documentDate: string | null,
  pageYears: readonly number[],
  dropped: Record<string, number>,
): VerifiedCell | null {
  if (column.source === "classify") return verifyClassify(column, raw, evidence, pages, dropped);
  const written = normalizeQuoteText(raw.asWritten);
  if (written === "") {
    bump(dropped, "cell_empty");
    return null;
  }
  const located = locateWritten(raw, evidence, pages, dropped);
  if (!located) return null;
  const typed = typedValue(column, raw.asWritten, raw.value, documentDate, pageYears);
  return {
    value: typed.value,
    asWritten: raw.asWritten,
    status: typed.status,
    flags: typed.flags,
    source: located,
  };
}

function verifyClassify(
  column: Column,
  raw: AnswerCell,
  evidence: readonly { page: number; quote: string }[],
  pages: ReadonlyMap<number, string>,
  dropped: Record<string, number>,
): VerifiedCell | null {
  const options = column.type === "yesno" ? ["yes", "no"] : (column.options ?? []);
  const value = typeof raw.value === "string" ? raw.value : "";
  if (!options.includes(value)) {
    bump(dropped, "option_invalid");
    return null;
  }
  let asWritten = raw.asWritten;
  if (normalizeQuoteText(asWritten) !== "") {
    const located = locateWritten(raw, evidence, pages, dropped, true);
    if (!located) {
      asWritten = "";
      bump(dropped, "classify_support_not_found");
    }
  }
  const source = evidence[0]!;
  return { value, asWritten, status: "ok", flags: [], source: { page: source.page, quote: source.quote } };
}

function locateWritten(
  raw: AnswerCell,
  evidence: readonly { page: number; quote: string }[],
  pages: ReadonlyMap<number, string>,
  dropped: Record<string, number>,
  classify = false,
): { page: number; quote: string } | null {
  if (raw.page !== undefined && raw.quote !== undefined) {
    const reason = checkQuote({ page: raw.page, quote: raw.quote }, pages);
    if (reason) {
      if (!classify) bump(dropped, `cell_quote_rejected:${reason}`);
      return null;
    }
    const match = contained(raw.asWritten, raw.quote);
    if (match === "exact") return { page: raw.page, quote: raw.quote };
    if (!classify) bump(dropped, match === "case" ? "cell_case_mismatch" : "cell_not_in_quote");
    return null;
  }
  let caseHit = false;
  for (const item of evidence) {
    const match = contained(raw.asWritten, item.quote);
    if (match === "exact") return item;
    if (match === "case") caseHit = true;
  }
  if (!classify) bump(dropped, caseHit ? "cell_case_mismatch" : "cell_not_in_quote");
  return null;
}

function sameRow(a: VerifiedRow, b: VerifiedRow): boolean {
  const keys = new Set([...Object.keys(a.cells), ...Object.keys(b.cells)]);
  for (const key of keys) {
    if (a.cells[key]?.value !== b.cells[key]?.value) return false;
  }
  const left = a.evidence[0];
  const right = b.evidence[0];
  return left?.page === right?.page && left?.quote === right?.quote;
}

export function verifyTablePart(
  answer: TableAnswer,
  spec: TableSpec,
  pages: readonly VerificationPage[],
  document: { id: string; fileName: string },
  pageRange: string,
  malformed: Record<string, number> = {},
): { part: TablePart; stats: TablePartStats } {
  const normalized = new Map(pages.map((page) => [page.pageNumber, normalizeQuoteText(page.text)]));
  const dropped: Record<string, number> = {};
  const pageYears = yearsOnPages(pages);
  let documentDate: string | null = null;
  if (answer.documentDate) {
    const reason = checkQuote(answer.documentDate, normalized);
    const inside = reason === null && contained(answer.documentDate.asWritten, answer.documentDate.quote) === "exact";
    const parsed = inside ? parseFindingDateTokenToIso(answer.documentDate.asWritten) : null;
    if (parsed) documentDate = parsed;
    else bump(dropped, reason ? `document_date:${reason}` : "document_date_rejected");
  }

  let cellsProposed = 0;
  const rows: VerifiedRow[] = [];
  answer.rows.forEach((row, index) => {
    const verified = verifyRow(row, spec, normalized, documentDate, pageYears, dropped, index);
    cellsProposed += verified.cellsProposed;
    if (verified.row) rows.push(verified.row);
  });

  const unique: VerifiedRow[] = [];
  for (const row of rows) {
    if (unique.some((kept) => sameRow(kept, row))) bump(dropped, "duplicate_in_part");
    else unique.push(row);
  }

  const given = new Set(pages.map((page) => page.pageNumber));
  const instructionsIgnored = answer.instructionsIgnored.flatMap((item) => {
    const reason = checkQuote(item, normalized);
    if (reason) {
      bump(dropped, reason);
      return [];
    }
    return [item];
  });

  const stats: TablePartStats = {
    rowsProposed: answer.rows.length,
    rowsKept: unique.length,
    cellsProposed,
    cellsKept: unique.reduce((sum, row) => sum + Object.keys(row.cells).length, 0),
    droppedByReason: dropped,
    malformed: { ...malformed },
  };
  const part: TablePart = {
    documentId: document.id,
    fileName: document.fileName,
    pageRange,
    pagesGiven: [...given].sort((a, b) => a - b),
    documentDate,
    rows: unique,
    pagesWithNoRows: answer.pagesWithNoRows.filter((page) => given.has(page)),
    instructionsIgnored,
    stats,
  };
  return { part, stats };
}

export function verifyTableAnswer(
  answer: TableAnswer,
  spec: TableSpec,
  pages: readonly VerificationPage[],
  document: { id: string; fileName: string },
  pageRange: string,
  malformed: Record<string, number>,
): { part: TablePart; stats: TablePartStats } {
  const verified = verifyTablePart(answer, spec, pages, document, pageRange);
  verified.part.stats = { ...verified.stats, malformed: { ...malformed } };
  verified.stats = verified.part.stats;
  return verified;
}
