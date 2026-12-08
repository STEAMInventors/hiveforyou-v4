# UI-5 fix 5 — after §6, §7 and §8

Branch: `ui-5-polish`. One commit on top of aadc2ca, then go on with §9 and §10 in the same push. Do not merge. While working, run only the test files you touch. Run `npm run build`, `npm test` and `npm run ui:shots` once before the push.

**What this fixes:** Claude reviewed fix 4, §6, §7 and §8 at 390, 820 and 1440. Fix 4 is right: only active reads show "Reading…", polling stops when nothing is active, and rows always match the total. The Documents library table, the Timeline with year groups and source chips, the report meta line, the audit checks list and the signed-out home all look good. The problems below are what's left.

---

## 1. Report says "Based on 0 documents" (real bug)

`StudyReport.tsx` line 241 takes `documentCount` from `canonicalStudy?.documents.length ?? 0`. In the gallery report (and in any real study whose canonical payload doesn't carry `documents`) the line reads "Based on 0 documents · checked Nov 6", which looks broken to a client.

- Use the number of documents the study actually used. If the canonical study doesn't carry it, use the count the page already loads for the hive.
- If no count is available, drop that part and show only "Checked <Mon D>". Never show "0 documents".
- Add a test: when the study has no documents array, the meta line doesn't contain "0 documents".

## 2. The menu always shows Overview as the current page in the gallery

On every gallery page (Documents, Timeline, Report, Audit, Notes) the sidebar, rail and phone tab bar mark **Overview** as current. Production probably gets this right from the route, but the screenshots can't show it. Pass each gallery page's own section to `GalleryHiveChrome` / `WorkspaceShell`. Add a ui:shots check that the `aria-current="page"` item matches the page's section.

## 3. Documents page

- **Remove the lone, disabled "Analyze" button** that sits above the filter chips. If that action is still needed, it belongs in the section head next to "Add documents", and only when it can be clicked.
- **Phone (under 760px):** the kind chips wrap into five rows and push the list below the fold. Put the chips in one row that scrolls sideways (no visible scrollbar, a fade at the right edge). Put "Needs attention <n>" first after "All", and the Filter box on its own full-width line below the chips.
- **Desktop:** the table stops at about 620px inside a much wider panel. Let the table use the panel's full width. Keep the note above the table at reading width.

## 4. Audit trail head

The page shows the line "How HiveForYou reached its findings: each check, its method and result." **above** the "Audit trail" heading, then a second line "Checks and activity recorded for this hive." under it. Use the normal SectionHead: title "Audit trail", one line under it (keep "How HiveForYou reached its findings: each check, its method and result."), and drop the second line. Remove the extra space between the head and "Checks and methods" on phone.

## 5. Team notes head

The Team notes page has no section title, only the hive title, then the notes. Add SectionHead "Team notes" with the line "Notes here are seen only by your team." Put the composer above the list (newest note first) so adding a note doesn't mean scrolling to the end.

## 6. Small things

- **Timeline source chip:** "Savings account stateme....." shows five dots. The label is cut in code and then cut again with CSS. Cut it in one place only (CSS `truncate`), so it ends with a single "…".
- **Parent overview at 390:** the meta line wraps "Checked Nov / 2". Keep the date together (`whitespace-nowrap` on the "Checked <Mon D>" part).

---

## Then §9 and §10

Do §9 (tests, including the two new checks above) and §10 (docs) as written in UI-5-PROMPT.md, as separate local commits, and push everything together.

## Report back

- Commit hashes, pushed.
- ui:shots result with the new current-page check.
- The full test count and any failures that aren't one of the five known ones.
