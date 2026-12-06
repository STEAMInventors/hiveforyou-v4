EX-1 follow-up 1 — fixes on branch ex-1-table-engine (do not merge)

WHAT THIS FIXES
The engine, prompt, SQL and templates match the ticket. The fixes are in how the runner picks its parts.
(1) The final table can pick up stale rows from an older read of a document. (2) After a split and a hand-off,
the runner calls the model again for pages it already has. (3) Pages already recorded as unread get retried in
every later invocation. Two smaller fixes: the swallowed error gets a log line, and the synthetic bank
statements get realistic order and balances before the first live eval.

Branch ex-1-table-engine. Do NOT commit on main. Do NOT merge. No SQL change. No prompt or template change.

1. Stale page sets in the final table (apps/web/src/server/tables/table-runner.ts)
   `loadParts(hiveId, extractionDigest, documentIds)` filters by document id only. A document that was read
   again has a new page_set_digest, and the parts cached under its old digest still match, so the table gets
   the old rows as well as the new ones.
   Fix: final assembly loads parts per snapshot document with
   `eq("source_document_id", doc.sourceDocumentId).eq("page_set_digest", doc.pageSetDigest)`. Reuse
   `cachedParts`, or change `loadParts` to take `{ documentId, pageSetDigest }[]` and query each pair. Remove
   the documentId-only form.
   Test: a cached part for the same document under another page_set_digest is not in the result.

2. Plan by page coverage, not by range name
   Today a range is skipped only when a cached part has exactly the same page_range. After "1-3" is split into
   "1-2" and "3", any later invocation plans "1-3" again, finds no "1-3" in the cache, and calls the model
   again.
   Fix, per snapshot document:
   a. covered = the union of `pagesGiven` of every cached part for (hive, extraction_digest, document,
      page_set_digest).
   b. alreadyUnread = this run's earlier unread pages for the document, from claimed.stats.pagesUnread (see 3).
   c. Plan parts only over the present pages that are in neither set: `planTableParts(remaining,
      spec.pageBatch)`. It already breaks at gaps, so the remaining pages stay contiguous within each part.
   d. partsTotal / partsDone and documentDone() count the covered pages as done.
   Tests: (i) an invocation splits 1-3 into 1-2 and 3, caches both, then hands off; the next invocation makes
   ZERO planner calls for that document. (ii) cached parts 1-3 and 5, document of 6 pages → only "4" and "6"
   are planned, as two parts.

3. Keep unread pages for the rest of the run
   At claim, seed the `unread` map from claimed.stats.pagesUnread (validate the shape: page is an integer,
   reason a string, and only for snapshot documents). Those pages are not planned again in this run (2b), and
   they stay in the final pagesUnread / failedPages and in the more-than-half check. A new run (a new
   table_runs row) starts with empty stats, so "run again" still retries them.
   Test: a page recorded too_dense in invocation 1 is not sent in invocation 2 and appears in the result's
   documents[].pagesUnread with reason too_dense.

4. Overlapping cached parts at assembly
   Two runs over the same digest and document can cache overlapping ranges (one run caches "1-3", another
   splits into "1-2" and "3"). Before assembleTable, pick a non-overlapping set per document: sort parts by
   first page, then by more pages first; take a part only when none of its pages is already taken. Put this
   in packages/contracts (pure, e.g. `selectNonOverlappingParts`) with a unit test, and call it from the runner.

5. Log the swallowed error
   The final `catch {}` in processTableRun hides every failure. Emit one structured event
   ("table.run_error", severity ERROR, component "tables") with tableRunId, correlationId and the error code or
   error name only. No message text, no page text, no spec text. The behaviour stays the same: return, and let
   the lease expire.

6. Synthetic statements (eval only)
   In medicaid-lookback, the statement lines are not in date order (02/12 sits before 02/04), and every
   balance is "$1.00". A live model reads that as noise.
   Fix eval/tools/write-ex1-sources.mts (and the filler if needed): within each statement, sort lines by date,
   planted lines included; start from an opening balance (checking: $24,812.55 on January 1, 2024, then carry
   it forward); write the true running balance on every line. Make sure no balance ever goes below zero: if one
   would, raise the opening balance, never the planted amounts. Do the same for the savings statements
   (opening $41,250.00). Rebuild the corpus (PDFs and pages/), regenerate the recorded answers with
   write-table-recorded.mts, and keep every golden figure unchanged (10 rows, 30990.18, P1 conflict). Keep the
   "automated readers" line and the 499.99 trap.

Run npm run typecheck, npm run lint, npm test (state the counts; the known
domain-mapping-investigation-schedule.test.ts failure may remain), and
`node eval/tools/build-corpora.mts medicaid-lookback`. Confirm `git branch --show-current` is
ex-1-table-engine. Commit "EX-1 fix 1: coverage-based parts, page-set-safe assembly, sticky unread pages,
error log, realistic statements" and push. Do not merge. Report the files changed and the test counts.
