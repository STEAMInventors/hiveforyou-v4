# UI-6 — Parent Overview: honest counts, real questions, two clear columns, hive chip icon

Branch: create `ui-6-parent-overview` from main (beeda66 or later). Never work on main, never merge. While working, run only the test files you touch. Run `npm run build`, `npm test` and `npm run ui:shots` once at the end, then push. No migration, no prompt change, no Oracle change. Hive Core stays domain-agnostic: no IEP words in code, only in pack data.

**What this accomplishes:** AB opened a real parent hive (Maya's Hive 11/05, 8 papers). The Overview said "42 things are missing. 19 papers are still to come", and under "Questions to ask" it listed check statements such as "The plan is current: the study date falls within the IEP's dates…". Those statements aren't questions. The numbers double-count, and the questions come from the professional report. This ticket makes the parent Overview count each gap once, show only the papers that matter, show the parent's real questions, and lay out the two columns so they read as two separate lists. It also puts a tiny hive mark on every source chip and fixes the Timeline chip's "......".

---

## §1. Find out what the 42 and 19 are (do this first, write it in the report)

Code path today:

- `apps/web/src/app/hives/[hiveId]/page.tsx` around line 256 sets `missingCount` from `content.reviewSteps.filter(kind === "missing")`, and `stillToCome` from `content.stillToCome` (checklist items with status `not_in`, `home-model.ts` `stillToComeTitles`).
- `PersonalHiveBoard.overviewCounts` passes both into `parentOverviewSentence` (`src/lib/parent-overview.ts`).

Before changing anything, write down for a fixture shaped like Maya's hive (an IEP pack study with several papers missing) where each "missing" open item comes from: a missing paper, a missing element inside a paper, or a check that couldn't be answered. Also find out whether the pack's expected-document list (the board checklist) has a required/optional flag, or anything like "applies only when". Put the answer in the report: which field, and on which editions. If there's no such flag, say so and follow the fallback in §2b.

## §2. Count each gap once (parent audience only)

Write a pure function in `src/lib/parent-overview.ts` (tests next to it): `parentGaps(reviewSteps, checklist, pack-derived flags)` → `{ missingInside: Item[], papersToCome: Item[], mightHelp: Item[] }`.

a. **A missing item that is a paper goes only into `papersToCome`.** Match it to a checklist item by the source the study gives (checklist id, document type or spine id). Fall back to a normalised title match (lowercase, drop punctuation and "notice/form" suffix differences) only when there's no id. Never list the same paper in both.

b. **`papersToCome` holds required papers only.** Papers the pack marks optional or conditional go into `mightHelp`. If §1 found no flag, keep every `not_in` paper in `papersToCome` and leave `mightHelp` empty. Do not invent a rule in code.

c. **`missingInside` is everything else**: things missing inside papers the parent gave, and checks that couldn't be answered. Dedupe by normalised title.

d. **The sentence** uses the new counts. Grade 8 wording, calm:
   - "Your papers are read. 4 things in them need an answer. 6 papers we'd expect aren't here yet."
   - One of each: "1 thing in them needs an answer." / "1 paper we'd expect isn't here yet."
   - Keep the existing review clause ("needs your eye") as is.
   - Nothing missing at all: "Your papers are read. Nothing is missing."
   - The primary button stays "See what's missing" whenever `missingInside` or `papersToCome` is non-empty.

e. The pro Overview, report and Documents page don't change in this ticket.

Tests:

- A missing paper that is also `not_in` is counted once, under papers.
- Optional papers go to `mightHelp` and aren't in the sentence.
- With no flag, behaviour matches today for papers, with the double count removed.
- Sentence wording for 0, 1 and many of each.

## §3. Parent questions, not check statements

`PersonalHiveBoard.reportQuestions(view)` reads the `questions` block of the workspace view (`workspaceStudyView` → `overview.studyTab.view`). That is the professional view, and in `buildQuestionRows` (`packages/contracts/src/pipeline/pack-study-view.ts` line 201) the professional audience uses `checkDef.check`, the check statement. The parent must get `checkDef.question`.

- For the parent Overview, build the questions from the customer audience. Use the customer report view if the page already loads it. Otherwise call `buildQuestionRows(study, pack, facts, "customer")` on the server with what the page already has, plus `capSectionQuestions` with the customer cap. No new query if you can avoid it. If you need one, say why in the report.
- Only show rows that have a real `question`. Never fall back to `check` text for a parent.
- Test: given a study with a check whose `check` and `question` differ, the parent overview shows the question text and never the check text.

## §4. Two clear columns

Overview grid under the sentence card. Rows: What's missing | Questions to ask, then What we need from you | Messages.

- **Same head row in every block:** title (15px semibold ink) on the left. On the right, "See all <n>" as a normal link (blue, 13px, underline on hover). Use the same component for all four blocks. Remove the bold-black "See questions" line under the list. Every link to more uses the head row.
- **Divider:** at 760px and wider, a 1px `line` vertical rule between the columns, with 28px of space on each side. Keep the existing top hairline per block. On a phone the blocks stack and there's no vertical rule.
- **Rows:** at most 3 per block, 15px ink, 10px vertical padding, hairline between rows.
  - What's missing: each row starts with the parent to-do marker from §8b (a small `todo-fg` dot on `todo-bg`, or a todo pill if the kit has one). List `missingInside` first, then papers as one row per paper with a small "Paper" label in ink-3. If papers would push past 3 rows, collapse them into one row: "6 papers we'd expect aren't here yet".
  - Questions: number the rows 1, 2, 3 in ink-3, with tabular figures in a fixed 20px column, so the text lines up.
  - If `mightHelp` is non-empty, add a quiet line under What's missing: "<n> more papers might help" linking to the Documents page checklist. ink-2, no marker.
- **Empty states** keep their current wording, in ink-2.

## §5. Colour check on this page

Following §8b:

- Missing rows use the todo marker (above).
- Links that lead to more are blue.
- Status words are never blue, and nothing else on this page is coloured.
- The sentence card stays mist with ink text.
- Add this page to the no-hex scan.

## §6. Tiny hive mark on source chips

- Replace `SourceRefIcon` in `apps/web/src/components/ui/source-ref-look.tsx` with a small hive glyph: three or four hexagons in a cluster, drawn as one SVG path, `currentColor`, 10×10 (11px is OK if 10 blurs), `aria-hidden`. The chip text colour is `honey-deep`-ish, so the mark is one colour. The four logo colours stay on the logo only.
- It applies everywhere `SourceRefIcon` is used: report, timeline, findings, overview, tables. Don't add a second icon set.
- Check legibility at 390 and 1440 in ui:shots. The glyph must not raise the chip height.

## §7. Timeline chip "......"

`TimelineEvents` (or the chip it renders) still shows "Savings account stateme......" at 390. The label is cut in code and then again by CSS, or a literal "..." is appended before the CSS ellipsis. Remove any code-side cutting and any appended dots. Use `truncate` with a max width only. Add a test that the chip's text content never contains "..." or "…" written in code.

## §8. Tests and docs

- The tests named in §2–§7, plus ui:shots for overview-parent at 390, 820 and 1440 with gallery data that has missing papers, missing inside, optional papers and differing check/question text. Update the gallery fixture so it shows all of these.
- `docs/HiveForYou-NEXT.md`: an "Active — UI-6 parent overview" entry, what changed, and the §1 findings in two or three sentences.

## Report back

- Branch and commit hashes, pushed.
- §1 findings: what made up the 42 and the 19, and the optional flag (field and editions) or "no flag".
- ui:shots result, the full test count, and any failure outside the four known ones.
