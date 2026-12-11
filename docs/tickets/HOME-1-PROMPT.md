TICKET HOME-1 — Home page: a little more colour, one plain line for both audiences, and the sign-up popup fixed

Depends on main 580d923 (ON-2a merged).

WHAT THIS TICKET ACCOMPLISHES
AB reviewed the live home page after ON-2a. Three fixes, drawn in the prototype `prototype/new/HiveForYou-Home-Color.html`
(committed by AB with this ticket; press Start or the bottom-right button to see the popup):
1. A little more colour, using only the brand colours, without clutter.
2. One plain line under the title that says what HiveForYou does, plus two small labels: one for people, one for professionals.
3. The "Who is this for?" popup shows through and overlaps the page: no dimmed background and no lifted card. It must look and behave
   exactly like the sign-in step of the same panel. The composer outline is also still broken on AB's screen (Windows, 1920 wide,
   125% scaling): top and bottom lines narrower than the box, side lines short of the corners.

RULES
- Branch home-1-colour (AB created and pushed it). Never commit on or push to main.
- Follow the prototype exactly for the hero line, the two labels, the colour wash, the "Hive it." underline, the cards and the popup.
  Brand tokens only (tailwind.config.ts / globals.css); no new hex values outside the token files; no black UI. One filled button.
- No migration, no environment variables, no model calls. Text grade 8 or below.
- Commit this ticket as docs/tickets/HOME-1-PROMPT.md (AB did).

------------------------------------------------------------------------------------------------
1. Hero text (content/front-page.ts)
   - heroLede becomes: "We read your papers, find what's missing, and tell you what to ask."
   - Under it, two pills (not buttons): "For you: understand your own papers" (blue-wash, blue-deep text) and
     "For professionals: get every client's papers in and checked" (leaf-wash, leaf-deep text). They wrap on phones.
2. Colour (just a little)
   a. A very light four-colour wash behind the hero only (radial gradients of blue, coral, honey, leaf at 8-10% opacity, as in the
      prototype's .hero::before). It must not reduce text contrast (check heading and lede stay at 4.5:1 or more).
   b. "Hive it." gets the four-colour underline (3px, blue → coral → honey → leaf) instead of the grey one.
   c. Each home card gets a 4px top edge and a small square in its colour: IEP blue, Bankruptcy coral, Medicaid honey,
      Everything else leaf (wash background, deep text). Badge sits top-right. Hover: lift shadow. Cards stay buttons.
   Nothing else changes colour (the Maya example and the sections below stay as they are).
3. Composer outline (again)
   Drop the masked pseudo-element ring. Draw the composer as one element with a 2px transparent border and two backgrounds:
   rest = paper (padding-box) + line-strong (border-box); hover and focus-within = paper (padding-box) + the four-colour conic
   gradient (border-box), plus the lift shadow (prototype .composer). Remove .ring-brand-on / .ring-brand-focus rules that are no
   longer used, and any separator lines above and below the textarea. Verify with ui:shots at 1920 x 1080 with deviceScaleFactor
   1.25 and 1.0, and at 390 with 2.0: the four corners must be round and continuous. Add these two scale factors to the home shots.
4. The sign-up popup
   Find why the "who" step renders without the scrim and lift. Likely cause: the panel is rendered inside an element that creates a
   containing block (transform, filter, or overflow + position) so `fixed inset-0` is relative to it, or the who step skips the
   panel shell. Fix it by rendering SignInPanel through a portal to document.body (createPortal), for both steps, so the scrim
   (ink at 40%) covers the whole page and the card is solid paper with shadow-popover, 480px wide, centred (bottom sheet on phones).
   The two steps must share one shell: same width, radius, padding, close button and focus trap. Add a ui:shots capture of each step
   over the home page at 1920 and 390.

------------------------------------------------------------------------------------------------
TESTS AND CHECKS
- Only tests for files you change. Add a test that the panel renders into document.body (portal) for both steps.
- npm run build, npm run ui:shots. Domain-word lint: no new hits.
- Don't run the full suite. Don't check CI. Push.

REPORT BACK
- Commit hash. The popup's cause. The composer fix, with the shots at 1.0 and 1.25. Contrast numbers for the hero text over the wash.

AFTER MERGE (AB)
No migration. Merge, then on the live site at your normal zoom: the box has four round corners; hover shows the colour ring; Start
opens the popup over a dimmed page; the cards have their colours.
