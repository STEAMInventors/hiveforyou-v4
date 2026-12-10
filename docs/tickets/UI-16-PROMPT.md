# UI-16 — Chips never lose their name; tidy "What each reader needs"; two UI-15 leftovers

Branch: create `ui-16-chip-names` from main (902bb91 or later). Never work on main, never merge. No migration, no prompt change, no Oracle change. Don't invent UI: use the existing components and the UI-15 frame.

**What this fixes:**

- On the "What we found" page, the **"What each reader needs"** block shows chips that read just "· p.1" with no paper name.
- The same block shows raw internal words: an all-caps "CUSTOMER" label, and "partly" as a bare status. It also repeats the same page chip several times.
- From the UI-15 review:
  - on iPad, the "HiveForYou" name in the top bar is cut off by the search box;
  - the pro Overview still has the big grey summary box, the last grey block in the app.

---

## §1. A chip always has a paper name (the bug)

In `apps/web/src/components/ui/SourceRef.tsx`:

```ts
const displayName = [fromChip, tableName, longName].find((name) => !isGenericPaperName(name)) ?? "Document";
```

An **empty string** isn't "generic", so `fromChip = ""` wins and the chip renders " · p.1". The persona card's chips are built by `refChip(v.factId, v.sourceRef)` without a `shortLabel`, which is why they show this.

- Skip empty and whitespace-only names: `.find((name) => name.trim() !== "" && !isGenericPaperName(name))`.
- Then use the same fallback order as UI-15: short display name → table name → the pack's document type for that document → file title without the extension → "Document".
- Check every place that builds a `ChipRef` (`refChip`, the timeline, findings, the report, the overview, tables, Ask answers). Each one passes the document id, so the viewer can resolve the name. List any that don't.
- **Tests:**
  - a chip with an empty `shortLabel` and a known document shows that document's name;
  - a chip with no name anywhere shows "Document · p.1";
  - no rendered chip text ever starts with "·".
- **ui:shots check:** on every gallery page, no `[data-testid="source-ref"]` text starts with "·" or " ·".

## §2. "What each reader needs" (study page, `StudyReport.tsx` ~line 711)

This block is a coverage check: whether the study answers each reader's questions. It's useful to a professional and confusing to a parent.

1. **Show it only on the professional view.** Hide it whenever the viewer is the parent/customer audience.
2. **On the pro view, tidy it:**
   - **Audience label:** sentence case, not all caps. Use the reader names from `ui-words.ts` ("Client", "Professional"), never the raw id "customer".
   - **Status:** plain words with the §8b status style:
     - `answered` → "Answered" (checked style);
     - `partly` → "Partly answered" (changed/to-review style);
     - `unanswered` / `missing` → "Not answered yet" (to-do style).
     - Map whatever values exist and list them in the report. No raw ids on screen.
   - **Chips:** collapse duplicates of the same document and page into one chip, and show at most 4, then "+n more".
   - **Layout:** each row is the question (15px ink), then one line with the status pill on the left and the chips after it.
3. **Test:** the block isn't rendered for the customer audience, and is rendered with mapped words for pro.

## §3. iPad top bar (760–1099px)

The top bar shows the full "HiveForYou" wordmark next to the search box, and the search box covers it ("Hive…"). Between 760 and 1099px, show the **mark only** (the four hexagons, 28px), as the brand guide allows below 120px of room. Keep the full wordmark at 1100px and above, and keep the phone as it is. Add a ui:shots check at 820 that the header logo and the search box don't overlap.

## §4. Pro Overview summary box

The pro Overview's lead ("6 of 9 documents are in. 8 things to review…" with the state counts) still sits in a grey Mist box.

- Make it a white card with a 1px `--line` border and a 14px radius, the same shell as the parent's split card.
- Keep the content and state counts as they are. No split layout for pro in this ticket.
- No other pro Overview changes.

## Tests and checks

- The tests named above.
- Run only the tests for files you change, then `npm run build` and `npm run ui:shots`. **Don't run the full suite.**

## Report back

- Branch, commit hash, pushed.
- Any `ChipRef` builders that didn't pass a document id.
- The status values you mapped in §2.
- ui:shots result.
