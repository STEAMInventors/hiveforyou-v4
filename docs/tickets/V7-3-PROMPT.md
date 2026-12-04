TICKET V7-3 — The professional report reads like a senior advocate's memo, with ranked judgment

Depends on V7-3a (study calculations) being merged first.

WHAT THIS TICKET ACCOMPLISHES
Maya's revision-14 professional report has the right substance. But it reads like a checklist dump:
- a nine-sentence "main points" paragraph;
- issues in no stated order;
- a meeting plan that repeats rule text verbatim;
- 22 document requests, including revocation of consent;
- an internal code (GOAL_READING_FLUENCY), ISO dates, and "v1" as the pack edition;
- the goal's ambition left as "a professional review", even though the pack has the norms to assess it.

After this ticket the professional report reads like a memo from a senior advocate to a colleague:
- a ranked bottom line with an overall assessment;
- issues numbered by weight. Each states the finding, what the record lacks against which standard, an
  "Assessment" of its weight, and the specific ask;
- a goal analysis that states the gap to typical readers and judges it;
- an ordered meeting agenda;
- a short, prioritized list of records to request.

It also carries three parent-report fixes from revision 14.

RULES
- Branch v7-3-pro-judgment (already created). Do NOT commit on main.
- Domain-agnostic code; IEP words only in the pack (packs/drafts/iep-us-federal/v0.6.0).
- Copy pack text VERBATIM.
- No new environment variables, no migrations.
- Commit this ticket as docs/tickets/V7-3-PROMPT.md.

------------------------------------------------------------------------------------------------
1. Code fixes (both audiences unless stated)
   a. Internal ids never reach the reader. In every table cell and narrative, a token that matches
      /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/ (such as GOAL_READING_FLUENCY) is replaced with the pack label of
      that definition when one exists. Otherwise the token is dropped. Add a test.
   b. Dates in tables and chips render like the narrative ("Nov 12, 2024"), never as ISO dates.
   c. "Reviewed with … (vN)" shows the pack edition from the canonical study's pack-version note (for
      example "0.6.0"), not the legacy packRef.version.
   d. Abbreviation haystack: fact quotes and values, plus the writer's narrative sentences only. Never
      checklist rule text, authority text or pack definitions. This stops "AT" and "ID" appearing because a
      rule mentions them.
   e. Professional document list: apply customerRequest.mode "never" (hide), and sort like the customer list
      (mentioned first, then priority, then pack order). Show the first 10. Put the rest in a closed
      <details> "More records (N)". The cards keep their rule text and authority.
   f. Label spacing: the hidden ": " after "Our read" and "Assessment" becomes a visible separator,
      "Our read: " and "Assessment: " (colon and space, styled with the label).
   g. Calculation tags accept written dates (calculation-fields.ts, parseTaggedValue). A DATE tag is valid when
      the quote contains the date in any of these forms, all normalised to the same ISO date:
      - 2024-10-18;
      - 10/18/2024, 10/18/24 or 10-18-2024 (US month/day order);
      - October 18, 2024, Oct 18, 2024, Oct. 18, 2024, 18 October 2024;
      - October 2024, only for a field whose label says month precision. Otherwise reject.
      Reject an impossible date. Never guess a missing year.
      Add tests for each form, and a test that "10/18/2024" in a quote lets C8 compute for the Maya
      fixture.

2. Writer prompt v6 (hive-write/6; keep v5 to v2 accepted; planner allowlist + test). Copy v5 and add:
   - Preferred phrases are wording, not facts. Use one only when the cited facts say the same thing.
   - Never give a number the documents don't give, even inside an example or a hypothetical ("for example,
     30 minutes a day"). Describe the missing number in words instead.
   - In sections with paragraphStyle "numbered" or "list", each item opens with its point. Never repeat a
     check's label or its rule text word for word; say it in the reader's terms and cite the check.
   Bump the engine marker.

3. Pack edition iep-us-federal 0.6.0 (copy 0.5.9; publish exactly as before; PACK-0.6.0-CHANGES.md)

3a. persona:customer voice, preferPhrases: replace "reading help from a special education teacher" with
    "reading help in a special education room". No other voice change.

3b. report:professional sections, in this order. Sections not listed are unchanged and keep their place
    after the ones below.

    1) section:bottom-line
       heading "Bottom line", blocks [], paragraphStyle "list",
       judgmentBasis ["note:N10", "chain:CH1", "chain:CH2", "chain:CH3", "calculation:C8", "calculation:C9", "check:T0", "check:G1", "check:S3", "check:S4"]
       templateDescription:
       "narrative: if check T0 is not SHOWN, the first item states it with the dates. Then the four most
       important findings, ranked by note:N10, one sentence each, naming the record each rests on. Then one
       assessment sentence: the single most important issue and why, from note:N10's order. Then one
       assessment sentence on the overall state of the file. No legal conclusions."

    2) section:points-to-raise
       heading "Issues, ranked", blocks [], paragraphStyle "numbered",
       judgmentBasis ["note:N10", "chain:CH1", "chain:CH2", "chain:CH3", "check:G1", "check:S3", "check:S4", "check:T0", "calculation:C8", "calculation:C9"]
       templateDescription:
       "narrative: every open issue, ranked by note:N10, most important first, at most eight, one paragraph
       each. Each paragraph: the finding and the record it rests on; what the record lacks, naming the check
       and its authority in plain terms; one assessment sentence on its weight against the other issues; and
       the specific written request or meeting ask that would resolve it. Keep documented, inferred and not
       in the record provided clearly apart. No legal conclusions."

    3) section:goal-analysis
       heading "Goal analysis", blocks ["spine_table", "computed"], paragraphStyle "plain",
       judgmentBasis ["calculation:C4", "calculation:C8", "calculation:C9", "referenceTable:oral-reading-fluency-norms", "note:N4"]
       templateDescription:
       "block spine_table (goals) + block computed (C4, C8, C9) (question:professional:L5). narrative: for each
       goal, the written baseline, target, measurement, mastery rule and date (check:G2). If calculation:C8 and
       calculation:C9 have values, state the gap to the 50th percentile at the baseline and at the goal date,
       in words correct per minute with the grade and season used, and the planned gain per week
       (calculation:C4). Then one assessment sentence on whether the target closes, keeps or widens that gap,
       and what that means for how ambitious the goal is, as a point for the professional to raise. If either
       value is missing, say which input is not in the record and make no assessment. check:G2a is a review
       heuristic, not a federal requirement."

    4) section:alignment
       heading "Alignment: evaluation to IEP" (blocks, template, judgmentBasis unchanged)

    5) section:services-against-recommendations
       heading "Evaluation recommendations vs the IEP" (rest unchanged)

    6) section:meeting-agenda
       heading "Meeting agenda", blocks [], paragraphStyle "numbered",
       judgmentBasis ["note:N10"]
       templateDescription:
       "narrative: an ordered agenda for the next meeting, most important first by note:N10, at most eight
       items, one paragraph each: what to raise, the record behind it, and the exact written request. Then
       one paragraph of two to four sentences the family can use in a parent-concerns letter. Never repeat a
       check label or rule text word for word."

    7) section:coverage-and-caveats
       blocks ["unanswered"] (moved here from the bottom line; the template is unchanged).

------------------------------------------------------------------------------------------------
4. Tests
   - a–f as above. A rendered professional report has no UPPER_SNAKE tokens and no ISO dates, shows
     "0.6.0", has no "Revocation of consent" card, and shows at most 10 cards before "More records".
   - v6 is accepted by the planner and passes the domain-word lint.
   - Pack 0.6.0: the professional sections, headings, styles and judgmentBasis are exactly as in 3b; the
     customer preferPhrase change is in; everything else deep-equals 0.5.9.
   - With V7-3a's calculations for Maya (C8 = 8, C9 = 8, C4 present): the goal-analysis judgment basis passes
     guard c, and the direction label is "keeps".

Run npm run typecheck, npm run lint, npm test -w apps/web, the contracts tests and
`python -m pytest infra/oracle/test_v4_planner.py -q`. Confirm the branch is v7-3-pro-judgment. Commit
"V7-3: professional memo with ranked issues and assessments; write v6; pack 0.6.0" and push the branch.
Do not merge.
