TICKET BK-2 — Publish the bankruptcy pack, add six test cases and a case scorer

Depends on main c6a1529 (BK-1 merged).

WHAT THIS TICKET ACCOMPLISHES
After BK-1, the bankruptcy JSON pack (`bankruptcy-us-federal` 0.1.0) is catalogued but unpublished, so no
study uses it. This ticket:
1. publishes it, so a bankruptcy hive in production is studied with it;
2. adds six synthetic bankruptcy cases, each with an answer key (`case.json`);
3. adds a scorer that reads a hive's newest study from production and scores it against a case's key.
AB will create one hive per case in production, upload the PDFs, and run the scorer. Claude reads the scores
and writes the fix ticket. The other 14 cases of the 20-case plan come in BK-3.

The six cases (all names and numbers invented; bk-01 follows the shape of AB's own case with nothing from it):
| Case | Stage | What it tests |
|---|---|---|
| bk-01-okafor | before filing | a person and his LLC, guaranteed loan, lawsuit, garnishment, joint home, balance conflict |
| bk-02-linwood | before filing | everything is in: no false "missing" |
| bk-03-pruitt | before filing | five things missing or out of date (old stubs, old certificate, old lease) |
| bk-04-delgado | filed, Chapter 13 plan | two conflicts, trustee objection, late first payment, date calculations |
| bk-05-harrow | filed, Subchapter V first 30 days | DIP accounts, insurance, U.S. Trustee interview papers, date calculations |
| bk-06-moreau | before filing | spouse's pay stubs, a duplicate statement, an extra paper, an earlier case |

FILES ALREADY ON THE BRANCH (AB unzipped BK-2-files.zip at the repo root and committed it with this ticket)
  packs/drafts/bankruptcy-us-federal/v0.1.0/bankruptcy-domain-pack-source.v0.1.0.json   (changed: hints only)
  packs/drafts/bankruptcy-us-federal/v0.1.0/PACK-0.1.0-CHANGES.md                       (changed)
  docs/packs/bankruptcy-us-federal-gen.py                                              (changed: hints only)
  eval/tools/build-corpora.mts       (changed: checks case.json evidence when a corpus has no golden.json)
  eval/tools/bk-cases.py             (new: writes the six cases' source, README and case.json)
  eval/corpora/bk-01-okafor/ ... eval/corpora/bk-06-moreau/
      README.md, case.json, source/*.md, docs/*.pdf, pages/*.txt
The pack edit: `applicability.documentHints` gained eight words so a hive's own papers reach the selection
threshold of 2 (before, several cases scored 1). The edition was never published, so it stays 0.1.0.
Claude re-checked it on main c6a1529: compileDomainPack 0 issues, prepareInvestigationStudy ok. The markdown
pack is unchanged.

RULES
- Branch bk-2-bankruptcy-cases (already created and pushed). Do NOT commit on main. Never push to main.
- Do not edit the pack files, the case files, bk-cases.py or build-corpora.mts. If one looks wrong, stop and
  report; Claude fixes the generator and sends new files.
- No Hive Core change: nothing under apps/web/src or packages/contracts/src except the test edits in §1.
- No migrations, no new environment variables, no prompt changes.
- New tests go under eval/ (the domain-word lint skips /eval/). scripts/ is not linted, but keep domain words
  out of code: the scorer reads every domain term from the pack and the case key.
- Commit this ticket as docs/tickets/BK-2-PROMPT.md (AB already did).

------------------------------------------------------------------------------------------------
1. Publish (packs/published/domain-pack-catalog.json and tests)
   a. In the bankruptcy-us-federal 0.1.0 entry set "publication": "PUBLISHED" and "approval": "APPROVED".
      Change nothing else in the catalog.
   b. packages/contracts/src/pipeline/eval/pack-bk-010.test.ts: find the bankruptcy edition by packId instead
      of by position (it must not break when the next IEP edition is appended), and expect PUBLISHED /
      APPROVED. Drop the assertion that IEP 0.6.3 is second to last.
   c. New eval/pack-selection-bankruptcy.test.ts. Build the published candidates the way
      domain-pack-selection.ts does (catalog entries that are PUBLISHED and APPROVED, with intentHints and
      documentHints from each source's `applicability`), then call selectPublishedDomainPack:
      - For each bk-0N case: intentText = case.json `intent`; documents = the case's file names plus the first
        line of each source/*.md (the document title). Expect packId "bankruptcy-us-federal".
      - For eval/corpora/special-ed-l001 (its reader-pages text, or whatever text that corpus has): expect the
        IEP pack, never the bankruptcy pack.
      - An empty hive text selects none.

2. Corpora check (no file edits)
   Run `node eval/tools/build-corpora.mts bk-01-okafor bk-02-linwood bk-03-pruitt bk-04-delgado bk-05-harrow bk-06-moreau`.
   Expect six lines "answer-key evidence found on the stated pages". The builder rewrites docs/ and pages/;
   if git shows a change in a pages/*.txt file, stop and report. A PDF that differs only in its embedded
   creation date may be committed as rebuilt.
   Then run the builder with no arguments and confirm every older corpus still builds as before.

3. The case key (document it; do not change it)
   Add a section "Case answer keys (hive.eval-case/1)" to eval/README.md describing case.json:
   - caseId, packId, packVersion, intent (what to type when creating the hive), files, stage, chapterRecorded.
   - checks: { "<check id without check:>": [accepted verdicts] }.
   - missingDocuments: pack document ids (without "document:") that must be asked for. An entry that is an
     array means any one of them counts.
   - allowedExtraMissing: ids that may be asked for without counting against the run.
   - mustNotBeMissing: ids that are in the file and must not be asked for.
   - timeline: [{ date, file, page, quoteFragment }].
   - calculations: { "calculation:<id>": expected value } (number without $ or commas, or an ISO date).
   - conflicts: [{ about, files, evidence }]; duplicates (optional): pairs of file names.
   - customerReportMustNot: phrases the customer report must not contain.

4. The scorer
   a. Pure function `scoreCase(input)` in eval/tools/score-case.mts (no I/O), with tests in
      eval/score-case.test.ts. Input: the case key, the compiled pack source (for document labels, aliases,
      settlesCheckIds), the newest CanonicalStudy, a map of sourceDocumentId → file name, a map of fact id →
      sourceDocumentId (from the extractions), and the customer report text or null.
      Normalize check ids by removing a leading "check:" on both sides. Output:
      - checks: per keyed check { expected, actual (or "ABSENT"), ok }; accuracy = ok / keyed.
      - missing: take study gaps with kind REQUESTABLE_DOCUMENT. Map each gap to a pack document: first by
        settlesCheckIds overlap with the document's settlesCheckIds (normalized), then by the gap title
        equal to or containing the document's label, plainLabel or an alias (case and spacing ignored).
        If document-gap-reconcile.ts already has a matcher that does this, reuse it and say so.
        found = expected entries with a mapped gap; recall = found / expected (1 when none expected).
        falseMissing = mapped gaps whose document is in mustNotBeMissing, or is in neither missingDocuments
        nor allowedExtraMissing. unmapped = gaps that map to no document (listed for review, not counted).
      - timeline: per expected entry { date, dateFound, sourceFound }. dateFound when a study timeline entry
        has that ISO date. sourceFound when one of that entry's factIds belongs to the expected file.
      - calculations: per expected id { expected, actual, ok } using storedCalculationValue; compare numbers
        after removing $ , and spaces, and dates as ISO strings.
      - conflicts: per expected item ok when a study conflict, or a checklist item with verdict CONFLICT, has
        factIds from at least two of the expected files.
      - duplicates: listed only, for manual review.
      - report: null when no text; otherwise each customerReportMustNot phrase found (case-insensitive,
        whole words) is a violation.
      - errors: "no study" when the study is null.
      Tests: one small hand-made study per rule (hit and miss for each), including the any-of entry in
      missingDocuments, the check: prefix, a $ value, an ISO date value, and a phrase that is only a
      substring of a longer word (not a violation).
   b. scripts/score-case.ts, run as `npm run score-case -- <hiveId> <caseId>` (add the npm script like
      export-run). It loads SUPABASE_URL and SUPABASE_SECRET_KEY from apps/web/.env.local the same way
      scripts/export-run.ts does, reads the hive's newest study revision, the extraction file names and fact
      ids, and the newest stored customer report text if there is one (find where the report or its voice
      record is stored; say which table you read). Reuse export-run's RPC if it gives all of that; otherwise
      read the tables with the service client. Read only; write nothing to the database.
      It writes eval/runs/cases/<caseId>/<YYYY-MM-DDTHHmm>/ with study.json, score.json and SCORE.md.
      SCORE.md: one table per section with every miss listed, then a one-line summary.
   c. `npm run score-case -- --summary` reads the newest score.json for each case under eval/runs/cases/ and
      writes eval/runs/cases/SUMMARY.md: one row per case and a totals row, next to these targets
      (information only in BK-2, nothing fails on them):
        check verdicts 95% · missing recall 90% · false missing at most 1 per case on average ·
        conflicts found 80% · timeline dates 95% · calculations 100% · report violations 0.

5. Docs
   a. docs/HiveForYou-DECISIONS.md, row after D-072:
      | D-073 | DECIDED | `bankruptcy-us-federal` 0.1.0 is PUBLISHED and APPROVED for testing in production, which is the test environment. Its citations stay REFERENCE and NOT_REVIEWED; no row can block a professional addendum until a named reviewer signs it. Bankruptcy hives are studied with it from the next rebuild. The six cases in `eval/corpora/bk-*` are synthetic, and their answer keys are `hive.eval-case/1`. | Founder, 2026-12-10. BK-2. |
   b. docs/HiveForYou-NEXT.md: BK-2 active; BK-1 merged (c6a1529).

------------------------------------------------------------------------------------------------
TESTS AND CHECKS
- Run only: pack-bk-010.test.ts, the new pack-selection-bankruptcy.test.ts and score-case.test.ts,
  pack-version-loading-bankruptcy.test.ts, and the two catalog-list tests from BK-1-FIX-1
  (domain-pack-iep-profile-v051.test.ts, investigation-window-acceptance.test.ts).
- `node --test scripts/assert-packs-traced.test.mjs`, then `npm run build` (and assert-packs-traced after it).
- No ui:shots (no UI change). Don't run the full suite. Don't check CI. Push.

REPORT BACK
- Branch, commit hash, pushed.
- Pass counts per test file; the §2 builder output.
- For §4b: which RPC or tables the scorer reads, and where the customer report text comes from.
- `npm run score-case -- --summary` output with no runs yet (it should say there are no scored cases).
- Anything in the case files that looked wrong to you (do not fix it).

AFTER MERGE (AB, in production; listed here so the steps live with the ticket)
For each case bk-01 … bk-06:
1. Create a hive (New client in the bankruptcy practice area). Type the case's `intent` from case.json.
2. Upload every PDF in eval/corpora/<case>/docs.
3. Wait for the study. Open the client's report once so it is generated.
4. Run `npm run score-case -- <hiveId> <case>`.
Then run `npm run score-case -- --summary` and send Claude SUMMARY.md and the six SCORE.md files.
