# UI-5 fix 6 — §8b colour, and the NEXT entry

Branch: `ui-5-polish`. Do not merge. While working, run only the test files you touch. Run `npm run build`, `npm test` and `npm run ui:shots` once at the end, then push.

**What this does:** The last report says "Section 8b is not on this branch." It is. `docs/tickets/UI-5-PROMPT.md` line 273 starts `§8b Colour: neutral by default, one accent, status only where it means something`. It's written as a plain line, not a `##` heading, which is probably why a heading search missed it. §8b is the colour half of UI-5: blue means "you can click this", status colour shows only on items that need attention, and checked items stop shouting green. This round implements it, adds its tests from §9, and corrects the NEXT entry.

---

## 1. Implement §8b as written (lines 273 to about 310)

Do all three parts:

- **a. Tokens in globals.css:**
  - `--ink-3` becomes #626a74.
  - Add `--canvas` / `--color-canvas` and the Tailwind `canvas` colour, so `bg-canvas` stops being a no-op.
  - The honey chip uses the cite colours.
  - Add the new review, todo and error tokens.
- **b. Roles, applied in StatusDot, status pills, list rows, summaries and chips:**
  - "To review" is a ring dot on ink text, not blue.
  - Parent "missing" uses the todo colours.
  - Errors use the error colours with a warning icon.
  - Checked, done and read are plain ink-2 text with no green dot.
  - Progress is one 4px bar.
  - Status words that are links are ink with an underline on hover, not blue.
  - The logo colours are used only for the logo and the focus ring.
- **c. Professional views:** ink on paper, and no dots on rows that are fine. Colour appears only where the table in b says it should.

If a part of §8b clashes with something already on the branch, follow §8b and note it in the report.

## 2. Its tests (§9, line 336)

- A contrast test: ink-3 on white and on mist ≥ 4.5:1, every status fg on its bg ≥ 4.5:1, white on blue-deep ≥ 4.5:1.
- StatusDot: review ring, no dot for checked, parent missing style for the parent audience.
- `bg-canvas` resolves to a colour.
- A simple scan that no hex literal appears in the components UI-5 touched.

## 3. Fix the NEXT entry

`docs/HiveForYou-NEXT.md` has UI-5 under "Parked — UI-5 polish", and your report says "EX-3 stays the active ticket". Both are wrong. EX-3 is merged to main, and UI-5 is the active ticket until it merges.

- Rename the heading to "Active — UI-5 polish".
- Remove the "Colour" paragraph that says §8b is not on the branch. Replace it with one short paragraph naming the tokens that changed.
- Don't call EX-3 the active ticket anywhere.

---

## Report back

- Commit hash(es), pushed.
- The contrast ratios the test computed (one line each).
- ui:shots result, plus the full test count and any failure outside the four known ones.
