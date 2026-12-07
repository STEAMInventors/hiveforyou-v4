EX-3 follow-up 1 — on branch ex-3-table-export (do not merge)

WHAT THIS FIXES
Two things. (1) The Excel "Sources" sheet is built by writing the sources CSV and splitting it back on line breaks.
A quote with a line break inside it splits into broken rows, and the CSV formula-guard apostrophe ends up inside
Excel cells as a visible "'". (2) Merged rows show a disagreement on Document and Pages. Those columns only say
where a row came from, so they should list every document, not ask the professional to pick one. Keep your
adjustment (a document-column disagreement never keeps a row out of the export) as a safety net.

Branch ex-3-table-export. Do NOT commit on main. Do NOT merge. No SQL change. No prompt change.

1. Sources built once, as data (apps/web/src/server/tables/table-export-build.ts)
   - Add `buildSourceRows(spec, applied, dateFormat, blankConflict): SourceRow[]`, where
     SourceRow = { row: number; column: string; value: string; document: string; page: number | null;
     quote: string }, in exactly the order and with exactly the content the sources CSV has today (computed cells:
     document "Worked out by Hive", page null, quote = the rule sentence).
   - The sources CSV = the header line + one csvLine per SourceRow (the formula guard on Value and Quote stays,
     CSV only).
   - The Excel "Sources" sheet = a header row (bold, frozen, auto filter) + one sheet row per SourceRow, written
     from the data: Row and Page as numbers (Page empty when null), the other cells as plain strings with NO
     guard apostrophe (exceljs writes them as values, not formulas). Remove parseCsvLine and numberOrText.
   - Tests: a quote with a line break inside gives one Sources sheet row (and one correctly quoted CSV record);
     a quote starting with "=" appears in the sheet without an apostrophe and in the CSV with one.

2. Document columns join on merge (packages/contracts/src/tables/table-assemble.ts)
   - In the merge step, a column with source "document" whose document is "fileName" or "pages" and that has no
     explicit policy in spec.merge.policies uses the "join" policy (distinct values in order of first
     appearance, joined with " / "). For "pages", join the page lists by document order, without duplicates.
     "documentDate" keeps the default (conflict) unless a policy is given.
   - Validation does not change: a spec may still set any allowed policy on these columns.
   - Add a contracts test: two merged rows from two documents give Document "a.pdf / b.pdf" and no conflict.
     Re-run the five recorded-answer eval tests. Update a golden file only where it asserts a Document or Pages
     cell, and only to the joined value; every other figure must stay exactly as it is (lookback 10 rows,
     30990.18; creditors 6 rows, 8752.57; income 19 rows, 23858.25 / 3976.38 / 21758.25; scores 13 with the
     84/87 conflict; services 10 with both change strings). Re-run lookback-ledger.export.test.ts: 9 data lines,
     33490.18.
   - Tables already built keep their stored result. Only a rebuild uses the new merge.

Run npm run typecheck, npm run lint, npm test (state the counts; the known
domain-mapping-investigation-schedule.test.ts failure and full-suite timeouts may remain), npm run build.
Confirm `git branch --show-current` is ex-3-table-export. Commit
"EX-3 fix 1: sources sheet from data, document columns join on merge" and push. Do not merge. Report files
changed and test counts.
