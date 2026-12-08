# UI-6 fix 1 — every "missing" item is a paper; one number style

Branch: `ui-6-parent-overview`. One commit on top of fd5cdcc. Do not merge. Run only touched tests while working; run `npm run build`, `npm test` and `npm run ui:shots` once at the end, then push.

**What this fixes:** Claude reviewed fd5cdcc. The layout is right at 390, 820 and 1440: one head row with "See all n" on every block, the vertical rule, to-do dots, a "Paper" label, numbered questions, the parent question text, and the hive mark on chips. The Timeline chip ends in one "…". One logic gap remains, and your own §1 findings show it.

You found that on a real IEP study **every** open item of kind `missing` is a paper (a canonical gap or a request-list row). Blanks inside a given paper are observations, and partly answered checks are `needs`. But `parentGaps` sends every `missing` item that doesn't match a checklist row into `missingInside`, and the sentence calls those "things **in them** need an answer". On Maya's real hive, the 42 minus whatever matches the 19 (future records, request-list rows that aren't on the checklist, `never` papers, court records, papers waiting on a rebuild) would all show as things inside her papers. That's wrong, and the gallery hides it because its fixture uses a made-up `missing` item, "A score line was left blank".

---

## 1. Classify `missing` items as papers

- An open item of kind `missing` is always a paper. It never goes in `missingInside`.
- Matched to a checklist row → use that row's flag (required → `papersToCome`, ifYouHaveIt → `mightHelp`, never → dropped). Same as now.
- Not matched to a checklist row → decide from what the item itself carries. Use whatever the open item or canonical gap exposes: gap kind, future/not-yet-due, request mode, court record, document type → pack `documentsUsuallyNeeded` mode. Tell me which fields you used.
  - **Future record or not yet due:** not counted, not listed on the Overview.
  - **Court record or `never`:** not counted, not listed.
  - **A request-list row the professional added:** `papersToCome` (the parent was asked for it), deduped against the checklist by id then title.
  - **Can't tell:** `papersToCome`, and log it once per page load at debug level with the item id, so we can find these later.
- `missingInside` is fed only by real "inside the papers" items. If the overview has no such source today, leave it empty and **drop that clause from the sentence**. Don't build it from observations in this fix. That's a separate decision.

## 2. Gallery fixture matches real data

- Remove the fake `missing` item "A score line was left blank".
- Make the fixture look like Maya's hive:
  - several `missing` gaps that match checklist rows;
  - one request-list row not on the checklist;
  - one future record;
  - one `never` paper;
  - one `ifYouHaveIt` paper.
- Expected Overview for that fixture: papers to come = matched required + the request-list row; might help = 1; the future record and the `never` paper appear nowhere.

## 3. Report the real numbers

Add a test fixture built from a real IEP canonical study (the one the other pack tests use is fine). Assert, and put in the report: total `missing` open items, how many matched the checklist, how many fell in each unmatched bucket, and the final sentence. I want to see roughly what Maya's "42 / 19" turns into before merging.

## 4. One number style in the sentence

The sentence mixes styles: "1 thing in them needs an answer. One thing needs your eye. 2 papers…". Use digits everywhere: "1 thing needs your eye." Update the review clause and its tests to match.

## 5. "might help" is a link

"1 more paper might help" is plain text. Per UI-6 §4, it links to the Documents page checklist (normal link style, blue, underline on hover). Keep it on its own line under the list.

---

## Report back

- Commit hash, pushed.
- The fields used to classify unmatched items.
- The §3 numbers, one line per bucket, plus the final sentence.
- ui:shots result, the full test count, and any failure outside the known five.
