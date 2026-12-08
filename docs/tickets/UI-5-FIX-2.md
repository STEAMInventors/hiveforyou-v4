UI-5 follow-up 2 — phone/tablet layouts render on the server, and a fair touch-target check (branch ui-5-polish)

WHAT THIS FIXES
The ui:shots check failed with 32 failures. Claude ran the same script against a dev server of bbb6d81 and looked at the
screenshots. Most failures are the check measuring the wrong things, but it also found one real bug, and that bug
matters more than all the others:

THE REAL BUG — the phone and tablet layouts only appear after JavaScript runs.
WorkspaceShell picks the menu with useHiveLayout() (matchMedia in an effect). The server and the first client render
are always "desktop". So at 390px a phone first gets the full desktop menu stacked above the page (Overview, Your
papers, What we found… then the hive) until hydration, and at 820px the 232px sidebar is squeezed into the 72px rail
column (labels cut to "Over", "Docu"). The screenshots show exactly that, because the check captures at
domcontentloaded. Real phones on a slow connection see the same thing, and so do people with JavaScript slow to load.

Branch ui-5-polish. Do NOT commit on main. Do NOT merge. Commit "UI-5 fix 2" and push, then continue with §5.

1. Layouts by CSS, not by JavaScript (WorkspaceShell, HiveSidebar, HiveMenuRail, HivePhoneTabs, PhoneActionBar)
   - Render all three menus on the server and show exactly one with CSS: HiveSidebar `hidden min-[1100px]:flex`,
     HiveMenuRail `hidden min-[760px]:flex min-[1100px]:hidden`, HivePhoneTabs and PhoneActionBar
     `flex min-[760px]:hidden`. The grid columns already switch by CSS; keep that.
   - Hidden menus must be out of the accessibility tree and the tab order (display:none does that; do not use
     opacity or off-screen positioning).
   - useHiveLayout stays only for behaviour that cannot be CSS (drawer as bottom sheet vs side panel, whether the
     expanded rail overlays). Anything visible on first paint must not depend on it.
   - Same rule for SectionHead hiding its primary button on phones: CSS (`max-[759px]:hidden`), not the hook.
   - Test: render WorkspaceShell with no matchMedia (server-like) and assert all three menus are in the markup with
     the right responsive classes, and that no menu is chosen by the hook.

2. Phone controls at 44px (real fixes, §1h "every tappable target ≥ 44×44")
   - Kit Button, IconButton, text inputs and selects: min-height 44px under 760px (`max-[759px]:min-h-11`), 40px kept
     on tablet and desktop. Icon-only buttons (row "Options for …", ×, sheet close) 44×44 under 760px.
   - Page chips (SourceRef / SourceChip, "Open <document>, page n"): keep their look, add an invisible hit area to 44px
     tall under 760px (a ::before inset, or min-h-11 with the chip centred). Same for the status links in the overview
     sentence block ("4 to review", "1 changed"…), the "All hives" back link, "Checked <date>" link, "Show all",
     "See questions", "Read the report", client "Your documents"/"Your report" links, and the filter chips on the hive
     list ("All 9", "Mine 5").
   - Checkboxes ("Show sources", report include toggles): make the whole label row the target, ≥44px tall.
   - Footer links on sign-in (Privacy, Terms, Help): 44px tall targets with 8px between them.

3. Make the check measure what matters (scripts/ui-shots.mts)
   - Wait for the page to be ready before measuring: waitUntil "networkidle", then wait for
     `document.documentElement.dataset.hydrated === "1"` (set it in a tiny client component in the root layout after
     mount) with a 15s cap. Take the screenshot after that. (Fix 1 makes the layout right even before hydration; the
     wait makes the measurements stable.)
   - Measure only what a finger taps. Skip: elements not rendered or with zero size; visually hidden inputs (1×1, the
     sr-only file inputs behind Add/Upload buttons — measure the visible button instead); elements inside a hidden or
     inert menu; links inside running text (an `a` whose nearest block ancestor has other text besides the link —
     WCAG 2.5.8 exempts inline links). For a checkbox or radio, measure its label instead of the box.
   - Measure the hit area, not the drawn box: use the element's box expanded by a ::before hit area when the element
     has `data-hit="44"` (set it on the components that use the invisible hit-area technique in 2).
   - Report one line per page with at most 10 offenders, then a total. Exit 1 only when there is a real offender or a
     sideways scroll.
   - A fresh browser page per URL, so one redirect cannot break the pages after it. A redirect (final URL different
     from the requested one) is a failure line "<name> @ <width>: redirected to <path>", then carry on.
   - Pages: the current list plus the gallery pages the ticket asked for — a signed-in parent Overview, a pro Overview,
     Documents library, Timeline, and a Tables run page — all from fixtures. Add them if missing.

4. The Documents gallery page redirects to sign-in under `next start`
   - It renders in `next dev` but redirects in a production build. Find what calls the server or redirects on mount
     (an auth-gated fetch or a router.push in a hook the panel uses) and give the gallery view fixture data so it
     makes no authenticated request. Gallery pages must never need a session. Add the gallery-gate rule to the
     check: any gallery page that redirects fails.

5. Run it
   npm run build, then npm run ui:shots. It must pass (0 failures). Paste the summary line and, if any width needed a
   judgment call (a control you exempted), list it with the reason.

Run npm run typecheck, npm run lint, npm test (state counts; known failures may remain), npm run build, npm run
ui:shots. Push. Report files changed and the ui:shots summary.
