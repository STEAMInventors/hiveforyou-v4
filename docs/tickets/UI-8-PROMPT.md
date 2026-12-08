# UI-8 — One centred page width on desktop, the real hive mark on chips, two UI-7 follow-ups

Branch: create `ui-8-page-width` from main (2f085a0 or later). Never work on main, never merge. No migration, no prompt change, no Oracle change. Don't invent UI. Every value you need is below. If one doesn't fit, stop and say so.

**What this accomplishes:** On desktop each hive page sets its own width today. Overview runs edge to edge, Report and Documents use their own `max-w-col` / `max-w-prose` wrappers, and everything hugs the left side of the panel. On a wide screen pages jump in width and sit off-centre as you move through the menu. This ticket gives every signed-in page one content column, the same width, centred in the panel. It also swaps the chip icon for a tiny copy of the real HiveForYou mark (the current glyph reads as three dots) and fixes two small UI-7 issues.

---

## §1. One content column for every page (desktop and tablet)

1. In `WorkspaceShell.tsx` add:
   ```ts
   export const HIVE_PAGE_COLUMN = "mx-auto flex w-full max-w-[1080px] flex-col";
   ```
   WorkspaceShell wraps **every** page's content (title row, meta, body) in it, inside the work panel's padding. The panel itself stays full width with its border, as now.
2. Remove every per-page **outer** width wrapper inside hive pages (`max-w-col`, `max-w-prose`, `max-w-[…]`, `max-w-none` on the outermost content element of Overview, Documents, Findings, Timeline, Report, Tables, Team notes, Audit trail, Activity, and the parent equivalents). List each one you removed in the report.
3. **Inner** reading limits stay, left-aligned inside the column: report body text and long notes keep their reading width (`max-w-prose` or `--col-read` 760px) on the text blocks themselves. Tables, the timeline, the documents table and the overview grid use the full 1080px.
4. The report's "In this report" side list sits inside the same 1080px column. Report text plus side list must not go wider than 1080.
5. Same rule on the non-hive signed-in pages: Home (hive list), Settings and Firm/team pages use `HIVE_PAGE_COLUMN` too (1080px, centred). The signed-out home and sign-in are out of scope.
6. Phones under 760px: no change (the column is full width there anyway).

**What it should look like:**

| Width | Result |
|---|---|
| 1440 | The column fills the panel (the panel is about 1090px inside its padding), so nothing changes much except pages that were narrower now line up with the others. |
| 1920 | The panel is wider and the 1080px column sits centred in it, with equal space left and right. |

The page title's left edge is in the same x position on every page.

**Check:** add a ui:shots check at 1440 and at **1920** (add 1920 for hive pages only). The page `h1`'s left x is identical (±1px) across all hive gallery pages, and at 1920 the column's left and right gaps inside the panel differ by no more than 2px.

## §2. The real hive mark on source chips

Replace `SourceRefIcon` in `apps/web/src/components/ui/source-ref-look.tsx` with this, exactly. It's the brand mark (`public/brand/hiveforyou-mark.svg`) cropped to its hexagons, in its four colours, 10×14:

```tsx
export function SourceRefIcon() {
  return (
    <svg width="10" height="14" viewBox="16 1 68 98" className="shrink-0" aria-hidden>
      <polygon points="50,2.4 65.24,11.2 65.24,28.8 50,37.6 34.76,28.8 34.76,11.2" fill="#3B7CF6" />
      <polygon points="67.32,32.4 82.56,41.2 82.56,58.8 67.32,67.6 52.08,58.8 52.08,41.2" fill="#EF5143" />
      <polygon points="50,62.4 65.24,71.2 65.24,88.8 50,97.6 34.76,88.8 34.76,71.2" fill="#F6B826" />
      <polygon points="32.68,32.4 47.92,41.2 47.92,58.8 32.68,67.6 17.44,58.8 17.44,41.2" fill="#2FA35A" />
    </svg>
  );
}
```

- The chip height stays 24px (`h-6`). Gap 4px. No other chip change.
- This is the one allowed exception to "logo colours only on the logo". Exempt this file from the no-hex scan with a one-line comment saying it's the brand mark.
- Update the SourceRef test that checks the icon.

## §3. UI-7 follow-ups (parent Overview)

1. **One Invite.** When the "Get a second pair of eyes" row is showing (no professional), hide the header Invite button. When a professional is on the hive, the header Invite stays and the row is the Messages row.
2. **No double paper.** If an open professional request ("What we need from you") matches a paper in "Papers to ask the school for" (same document id, else the same normalised title), keep the request in "What we need from you". On the paper row, replace the holder text with "<first name> asked for this" in ink-2. Don't list the paper twice in two different wordings. Add a test.

## Tests

- Run only the tests for files you change, plus the new ones above.
- Then `npm run build` and `npm run ui:shots`, with the 1920 shots added.
- **Don't run the full suite.**

## Report back

- Branch, commit hash, pushed.
- The list of wrappers you removed (file:line).
- ui:shots result, including the new alignment check at 1440 and 1920.
- Anything you couldn't do as written.
