BK-1 FIX 1 — Two catalog-list tests, and the NEXT note

Same branch: bk-1-bankruptcy-pack (now at 44b77e4). Do NOT commit on main. Commit this file as
docs/tickets/BK-1-FIX-1.md (AB already did).

Review result: the pack files match the zip byte for byte, the catalog entry and D-072 are right, and the new
tests are right. Two things to fix. Everything else in your report is accepted as is (see the end).

RULES
- Still no change to any pack file, to Hive Core code, prompts or migrations.
- Test edits only where named below. No domain words in files outside /eval/: in the apps/web test use no
  "iep", no "special education" and no "bankruptcy" string. The filter below is domain-neutral on purpose.

------------------------------------------------------------------------------------------------
1. Catalog-list assertions filter to the pack under test
   Both tests pin the full catalog list and now fail because of the new UNPUBLISHED entry. They are about one
   pack's editions, so they should list only that pack's editions. Filter to the packId of the FIRST edition
   in the catalog (the pack the test is about), then keep the expected lists exactly as they are.

   a. apps/web/src/server/workflow/investigation-window-acceptance.test.ts
      - Add `packId: string` to the catalog type cast (line ~190).
      - Right after the catalog is read, add:
          const packEditions = catalog.editions.filter((edition) => edition.packId === catalog.editions[0]?.packId);
      - Line ~192 and line ~372: use `packEditions` instead of `catalog.editions`. Expected arrays unchanged.
   b. packages/contracts/src/pipeline/eval/domain-pack-iep-profile-v051.test.ts
      - Same change: add `packId: string` to the cast at line ~72, filter the same way, and map `packEditions`
        at line ~73. Expected array unchanged.
   c. Search for any other test that maps or counts `catalog.editions` / `.editions.length` across the whole
      catalog: `grep -rn "editions" --include=*.test.ts apps packages eval`. Apply the same filter to any that
      pins IEP editions. Report each file you changed, or "none other".
   Run these test files and report pass counts.

2. docs/HiveForYou-NEXT.md
   UI-16 is merged on main (in 6f1feb4, with UI-5 to UI-17); it is not parked. Change the heading
   "## Parked — UI-16 chip names" to "## Merged — UI-16 chip names (on main by 6f1feb4)". Leave its text.
   In the BK-1 verification paragraph, add one sentence at the end: "BK-1-FIX-1 filtered the two catalog-list
   tests to the pack under test."

------------------------------------------------------------------------------------------------
ACCEPTED FROM YOUR REPORT (no change)
- domain-word-lint: the two "prior written notice" hits and the 10 "iep" / "special education" hits are
  already on main. A separate ticket will clear them. Not in BK-1.
- check:TR8 has no audiences on purpose: lawsuit and garnishment deadlines are shown to the client.
- 216 definitions with no authority object is expected: only checks carry authority.
- catalog-examples.ts lists every packId but only uses editions with an example; this entry has none.
- The 18 changed PNGs are screens this data-only change cannot reach (front, loader, sign-in, people,
  timeline). Treat them as run-to-run noise. Do not regenerate baselines.

TESTS AND CHECKS
- Run only the two (or more, per 1c) changed test files, then `npm run build`. No ui:shots needed (no UI change).
- Don't run the full suite. Don't check CI. Push.

REPORT BACK
- Commit hash, pushed.
- Pass counts for each changed test file.
- The list from 1c.
