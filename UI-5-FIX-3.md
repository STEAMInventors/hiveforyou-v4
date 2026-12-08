# UI-5 fix 3 — phone shell parity, hydration error, rail labels, phone Next steps

Branch: `ui-5-polish`. Do this **before** pushing §5 (1ffdfc2), as its own commit on top. Do not merge. Run `npm run build`, `npm test` and `npm run ui:shots` before you push.

**What this fixes:** Claude reviewed 9acb8f3 at 390, 820 and 1440. The layout work is right at all three widths. Four real problems remain: the gallery does not render hive pages the way production does (so the phone screenshots hide the tab bar and action bar and ui:shots can't catch it), the parent overview throws a hydration error, the tablet rail cuts off "Documents", and pro Next steps rows are cramped on a phone. One test cleanup is also needed.

---

## 1. Gallery must use the same hive frame as production

`app-header.tsx` line 62 only treats `/hives/<uuid>` and `/hives` as a hive workspace. That gives production `h-dvh overflow-hidden`, so the work panel scrolls and the phone tab bar and action bar stay pinned at the bottom. `/dev/gallery/<page>` does not match, so the whole document scrolls and the tab bar and action bar sit below the fold (parent overview: tab bar at y=945 in an 844 viewport). Every 390 screenshot except table-run is missing both bars.

- Treat gallery pages that render `WorkspaceShell` as a hive workspace. Preferred: have the gallery page tell the header (e.g. a `hiveWorkspace` flag from the gallery route, or match `/dev/gallery/` for the hive pages it lists). Don't widen the regex to anything outside dev.
- Add a ui:shots check at 390 for every hive page: `[data-testid="hive-phone-tabs"]` and `[data-testid="hive-phone-action"]` must both be **inside the viewport** (bounding box bottom ≤ 844), not just present in the DOM. The current check passed because the elements exist.

## 2. Hydration error on the parent overview

`/dev/gallery/overview-parent` throws "Hydration failed because the server rendered HTML didn't match the client". The diff points at `SectionPrimary` in `phone-primary.tsx`: the client has an extra `<div data-phone-primary="See what needs your eye">`. Other pages are clean. Next's dev overlay shows "1 Issue" on that page.

- Render the portal copy only after mount (a `mounted` flag set in `useEffect`, and only then `createPortal`), so the server HTML and the first client render match.
- Add a test or ui:shots check that fails on any `pageerror` or hydration console error on each gallery page.
- Then confirm at 390 that "See what needs your eye" shows in the phone action bar beside Ask. Today the lead block only shows "Read the report".

## 3. Tablet rail cuts off "Documents"

At 820 the 72px rail shows "Documen…" on pro pages. Parent labels fit ("Papers", "Found"). Pro needs short rail labels too:

| Full label (sidebar) | Rail label |
|---|---|
| Documents | Docs |
| Audit trail | Audit |
| Team notes | Notes |

Use the full label as `aria-label` and `title` on the rail item. No ellipsis anywhere in the rail.

## 4. Pro Next steps on a phone

At 390 each Next steps row squeezes status, title, detail, source chip and action into one line, so titles wrap after two words ("Check to R. / Ellis for / $8,500.00"). Under 760px stack the row:

1. Status ("● Missing", "● To review") on its own line, small.
2. Title, full width.
3. Detail line.
4. Source chip and action link on one line underneath, left aligned.

Keep the 760px+ layout as is. Whole row stays one tap target of at least 44px.

## 5. Blank gap on pro overview at 820

At 820 there's about 100px of empty space between "Client requests" (with its "Add a request" button) and "Messages with Dana". At 1440 it doesn't happen. Find the min-height or grid row causing it and remove it. Gaps between sections should be the normal section gap.

## 6. Timeline tests

Your last run had timeline tests expecting "Study v3" and "Study v6". Those aren't pre-existing failures; UI-5 changed that copy on purpose. Update the tests to the new wording. Leave the domain-mapping schedule test and the two timeouts as they are, but list them in your report with the test names.

---

## Report back

- Commit hash, pushed.
- ui:shots result with the two new checks (bars in viewport, no hydration errors).
- Full test count, and the names of any failures still left.
- Then push §5 (1ffdfc2 rebased on top, or as is if already below) so Claude can review it.
