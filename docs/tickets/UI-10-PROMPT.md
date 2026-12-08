# UI-10 — Ask never hangs, no bare pre-fill, readable dates, hide a lone avatar, hive loader

Branch: create `ui-10-ask-and-loader` from main (34acd62 or later). Never work on main, never merge. No migration, no prompt change. Oracle: only if §1 shows the hang is on the planner side. In that case, stop and report before changing infra/oracle. Don't invent UI. The loader is drawn in `docs/prototypes/hive-loader-v1.html`; copy its SVG and CSS exactly.

**What this accomplishes:** In production AB asked "Give me the timeline" in the Ask drawer, and it showed "…still working on it…" forever. Just before that, a bare pre-fill, "About the Parent consent for initial special education evaluation page 1:", went out as a message with nothing after the colon. The answer before that showed dates like "2025-11-11" to a parent. The "AR" circle in the hive header is just the viewer's own avatar, which tells a lone parent nothing. Loading pages show grey bars. This ticket makes every Ask either answer or fail clearly with a retry, stops bare pre-fills from being sent, shows parent-readable dates, hides the avatar group when you're the only member, and replaces loading bars with a small hive animation.

---

## §1. Ask must never hang (find the cause first)

1. **Find out why the "Give me the timeline" request never finished.** Trace one Ask from `AskChat` → `useHiveConversation` → the API route → whatever answers it (planner job, LLM call, polling). Report:
   - where the client waits;
   - what it waits for (poll, stream or realtime);
   - what happens if that step errors or the job is dropped.
   Use the audit/correlation ids you can see in logs. If you can't see production logs, write down the failure paths you find in code that would leave the client waiting forever.
2. **Fix the hang at its source** if it's in apps/web. If it's on the Oracle side, stop and report.
3. **Hard limit in the client**, whatever the cause:
   - After **90 seconds** with no answer, replace the "…still working on it…" bubble with: "I couldn't get an answer this time." and two buttons, **Try again** (re-send the same text) and **Remove**. Reuse `PendingBubble`'s retry/remove pattern. Don't add a new component.
   - A server error or a dropped job shows the same message right away. Don't wait for the 90 seconds.
   - Keep "…still working on it…" from its current threshold until 90s.
4. **Tests:**
   - a request that never resolves shows the failure after 90s (fake timers);
   - Try again re-sends once;
   - a server error shows the failure at once.

## §2. Never send a bare pre-fill

`EvidenceViewPanel` pre-fills "About the <doc> page <n>: ".

- A message is blocked from sending if, after trimming, it equals a pre-fill or ends with a pre-fill's trailing ": " with nothing after it.
- Disable the Send button in that state.
- Pressing Enter does nothing.
- Keep the caret after the colon.
- **Test:** pre-fill then Enter → nothing sent. Pre-fill + "what does it say?" → sent.

## §3. Readable dates in parent-facing answers

- When rendering assistant answer text for the **parent** audience, replace ISO dates (`YYYY-MM-DD`, also `YYYY-MM-DDThh:mm…`) with "Mon D, YYYY" (for example "Nov 11, 2025").
- Do this in the render layer only. Never change stored text, quotes or chips.
- Leave professional answers as they are.
- **Test:** "The IEP expired on 2025-11-11" renders "The IEP expired on Nov 11, 2025" for a parent, and is unchanged for a pro.

## §4. Hide a lone avatar

In the hive header (the avatar group beside Ask/Invite, on every page and on phone):

- **The viewer is the only member:** show no avatar group.
- **Others are members:** show the group as now, with the viewer's own avatar last, and each avatar's `title` / `aria-label` = the person's name.
- **Test:** with one member, there's no avatar in the header. With two, both show and the viewer is last.

## §5. Hive loader

1. Add a `HiveLoader` component (`components/ui/HiveLoader.tsx`). Its markup and CSS are copied **exactly** from `docs/prototypes/hive-loader-v1.html` (the `.hive-loader` block, the SVG and the keyframes).
   - Props: `label` (string).
   - `role="status"` with the label as its text; the SVG is `aria-hidden`.
   - Reduced motion: the still mark, per the CSS.
   - Show it only after a **300ms** delay (render nothing before that), so fast loads don't flash it.
2. Use it in every `loading.tsx` under `app/hives` (11 files: the hive list, audit, findings, board, tables, notes, timeline, study, reports, documents, and the hive root if it has one). It replaces the grey skeleton bars, centred in the work panel. The menu and frame stay visible.
   - Label: "Opening your hives…" on the hive list, "Opening your hive…" inside a hive. Use "Opening <hive name>…" only where the name is already available on the client without a fetch. Don't add a fetch for it.
3. Keep the existing skeletons only where a list is refreshing in place (e.g. `HivesListSkeleton` inside a loaded page). Replace page-level loading only.
4. **Gallery:** add a `loader` gallery page showing the HiveLoader in the hive frame, and add it to ui:shots.

## Tests

- Run only the tests for files you change, plus the new tests above.
- Then `npm run build` and `npm run ui:shots`.
- **Don't run the full suite.**

## Report back

- Branch, commit hash, pushed.
- §1 findings: where the client waited, why it never finished, and what you fixed. Say whether anything is on the Oracle side.
- ui:shots result.
