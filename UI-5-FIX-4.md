# UI-5 fix 4 — reading progress and duplicate Ask buttons

Branch: `ui-5-polish`. One commit on top of 9a0dc6a, then carry on with §6. Do not merge. Run `npm run build`, `npm test` and `npm run ui:shots` before you push.

**What this fixes:** Claude reviewed fix 3 and §5 (1ffdfc2). Fix 3 is right: both phone bars stay on screen, "See what needs your eye" is in the action bar, the rail reads Docs / Audit / Notes, pro Next steps stack on a phone, and the iPad gap is gone. §5 has one real bug. A document that failed to read shows as "Reading…" forever, and the pro Overview reloads itself every few seconds with no end. There's also a small duplicate-button cleanup.

---

## 1. Failed reads must not count as "Reading…" (real bug)

`readingProgressFromEligibility` in `reading-progress-model.ts` treats `READ_FAILED` and `NOT_READ` the same as `READ_ACTIVE`. The results:

- A document whose read failed is listed as "Reading…" and never changes.
- `HiveHome.tsx` line 255 calls `useRefreshWhileReading(reading != null)`. With one failed read and nothing active, `reading` is never null, so the pro Overview runs `router.refresh()` every poll interval forever.
- `total` adds every excluded item, including `UNREADABLE`, but the list only shows NOT_READ, READ_FAILED and READ_ACTIVE items. So "7 of 9" can sit above 8 rows.

Change it to:

- **Only `READ_ACTIVE` is "Reading…".** Return null (no progress block, no polling) when `activeReadCount <= 0` and no item is `READ_ACTIVE`.
- Row states become `read | reading | failed | waiting`:
  - `READ_FAILED` → "Could not read"
  - `UNREADABLE` → "Pages unreadable"
  - `NOT_READ` → "Waiting"
- Every item counted in `total` appears in the list, so the row count always equals `total`.
- Poll only while something is `READ_ACTIVE`. `HiveHome` must use the same rule as `PersonalHiveBoard`: poll while reading is active, not while the model is non-null.
- The parent board uses `summary.reading`. Check it uses the same definition, active reads only, so a failed read doesn't hold the parent lead on the reading sentence either.
- Failed and unreadable rows don't get actions here. Those go in §6c on the Documents page. Just show the status, in `--error` colour for "Could not read".

Tests (model level, no page needed):

- One failed read with no active reads → null, no polling.
- One active plus one failed → progress shown. The failed row reads "Could not read". Polling is on.
- Rows always equal total, including when there are unreadable items.

## 2. One Ask per screen

- **Under 760px:** the head row still shows an "Ask" button, and the action bar shows Ask too. Hide the head Ask under 760px. The action bar's Ask is the phone one.
- **At 760–1099px on pro pages:** the round blue "Ask" button floats at the bottom right while the head row also has Ask. Remove the floating button when the head Ask is on screen (it always is on hive pages). If the floating button is meant for non-hive pages, keep it only there.

## 3. Pro Documents empty-state title

The pro title "Add documents" sits right above an "Add documents" button. Change the pro title to **"No documents yet"**. Keep the body and button as they are. Parent stays "Add your first paper".

---

## Report back

- Commit hash, pushed.
- The three model tests by name.
- ui:shots result, plus the full test count and any failures left (the five known ones are fine to list again).
- Then go on with §6.
