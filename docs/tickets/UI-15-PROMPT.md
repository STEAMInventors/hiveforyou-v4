# UI-15 — White and Ink frame, hive markers, split lead card

Branch: create `ui-15-white-frame` from main (2ad1b40 or later). Never work on main, never merge. No migration, no prompt change, no pack change, no Oracle change. Don't invent UI: **`docs/prototypes/white-ink-v1.html` is the spec.** Its numbered notes are part of this ticket.

**What this accomplishes:** AB doesn't like the cool grey (Mist #F4F6F8) frame around every page: the top bar, sidebar, rail and phone bars. It looks flat and unfinished. After two rounds of colour options, AB chose **White and Ink**:

- **Frame:** white everywhere, separated by hairlines, with no inset card on grey.
- **Current page:** a solid Ink pill.
- **Menu:** small hexagon markers beside each item.
- **Hive avatar:** an Ink honeycomb cell.
- **Overview lead card (desktop):** the parent Overview's "What we found" becomes a split card, with its numbers stacked on the right.

The only colour left on screen is colour that means something (the logo, blue actions, honey source chips, coral missing, leaf checked), which is the brand guide's rule.

---

## §1. Tokens (note 1)

- Map `--canvas` to `--paper` (#FFFFFF).
- Add `--field: #F6F7F9` (the search field fill), with its `--color-field` Tailwind entry.
- Frame dividers use `--line`.
- `--mist` stays #F4F6F8 and is used **only inside content**: skeletons, quiet wells, code, and the hover on inactive menu items. Check every `bg-mist` use. Any that paints the frame (`app-header`, `HiveSidebar`, `HiveMenuRail`, `HivePhoneTabs`, the phone top bar, `WorkspaceShell`, `HiveSectionTabs`) moves to `bg-paper` / `bg-canvas`. List the moved and kept uses in the report.
- **The non-hive signed-in pages use the same frame:** Your hives, Firm/team and the client home. The signed-out home and sign-in don't change.

## §2. Frame, menu, avatar (notes 2–4)

Build these exactly as in the prototype:

- **Frame:**
  - the top bar, sidebar, rail and phone bars are white;
  - they're separated from content by 1px `--line`: the top bar's bottom border, the sidebar's and rail's right border, the phone bars' borders.
- **No inset card:** on desktop and tablet, drop the work panel's own border, radius and outer margin (`HIVE_WORK_PANEL`), so content sits on the same white surface. Keep the 1080px centred column and the page padding.
- **Menu (sidebar, rail, More sheet):**
  - each item gets a 9×10 hexagon marker (CSS `clip-path`, `currentColor` at 25%);
  - inactive items are graphite, with `--mist` on hover;
  - **the current page is a solid Ink pill** (#1F2328): white text 600, the marker white at 100%, the count in #C9CED4;
  - remove the blue-wash current-page fill.
- **Phone tab bar:** the current tab is ink 600, with a 24×3 Ink bar above its label. Other tabs are graphite.
- **Hive avatar:** a 30px honeycomb cell (the same `clip-path`), Ink fill, white initials, in the sidebar, rail and phone top bar. Person avatars stay round, with a 1px line border.
- **No new colours** beyond `--field`.

## §3. Parent Overview lead card (note 5)

- **Desktop (≥ 1100px):** a split card.
  - **Left:** the "What we found" eyebrow in ink-3, the finding, then "See papers to find" and "Read the report".
  - **Right:** a 210px column on #FAFAFB with three stacked numbers, separated by `--line` dividers:
    - papers read;
    - papers to ask for, with the number in coral-deep #B33A2E;
    - you may have at home, hidden at 0.
  - The card is white, with a 1px `--line` border and a 14px radius.
- **Under 1100px:** one card, with the numbers in a row under the text, as in the phone frame.
- **The tally sentence** is removed. The numbers replace it.
- **The pro Overview** doesn't change in this ticket.

## §4. Source chips show the paper's name, not "Document"

In production, Maya's chips read "Document · p.2" and "Document · p.1". The chip label should be the paper's short display name, the same one the Documents table shows (e.g. "IEP · p.2").

- Find why it falls back to "Document". Likely causes are a missing role or display name on older reads, or a chip builder that uses a generic fallback first.
- Fix the fallback order: short display name → document type label from the pack → file title without the extension → "Document" only as a last resort.
- **Tests:** older reads with no role still get a real name.

## §5. Small carry-over

The parent report's "Printed <date and time>" line causes a hydration mismatch (server and client time differ). Render that line only on the client (set it in an effect), or print the date without the time.

## §6. Brand guide note

Add `docs/brand/brand-guide-v1.1-changes.md` with one short section, "Frame (v1.1)":

- the frame is Paper with Line dividers;
- Mist is now only for wells inside content;
- the current page is an Ink pill;
- the hexagon menu markers and the Ink hive cell avatar.

Claude will fold it into the brand guide.

## Tests and checks

- **Tests:**
  - the tokens exist and `bg-canvas` resolves to #FFFFFF;
  - the current menu item has no blue-wash class;
  - the split lead card hides "at home" at 0;
  - the chip name fallback order from §4;
  - no hydration error on `report-parent` (the ui:shots error check covers it).
- **ui:shots:** all pages at 390, 820, 1440 and 1920. Add a check that the top bar and sidebar compute to `rgb(255, 255, 255)` on hive pages, and that the current menu item computes to `rgb(31, 35, 40)`.
- Run only the tests for files you change, then `npm run build` and `npm run ui:shots`. **Don't run the full suite.**

## Report back

- Branch, commit hash, pushed.
- The `bg-mist` uses you moved versus kept.
- The cause of "Document" on chips.
- ui:shots result.
