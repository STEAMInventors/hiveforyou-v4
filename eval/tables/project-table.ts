import type { ExtractedTable } from "@hiveforyou/contracts";

const CELLS: Record<string, string[]> = {
  "lookback-ledger": ["date", "amount", "description", "payee", "checkNumber"],
  "creditors-from-papers": ["name", "address1", "address2", "amount", "statementDate", "debtType", "originalCreditor"],
  "six-month-income": ["payer", "payDate", "gross", "sourceType"],
  "score-history": ["test", "subtest", "dateGiven", "scoreType", "score"],
  "services-across-plans": ["service", "minutes", "frequency", "minutesPerWeek", "change"],
};

const MATCH: Record<string, string[]> = {
  "lookback-ledger": ["date", "amount", "description"],
  "creditors-from-papers": ["name", "accountLast4"],
  "six-month-income": ["payer", "payDate"],
  "score-history": ["test", "subtest", "dateGiven", "scoreType"],
  "services-across-plans": ["planDate", "service"],
};

export type ProjectedCell = string | { conflict: string[] };

export type ProjectedRow = {
  match: Record<string, ProjectedCell>;
  cells: Record<string, ProjectedCell>;
  change?: string;
};

export type ProjectedTable = {
  template: string;
  caseDate: string | null;
  rows: ProjectedRow[];
  totals: Record<string, number | null>;
  conflicts: { rowId: string; column: string }[];
  rowCount: number;
};

function show(row: ExtractedTable["rows"][number], key: string): ProjectedCell {
  const cell = row.cells[key];
  if (!cell) return "";
  if (cell.status === "conflict") return { conflict: (cell.candidates ?? []).map((item) => item.display) };
  return cell.display;
}

/** The cells a recorded-answer golden asserts, in spec order of the listed keys. */
export function projectTable(templateId: string, caseDate: string | null, table: ExtractedTable): ProjectedTable {
  const cellsFor = CELLS[templateId];
  const matchFor = MATCH[templateId];
  if (!cellsFor || !matchFor) throw new Error(`unknown template ${templateId}`);
  return {
    template: templateId,
    caseDate,
    rows: table.rows.map((row) => {
      const match: Record<string, ProjectedCell> = {};
      for (const key of matchFor) match[key] = show(row, key);
      const cells: Record<string, ProjectedCell> = {};
      for (const key of cellsFor) if (row.cells[key]) cells[key] = show(row, key);
      return { match, cells, ...(row.change ? { change: row.change } : {}) };
    }),
    totals: Object.fromEntries(table.totals.map((total) => [total.label, total.value])),
    conflicts: table.conflicts.map((item) => ({ rowId: item.rowId, column: item.column })),
    rowCount: table.rows.length,
  };
}

export function matchKeys(templateId: string): readonly string[] {
  const keys = MATCH[templateId];
  if (!keys) throw new Error(`unknown template ${templateId}`);
  return keys;
}
