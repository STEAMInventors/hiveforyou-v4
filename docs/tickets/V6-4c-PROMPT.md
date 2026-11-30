TICKET V6-4c — Parent report polish after revision 11

WHAT THIS TICKET ACCOMPLISHES
Revision 11 proved the voice works. This ticket removes what still reads like a machine in the parent report:
- the internal counts line;
- the IEP's own wording pasted as table rows in "The help {first name} will get";
- questions run together as one paragraph;
- definitions said twice;
- a quick version with no "what to do first";
- jargon short forms on the document cards.

RULES
Branch v6-4c-report-polish (already created). Do NOT commit on main. Hive Core stays domain-agnostic:
every IEP word lives in the pack (packs/drafts/iep-us-federal/v0.5.6). Copy all pack text in this file
VERBATIM. If a string fails the reading-grade check, report it and leave it unchanged. No environment
variables, no migrations, no Oracle changes. Commit this ticket file as docs/tickets/V6-4c-PROMPT.md.

------------------------------------------------------------------------------------------------
1. No counts line in the customer report
   emptySectionFallback (pack-report-view.ts) prints "N documents reviewed. N documents to ask for.
   N checks not assessed. N checks do not apply." when a narrative section gets no narrative. For the
   customer audience, never render it: an empty narrative section shows its blocks only, or is omitted
   if it has no blocks either. Professional is unchanged.

2. Writer text only where the template asks for it
   A section whose templateDescription does not contain the word "narrative" (case-insensitive) is a
   block-only section:
   - it is not sent to the writer as a section to write;
   - any writer sentences returned under its heading are dropped;
   - this applies to both audiences.
   In Maya's report this removes the duplicate paragraphs in "Words to know" and "Short forms you'll see".

3. Questions as a list
   - In the questions section, render the pack question rows as a numbered list (<ol>), one question per
     item, both audiences.
   - The writer may add at most ONE lead-in sentence, or one framing sentence, before the list. Drop any
     further writer sentences in that section.
   - Keep the existing cap and the de-duplication against the narrative.

4. Document cards: proper name, not the first alias
   On customer cards, "Ask for it by name:" shows the document definition's `label` (for example
   "Prior written notice", "Exclusionary-factors review"), not the first alias. Professional is unchanged.

5. Pack edition iep-us-federal 0.5.6 (copy 0.5.5; publish exactly as 0.5.5 was; assert-packs-traced
   passes; add PACK-0.5.6-CHANGES.md)

5a. report:customer, section "The quick version", templateDescription (replace verbatim):
    "narrative: if check T0 is not SHOWN, start with one sentence that this plan's dates have passed and
    the parent may need the newer one. Then three short paragraphs. 1) What is in place: the decision and
    the main help, in two sentences at most. 2) What to look at: the two or three most important open items
    from question:customer:L1 to question:customer:L3, each in one sentence that says what to ask or ask
    for. 3) What to do first: exactly one sentence that starts with \"Before the meeting,\" and names the
    single most useful step. Include the person's worries (question:Q4) if given. Do not repeat scores,
    minutes or dates that later sections give; point to the section instead. Do not advise a signature."

5b. report:customer, section with heading "The help {first name} will get":
    - blocks: [] (remove spine_table and computed for the customer report only; the professional report
      keeps its tables).
    - templateDescription (replace verbatim):
      "narrative: explain the plan in plain words, one short paragraph each, in this order. 1) The goal:
      where {first name} starts, where the goal says she should be, and by when, using the written numbers.
      2) The help: how much, how often, where and from when, as written; if how often or how long each
      session is not written, say so in one sentence and that it is a good thing to ask. 3) The supports
      in class: each written accommodation and what it helps with. 4) How progress is checked and how
      often the parent hears about it. Never copy the plan's own wording when a plainer word exists. Use
      everyday words for the plan's terms: a probe is a short reading check; connected text is a full
      passage; baseline is where she starts; mastery is what counts as meeting the goal."

5c. persona:customer voice, avoidWords: ADD these entries (keep the existing ones):
    "consecutive", "grade-level connected text", "present-level baseline", "oral-reading-fluency",
    "report periods", "specialized reading instruction", "main educational need"

5d. persona:customer voice, preferPhrases: ADD these entries (keep the existing ones):
    "three short reading checks in a row", "a full passage at her grade level", "where she starts",
    "reading help from a special education teacher", "the thing she needs most help with"

------------------------------------------------------------------------------------------------
6. Tests
   - Customer report never contains "checks not assessed" or "checks do not apply", including when a
     narrative section comes back empty. Professional still shows the fallback.
   - A block-only section is not in the writer payload, and writer sentences returned for it are dropped
     (both audiences).
   - The questions section renders an <ol> with one item per question; at most one writer sentence comes
     before it.
   - Customer document cards show the label in "Ask for it by name"; professional cards are unchanged.
   - Pack 0.5.6: the customer "The help {first name} will get" section has blocks [] and the new template;
     the quick version template equals 5a; the new avoidWords and preferPhrases are present; the
     professional report's sections are unchanged from 0.5.5.
   - Pack 0.5.6 loads, is in the catalog and is traced.

Run npm run typecheck, npm run lint, npm test -w apps/web and the contracts tests. Confirm
`git branch --show-current` is v6-4c-report-polish. Commit
"V6-4c: no counts for parents, block-only sections, questions list, plain help section; pack 0.5.6"
and push the branch. Do not merge. Report files changed, test results, and any string that failed the
reading-grade check (unchanged).
