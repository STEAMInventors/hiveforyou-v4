# UI-7 — Parent Overview rebuilt to the prototype

Branch: create `ui-7-parent-overview` from main (after the UI-6 merge). Never work on main, never merge. No migration, no prompt change, no Oracle change. Hive Core stays domain-agnostic: every IEP word comes from pack or study data.

**What this accomplishes:** The UI-6 parent Overview is honest but confusing. It says "19 papers we'd expect aren't here yet" three times without naming a paper, says "Nothing needed from you" right under that, and never says what we found. This ticket rebuilds the parent Overview to match a prototype Claude drew:

1. A "What we found" lead taken from the parent report.
2. A tally line.
3. The three most important papers to ask for, by name, with why each matters and who has it.
4. A single line for papers the parent may have at home.
5. The questions, unchanged.
6. One invite row in place of the empty Messages and "What we need from you" blocks.

## The prototype is the spec

**`docs/prototypes/parent-overview-v1.html`** (committed with this ticket). Open it in a browser.

- **Match it exactly:** order, spacing, font sizes and weights, colours, borders, radius, wording patterns, and the phone layout (390 × 844 frame) with the sticky action bar. Don't invent UI, don't add elements, and don't restyle anything. If something in the prototype can't be built as drawn, stop and say so in the report. Don't substitute your own design.
- The numbered notes at the bottom of the prototype are the data rules. They're part of this ticket.
- Use the existing tokens and components (SectionHead, StatusDot todo, SourceRef with the hive mark, buttons). The prototype's CSS values map 1:1 onto tokens in globals.css. Where a value has no token, use the prototype value through an existing utility, not a new hex.

## Data, in short (full rules in the prototype notes)

1. **Lead:** one or two sentences, as written, from the customer report's opening section, with their source chips. Skip `framing` and `general` sentences. Fallback, the only fixed sentence: "We read your papers. Here's what to ask for next." Tell me in the report which block or section you read and whether Maya's hive has one.
2. **Tally:** "<n> papers read · <a> papers to ask <holder> for · <h> you may have at home". Parts at 0 are dropped.
3. **Papers to ask for:**
   - `parentGaps.papersToCome`, sorted by `customerRequest.priority` then pack order. Show 3.
   - Each row: title = `plainLabel`, second line = `why`, right side = `holder`.
   - Then an "<n> more to ask for" link.
   - Never collapse into a count row.
4. **At home:** `mightHelp` as one bordered line. Mode `never` is never shown.
5. **Questions:** as UI-6.
6. **Invite row:**
   - With no professional, it replaces the Messages and "What we need from you" blocks.
   - With a professional, it becomes "Messages with <first name>".
   - Open professional requests show as a to-do block above the columns, only when there's at least one.
   - Delete every "Nothing needed from you" string.
7. **Older editions:** Maya's study has no `customerRequest`. That's why it still says 19. For mode, priority, why and holder only, fall back to the newest published edition of the same pack, matching the document by id (alias or title only if the id is missing). Report which edition supplied the metadata for the gallery fixture and for a 0.5.x fixture.

Reading state and the empty state (no papers yet) stay as they are today.

## Gallery and checks

- Replace the gallery parent overview fixture with the prototype's data: Maya's Hive 11/05, the same three papers, 11 more, 3 at home, the same 3 of 7 questions, no professional.
- Add a second gallery state with a professional and one open request.
- `ui:shots` for both states at 390, 820 and 1440.
- Add a ui:shots check that "Nothing needed from you" doesn't appear on any page.

## Tests: only what this ticket touches

While working and before pushing, run only the test files for code you changed, plus new tests for:

- priority sort;
- holder in the tally;
- the edition fallback;
- the lead fallback;
- the invite row replacing the empty blocks.

Then `npm run build` and `npm run ui:shots`. **Don't run the full suite.**

## Report back

- Branch and commit hash, pushed.
- Which report section the lead comes from, and what Maya's real hive would show.
- The edition fallback result.
- The ui:shots result.
- Anything in the prototype you couldn't build as drawn.
