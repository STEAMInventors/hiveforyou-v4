TICKET V7-2c — The goal judgment, a ranking basis, no em dashes, no repeat in the short version

WHAT THIS TICKET ACCOMPLISHES
Maya's report from 03:52 UTC on Dec 4 (revision 13) works: one "Our read" got through, and nothing repeats or goes
missing. Four things remain:
1. The most important judgment never appeared: whether the goal closes the gap to typical readers. The writer
   didn't attempt it, probably because the gap calculations (C8, C9) have no value for Maya. Find out why and
   fix it.
2. The checker rightly rejected "comprehension is the most important thing to ask about". Nothing in the pack
   says how to rank open items. Give the pack a ranking rule, so a priority judgment has a basis.
3. Em dashes survive when their rewrite is rejected (9 flagged, 5 rewritten). Add a deterministic fallback.
4. The short version says the comprehension gap twice.

RULES
Branch v7-2c-goal-judgment (already created). Do NOT commit on main. Domain-agnostic code; IEP words only in
the pack (v0.5.9). Copy pack text VERBATIM. No new environment variables, no migrations. Commit this ticket as
docs/tickets/V7-2c-PROMPT.md.

------------------------------------------------------------------------------------------------
1. Investigate C8 and C9 for Maya
   Load Maya's revision-13 study, from production data read-only or a local copy, and report:
   - the values of calculation:C8 and calculation:C9;
   - if there is no value, which input was missing (the grade, the time of year of the baseline, the time of
     year of the goal date, the norms row) and which facts the study holds for those inputs, with their quotes.
   Then fix the cause in code or in the pack (0.5.9). For example: the calculation can't read a grade written as
   "Grade 2" or "2nd grade", or it can't place a date in the fall, winter or spring window of the norms table.
   Do not invent an input. If the documents don't give it, the calculation stays empty, and the report says
   what's missing.
   Add a test using the facts Maya's study actually holds.

2. Deterministic em-dash fallback (customer audience)
   After the style rewrite, any customer sentence that still contains " — ", "—" or " – " has the dash replaced
   in code:
   - a dash pair around an aside ("X — like Y — Z") becomes commas ("X, like Y, Z");
   - a single dash before a clause becomes ", ".
   Record the count as voice.dashesReplaced. The professional report is unchanged.

3. A ranking basis for priority judgments
   Pack 0.5.9 adds a note (kind "note", same shape as the existing notes) with this exact text:
     id: "note:N10"
     label: "How to rank open items"
     text: "Rank open items in this order. 1) A need the testing found that has no goal or service. 2) The plan's dates have passed. 3) A service or method the evaluator recommended that the plan does not name. 4) How much service, how often or where is not written. 5) A notice, consent or rights paper is not in the file. 6) Other missing papers or details."
   Add "note:N10" to judgmentBasis of report:customer section:whats-missing and section:the-short-answer, and of
   report:professional section:bottom-line and section:points-to-raise.
   In section:whats-missing (customer), replace the appended judgment instruction with:
     " For the single most important item, add one judgment sentence that names it as the most important and
     gives the reason from note:N10's order (for example, that it is a need with no goal). Do not claim
     consequences the facts and basis don't state."

4. No repeat in the short version
   In report:customer section:the-short-answer, append to the templateDescription:
     " The judgment sentence and paragraph 2 must not make the same point; if the judgment names the biggest gap,
     paragraph 2 covers the next most important items instead."

5. Label spacing
   Make sure the "Our read" and "Assessment" labels are separated from the sentence by a space, both in the
   rendered DOM and in copied text: an actual space or a visually hidden ": " after the label. Copying the
   paragraph must give "Our read: The plan…", not "Our readThe plan…".

------------------------------------------------------------------------------------------------
6. Tests
   - The C8 and C9 test from §1.
   - Em dash: "Several papers — like a notice — are missing" becomes "Several papers, like a notice, are
     missing"; "No program is named — ask for it" becomes "No program is named, ask for it". The count is
     recorded. The professional report is untouched.
   - Pack 0.5.9: N10 exists with the exact text; the four judgmentBasis lists include it; the two template
     changes are exact; everything else deep-equals 0.5.8; the edition loads, is in the catalog and is traced.
   - The label text content includes the separator.

Run npm run typecheck, npm run lint, npm test -w apps/web, the contracts tests. Confirm the branch is
v7-2c-goal-judgment. Commit "V7-2c: goal-gap inputs, ranking basis, em-dash fallback, short-version
de-dup, label spacing; pack 0.5.9" and push the branch. Do not merge.

Report: the C8 and C9 findings from §1 in full (values, missing inputs, the quotes), and what you changed.
