TICKET UI-FIX-1 — Faded brand colours paint everywhere (dim layers behind every popup)

Depends on main with HOME-1 merged.

WHAT THIS TICKET ACCOMPLISHES
Also: makes ui:shots prove the home page and popups work on phones and tablets (step 4), not just on a desktop.
HOME-1 found that Tailwind can't fade a colour defined as a bare CSS variable, so `bg-ink/40` and every other `<colour>/<number>`
class makes no CSS at all. HOME-1 fixed only the sign-up popup (.scrim-ink). The same bug is still in about 20 places. The dim layer is
missing behind Create hive, Name hive, Delete hive, Share hive, People access, Hand over, Analyze, the findings dialog, the table
sheets and the phone menus. The sticky header's `bg-paper/90` also falls through, and so do `focus:ring-blue/25`, `hover:bg-mist/40`,
`border-honey/40` and `hover:!bg-coral-deep/90`. This ticket fixes it once, in the Tailwind config, so every faded class works.

RULES
- Branch ui-fix-1-alpha (AB created and pushed it). Never commit on or push to main. No migration, no env vars, no model calls.
- Don't change any colour value. Don't change component markup except as listed below.

CHANGES
1. In apps/web/tailwind.config.ts, make every brand colour token accept an opacity. Use Tailwind 3.4's `<alpha-value>` placeholder
   with color-mix, through one helper:
     const tone = (v: string) => `color-mix(in srgb, var(${v}) calc(<alpha-value> * 100%), transparent)`;
   Apply it to every entry that points at a `--color-*` variable: ink, ink-2, ink-3, line, line-strong, paper, hover, page-warm, cite,
   blue*, coral*, honey*, leaf*, mist, field, canvas. Leave the review/todo/error/needs/changed/missing/checked pairs as they are unless
   a faded class uses them (grep first).
   Check that a class without an opacity still compiles to the plain colour (Tailwind passes alpha 1 → 100%, so the colour is unchanged).
2. Remove `.scrim-ink` from globals.css and put `bg-ink/40` back on SignInPanel's scrim, so there is one way to do this.
3. Add a test that reads the built CSS (or runs Tailwind on a small class list) and checks that `bg-ink/40`, `bg-paper/90` and
   `focus:ring-blue/25` each make a rule containing color-mix.

4. Phone and tablet coverage in ui:shots (scripts/ui-shots.mts). Today only the home page gets scale shots (1920 at 1.25, 390 at 2).
   Add, for the home page, the "Who is this for?" step, the sign-in step, and the Create hive, Delete hive and Share hive dialogs:
     - phone 390 x 844 at scale 3 (iPhone)
     - tablet portrait 820 x 1180 at scale 2 (iPad Air)
     - tablet landscape 1180 x 820 at scale 2
   Each of these must pass automatically (fail the run if not):
     a. no sideways scroll;
     b. the dim layer covers the whole viewport, header included (sample the top-left and bottom-right pixels: not paper);
     c. below 760 wide the popup is a bottom sheet (its bottom edge = viewport bottom) and it scrolls inside itself, not the page;
        at 760 and wider it is centred and no wider than 480;
     d. every button and option in the popup is at least 44 x 44;
     e. the composer textarea font is 16px or more (stops iPhone zooming in on tap);
     f. the home cards are 1 column under 600, 2 columns from 600 to 1099, 4 columns at 1100 and up, with equal heights per row.
   The composer corners at these sizes are checked by eye: put the six home shots in the report.

CHECKS
- npm run build; npm run ui:shots. Then open three of these shots and confirm the page behind the dialog is dimmed: Create hive,
  Delete hive, Share hive. Also confirm the signed-out header is see-through as before (paper at 90%).
- Compare the ui:shots count and look at 5 or 6 other screens: nothing else should change colour.
- Only tests for files you change. Don't run the full suite. Don't check CI. Push.

REPORT BACK
- The home page shots at 390 x3, 820 x2 and 1180 x2, and the who step at 390 and 820.
- Commit hash, the list of faded classes now painting (grep count before and after), the three dialog shots, and anything that looked
  different that you didn't expect.

AFTER MERGE (AB)
No migration. Open My hives → New hive: the page behind the box is dimmed. Same for a hive's Share and Delete.
