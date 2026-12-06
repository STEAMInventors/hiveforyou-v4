/**
 * `hive.table-extract-answer/1`. Lenient like validateDocExtraction: unknown keys are ignored,
 * a malformed item is dropped and counted, and only a non-object root is fatal.
 */

import type { TableSpec } from "./table-spec";

export const TABLE_ANSWER_SCHEMA = "hive.table-extract-answer/1" as const;

export type AnswerEvidence = { page: number; quote: string };

export type AnswerCell = {
  asWritten: string;
  value: string | number | null;
  page?: number;
  quote?: string;
};

export type AnswerRow = {
  evidence: AnswerEvidence[];
  cells: Record<string, AnswerCell>;
};

export type TableAnswer = {
  schema: typeof TABLE_ANSWER_SCHEMA;
  documentDate: { asWritten: string; value: string | null; page: number; quote: string } | null;
  rows: AnswerRow[];
  pagesWithNoRows: number[];
  instructionsIgnored: AnswerEvidence[];
};

export type TableAnswerValidation =
  | { ok: true; value: TableAnswer; malformed: Record<string, number> }
  | { ok: false; reason: "answer_root_invalid" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function bump(counts: Record<string, number>, reason: string): void {
  counts[reason] = (counts[reason] ?? 0) + 1;
}

function evidenceItem(raw: unknown): AnswerEvidence | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.page !== "number" || !Number.isInteger(raw.page) || raw.page < 1) return null;
  if (typeof raw.quote !== "string") return null;
  return { page: raw.page, quote: raw.quote };
}

export function validateTableAnswer(raw: unknown, spec: TableSpec, pageNumbers: readonly number[]): TableAnswerValidation {
  if (!isRecord(raw)) return { ok: false, reason: "answer_root_invalid" };
  const malformed: Record<string, number> = {};
  const readable = new Set(
    spec.columns.filter((column) => column.source === "read" || column.source === "classify").map((column) => column.key),
  );
  const given = new Set(pageNumbers);

  const rows: AnswerRow[] = [];
  const rawRows = Array.isArray(raw.rows) ? raw.rows : [];
  for (const item of rawRows) {
    if (!isRecord(item)) {
      bump(malformed, "row_not_object");
      continue;
    }
    const evidence: AnswerEvidence[] = [];
    if (Array.isArray(item.evidence)) {
      for (const entry of item.evidence) {
        const parsed = evidenceItem(entry);
        if (parsed) evidence.push(parsed);
      }
    }
    if (evidence.length === 0) {
      bump(malformed, "row_evidence_missing");
      continue;
    }
    const cells: Record<string, AnswerCell> = {};
    if (isRecord(item.cells)) {
      for (const [key, cell] of Object.entries(item.cells)) {
        if (!readable.has(key)) {
          bump(malformed, "cell_unknown_column");
          continue;
        }
        if (!isRecord(cell) || typeof cell.asWritten !== "string") {
          bump(malformed, "cell_not_object");
          continue;
        }
        const page = typeof cell.page === "number" && Number.isInteger(cell.page) ? cell.page : undefined;
        const quote = typeof cell.quote === "string" ? cell.quote : undefined;
        if (page !== undefined && quote === undefined) {
          bump(malformed, "cell_page_without_quote");
          continue;
        }
        const value = typeof cell.value === "string" || typeof cell.value === "number" || cell.value === null ? cell.value : null;
        const parsed: AnswerCell = { asWritten: cell.asWritten, value };
        if (page !== undefined && quote !== undefined) {
          parsed.page = page;
          parsed.quote = quote;
        }
        cells[key] = parsed;
      }
    }
    rows.push({ evidence: evidence.slice(0, 3), cells });
  }

  let documentDate: TableAnswer["documentDate"] = null;
  if (isRecord(raw.documentDate)) {
    const parsed = evidenceItem(raw.documentDate);
    const asWritten = typeof raw.documentDate.asWritten === "string" ? raw.documentDate.asWritten : "";
    const value = typeof raw.documentDate.value === "string" || raw.documentDate.value === null ? raw.documentDate.value : null;
    if (parsed) documentDate = { asWritten, value, page: parsed.page, quote: parsed.quote };
  }

  const pagesWithNoRows = Array.isArray(raw.pagesWithNoRows)
    ? raw.pagesWithNoRows.filter((page): page is number => typeof page === "number" && Number.isInteger(page) && given.has(page))
    : [];

  const instructionsIgnored: AnswerEvidence[] = [];
  if (Array.isArray(raw.instructionsIgnored)) {
    for (const item of raw.instructionsIgnored) {
      const parsed = evidenceItem(item);
      if (parsed) instructionsIgnored.push(parsed);
    }
  }

  return {
    ok: true,
    malformed,
    value: { schema: TABLE_ANSWER_SCHEMA, documentDate, rows, pagesWithNoRows, instructionsIgnored },
  };
}
