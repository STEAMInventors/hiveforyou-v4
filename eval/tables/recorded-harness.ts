import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { expect } from "vitest";

import {
  assembleTable,
  planTableParts,
  validateTableAnswer,
  validateTableSpec,
  verifyTableAnswer,
  type ExtractedTable,
  type TablePart,
  type TableSpec,
} from "../../packages/contracts/src/index";

import { projectTable, type ProjectedTable } from "./project-table";
import { scoreTable } from "./score-table";

const ROOT = resolve(import.meta.dirname, "..");

type Page = { pageNumber: number; text: string };

function loadDocs(corpusId: string): { id: string; fileName: string; pages: Page[] }[] {
  const dir = join(ROOT, "corpora", corpusId, "pages");
  const names = readdirSync(dir).filter((name) => name.endsWith(".txt"));
  const stems = [...new Set(names.map((name) => name.replace(/\.p\d+\.txt$/, "")))].sort();
  return stems.map((stem) => ({
    id: stem,
    fileName: `${stem}.pdf`,
    pages: names
      .filter((name) => name.startsWith(`${stem}.p`))
      .map((name) => ({ pageNumber: Number(/\.p(\d+)\.txt$/.exec(name)![1]), text: readFileSync(join(dir, name), "utf8") }))
      .sort((a, b) => a.pageNumber - b.pageNumber),
  }));
}

function specOf(templateId: string): TableSpec {
  const validated = validateTableSpec(JSON.parse(readFileSync(join(ROOT, "tables", "templates", `${templateId}.json`), "utf8")));
  if (!validated.ok) throw new Error(validated.errors.join("\n"));
  return validated.value;
}

export function runRecorded(templateId: string, corpusId: string, caseDate: string | null): {
  table: ExtractedTable;
  reasons: Record<string, number>;
  parts: TablePart[];
  golden: ProjectedTable;
} {
  const spec = specOf(templateId);
  const docs = loadDocs(corpusId);
  const golden = JSON.parse(readFileSync(join(ROOT, "corpora", corpusId, "tables", `${templateId}.golden.json`), "utf8")) as ProjectedTable;
  const parts: TablePart[] = [];
  const reasons: Record<string, number> = {};
  for (const doc of docs) {
    for (const planned of planTableParts(doc.pages, spec.pageBatch)) {
      const key = `${doc.id}.${planned.pageRange}`;
      const raw = JSON.parse(readFileSync(join(ROOT, "tables", "recorded", templateId, `${key}.json`), "utf8")) as unknown;
      const validated = validateTableAnswer(raw, spec, planned.pages.map((page) => page.pageNumber));
      expect(validated.ok, key).toBe(true);
      if (!validated.ok) continue;
      const verified = verifyTableAnswer(validated.value, spec, planned.pages, { id: doc.id, fileName: doc.fileName }, planned.pageRange, validated.malformed);
      parts.push(verified.part);
      for (const [reason, count] of Object.entries(verified.stats.droppedByReason)) reasons[reason] = (reasons[reason] ?? 0) + count;
    }
  }
  const table = assembleTable(spec, caseDate, docs.map((doc) => ({ documentId: doc.id, fileName: doc.fileName, totalPages: doc.pages.length })), parts);
  expect(projectTable(templateId, caseDate, table)).toEqual(golden);
  const cellsProposed = parts.reduce((sum, part) => sum + part.stats.cellsProposed, 0);
  const cellsKept = parts.reduce((sum, part) => sum + part.stats.cellsKept, 0);
  const score = scoreTable(table, golden, { cellsProposed, cellsKept });
  expect(score.rowsFound).toBe(golden.rowCount);
  expect(score.rowsExtra).toBe(0);
  expect(score.cellsCorrect).toBe(score.cellsAsserted);
  expect(score.conflictsFound).toBe(score.conflictsExpected);
  expect(score.totalsEqual).toBe(true);
  return { table, reasons, parts, golden };
}
