import type { ExtractedTable } from "@hiveforyou/contracts";

import { projectTable, type ProjectedCell, type ProjectedTable } from "./project-table";

export type TableScore = {
  rowsExpected: number;
  rowsFound: number;
  rowsExtra: number;
  cellsAsserted: number;
  cellsCorrect: number;
  conflictsExpected: number;
  conflictsFound: number;
  totalsEqual: boolean;
  quoteKeepRate: number | null;
};

function same(left: ProjectedCell, right: ProjectedCell): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function cents(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  return Math.round(value * 100);
}

/** Scores an assembled table against a recorded golden. Totals match to the cent. */
export function scoreTable(
  table: ExtractedTable,
  golden: ProjectedTable,
  stats: { cellsProposed: number; cellsKept: number },
): TableScore {
  const projected = projectTable(golden.template, golden.caseDate, table);
  const expectedKeys = new Set(golden.rows.map((row) => JSON.stringify(row.match)));
  const foundKeys = new Set<string>();
  let cellsAsserted = 0;
  let cellsCorrect = 0;
  for (const expected of golden.rows) {
    const key = JSON.stringify(expected.match);
    const actual = projected.rows.find((row) => JSON.stringify(row.match) === key);
    if (!actual) continue;
    foundKeys.add(key);
    for (const [column, value] of Object.entries(expected.cells)) {
      cellsAsserted += 1;
      if (same(actual.cells[column] ?? "", value)) cellsCorrect += 1;
    }
  }
  const actualConflicts = new Set(projected.conflicts.map((item) => `${item.rowId}:${item.column}`));
  const conflictsFound = golden.conflicts.filter((item) => actualConflicts.has(`${item.rowId}:${item.column}`)).length;
  const totalsEqual = Object.entries(golden.totals).every(([label, value]) => cents(projected.totals[label]) === cents(value));
  return {
    rowsExpected: golden.rowCount,
    rowsFound: foundKeys.size,
    rowsExtra: projected.rows.filter((row) => !expectedKeys.has(JSON.stringify(row.match))).length,
    cellsAsserted,
    cellsCorrect,
    conflictsExpected: golden.conflicts.length,
    conflictsFound,
    totalsEqual,
    quoteKeepRate: stats.cellsProposed === 0 ? null : stats.cellsKept / stats.cellsProposed,
  };
}
