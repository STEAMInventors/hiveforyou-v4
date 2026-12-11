TICKET UI-FIX-2 — Popup buttons big enough to tap on tablets

Depends on main with UI-FIX-1 merged.

WHAT THIS TICKET ACCOMPLISHES
UI-FIX-1 found that from 760px wide, popup controls are 36–40px tall (Close about 36, Continue/Cancel/Delete about 40) because the root
font is 14.5px. That is fine with a mouse, but an iPad at 820 or 1180 is a touch screen, and fingers need 44px. ui:shots was relaxed to
36px from 760 to pass. This ticket makes every popup control at least 44 x 44 on any touch screen, whatever its width, and puts the
check back to 44.

RULES
- Branch ui-fix-2-touch (AB created and pushed it). Never commit on or push to main. No migration, no env vars, no model calls.
- Mouse screens keep their current look. Change sizes only under @media (pointer: coarse).

CHANGES
1. Add a Tailwind variant `touch:` = @media (pointer: coarse) (tailwind.config.ts, theme.extend.screens: { touch: { raw: "(pointer: coarse)" } }).
2. In the shared popup shell controls (SignInPanel, CreateHiveModal, DeleteHiveModal, ShareHiveDialog, and PRIMARY_BUTTON_CLASS /
   secondary button classes in button-classes.ts) add `touch:min-h-11` and, for icon buttons like Close, `touch:min-w-11`.
   Use a hit-area pseudo-element (the existing data-hit="44" pattern) where growing the box would change the layout.
3. ui:shots: run the phone and tablet device shots with hasTouch: true and isMobile as fits (390 isMobile true; 820 and 1180 isMobile
   false, hasTouch true), so (pointer: coarse) matches. Set minHit back to 44 for every device shot. Keep 36 only for the non-touch
   desktop shots at 1440 and 1920.

CHECKS
- npm run build; npm run ui:shots: failures 0, and no 36px exceptions on touch shots.
- Look at the 1440 desktop who step and Create hive: they must look the same as before.
- Only tests for files you change. Don't run the full suite. Don't check CI. Push.

REPORT BACK
- Commit hash; who step and Delete hive at 820 touch (control heights); 1440 desktop unchanged.

AFTER MERGE (AB)
No migration. On an iPad, Close and Continue in the sign-up popup are easy to tap.
