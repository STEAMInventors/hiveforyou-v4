# UI-17 — Current page and hive avatar in Cell Blue deep

Branch: create `ui-17-blue-current` from main (after the UI-16 merge). Never work on main, never merge. No migration, no prompt change, no Oracle change. Don't invent UI: this changes one colour, nothing else.

**What this does:** AB likes the white UI-15 frame but wants the solid black (Ink #1F2328) for the current page and the hive avatar replaced with a brand colour. He chose **Cell Blue deep (#1A56C4)**. It ties the menu, the avatar and the blue buttons together, and it doesn't clash with the status colours (coral = missing, leaf = checked, honey = changed and sources).

## Changes

Use the existing `--blue-deep` / `--cell-blue-deep` token. Don't add a hex.

1. **The current menu item**, everywhere it's an Ink pill today (desktop sidebar, tablet rail, the More sheet, and the Your hives left menu "All / Clients / Your own / Mine / Unassigned"):
   - **Pill:** `--blue-deep` background, white text 600.
   - **Hexagon marker:** white at 100%.
   - **Count:** #DCE6FA. Add it as `--blue-deep-muted` if no token fits.
   - **Icons** in the Your hives menu: white.
2. **Phone tab bar:** the 24×3 bar above the current tab is `--blue-deep`, and the current tab's label is `--blue-deep` 600.
3. **Hive and firm identity tiles** (the "MH" / "DE" / "EF" honeycomb cells in the sidebar, rail, phone top bar and Your hives header): `--blue-deep` fill, white initials. Person avatars don't change.
4. **Hover on an inactive menu item** stays `--mist`. The frame stays white. Nothing else changes colour.

## Checks

- Update the ui:shots check from UI-15. The current menu item must compute to `rgb(26, 86, 196)`, not `rgb(31, 35, 40)`, on hive pages and Your hives at 390, 820, 1440 and 1920.
- The colour-contrast test: white on `--blue-deep` ≥ 4.5:1 (it's about 6.6), and #DCE6FA on `--blue-deep` ≥ 4.5:1. If the count colour fails, use white at 85% instead and say so.
- Run only the tests for files you change, then `npm run build` and `npm run ui:shots`. **Don't run the full suite.**

## Report back

- Branch, commit hash, pushed.
- The places you changed.
- The contrast numbers.
- ui:shots result.
