TICKET V7-2 — "Our read": grounded judgment in both reports, plus fixes from revision 12

WHAT THIS TICKET ACCOMPLISHES
- Reports can now say what an experienced advocate thinks, not only what the documents say. Examples:
  • "The goal would leave Maya about as far behind as she is now."
  • "The missing comprehension goal matters most."
- A judgment must rest on two things: facts from this case, and a basis the pack provides (a benchmark,
  calculation, check or chain). Code rejects any judgment that lacks either, or that strays into legal
  verdicts, predictions or signing advice.
- Readers always see which sentences are judgment: an "Our read" label.

It also fixes four things from Maya's revision 12:
- notes shown in the wrong section;
- a repeated sentence;
- generic pack questions (the writer now writes them about the case);
- a short version without its closing step.

RULES
- Branch v7-2-our-read (already created). Do NOT commit on main.
- Hive Core stays domain-agnostic. Every IEP word lives in the pack (packs/drafts/iep-us-federal/v0.5.8).
- Copy all pack text in this file VERBATIM. Report any parent-facing string over grade 8 and leave it unchanged.
- No new environment variables and no migrations.
- Commit this ticket as docs/tickets/V7-2-PROMPT.md.

------------------------------------------------------------------------------------------------
1. Pack contract: judgment basis per section (generic, both audiences)
   Add an optional "judgmentBasis": string[] to report sections. It lists the pack definition ids that a
   judgment in that section may rest on: calculation:, check:, chain:, note: or referenceTable: ids.
   - Validate at compile time: every id exists in the pack.
   - Carry it through the legacy adapter into the writer input and the view.
   - A section without judgmentBasis allows no judgments.

2. Judgment sentences
   - Writer output: a sentence may have "kind": "judgment", with "factIds" (at least one) and a new "basis":
     string[] (at least one id).
   - Code guard after the writer returns (write-runner, both audiences). Drop a judgment when ANY of these is
     true:
     a. its section has no judgmentBasis, or a basis id is not in that section's judgmentBasis;
     b. it has no factIds, or a factId is not a verified fact of this study;
     c. a basis id has no result in this study: a calculation with no computed value, a check with no verdict,
        or a chain with no rows (notes and reference tables always count as present);
     d. it contains a core judgment-forbidden phrase (case-insensitive, whole words): "illegal", "unlawful",
        "violation", "violates", "non-compliant", "noncompliant", "lawsuit", "sue", "guarantee", "guaranteed",
        "definitely will", "will refuse", "will deny", "should sign", "should not sign", "don't sign",
        "do not sign";
     e. it is beyond the caps: customer 2 per section and 6 per report; professional 3 per section and
        10 per report.
   f. Numbers: drop a judgment that contains any number (compare digit sequences, ignoring commas and a
      trailing %) that does not appear in its cited facts' quote or value, or in the computed value of a
      calculation in its basis.
   g. Direction rules (from the pack, §7c): when a judgment's basis contains every id of a pack judgment
      rule, code computes the rule's value from the study's calculation results and picks the matching
      label. Drop the judgment if it contains none of that label's words, or contains any word of the rule's
      other labels (case-insensitive, whole words). If the rule cannot be computed (a missing value), drop
      every judgment that cites all of its basis ids.
   h. Verification call: after a–g, send all remaining judgments of the report in ONE planner call, as a new
      task "judgment_check" with a new prompt "hive-judgment-check/1"
      (prompts/hive-judgment-check/HiveForYou-JudgmentCheck-v1.md, domain-blind). In TASK_MODEL_ALIASES, map
      "judgment_check" to "harvester" in code; do not add an environment variable. Input per judgment: its text, the quote and value of each
      cited fact, and the label, description and computed value of each basis. Instruction: "For each
      sentence, answer SUPPORTED only if the view follows from these facts and this basis alone, with no
      outside knowledge and no number or claim they do not contain. Otherwise answer NOT_SUPPORTED or
      UNSURE." Output: [{ index, verdict, reason }]. Keep only SUPPORTED. If the call fails or times out,
      drop all judgments in the report (fail closed) and record it. Add "hive-judgment-check/1" to the
      planner's accepted prompts (its own task "judgment_check" mapped to harvester, max output 2000 tokens,
      timeout 90 s) and to test_v4_planner.py.
   - Judgments go through the same style check, rewrite and reading grade as other sentences. A rewrite must
     keep the same factIds and the same basis, and is checked again by f and g; rewritten judgments are not
     sent to a second verification call. If a rewrite changes the view, drop it.
   - Record counts on the write run: judgmentKept, judgmentDropped, with the reason per dropped judgment
     (a–h).
   - Rendering:
     • Customer: a small "Our read" label before the sentence, always visible, even with sources OFF.
     • Professional: the label "Assessment".
     • With sources ON, the paragraph chips also show each basis as a chip with the pack definition's label
       (for example "Oral reading fluency norms"), which is not a document link.
     • Print and PDF show the label.

3. Writer prompt v5 (prompts/hive-write/HiveForYou-Write-v5.md, prompt id "hive-write/5")
   Copy v4 and keep every rule. Add, in domain-blind words:
   - A judgment is the writer's own read, like an experienced professional's. Write one sentence that states
     the view and its reason. Use only the facts it cites and the basis it names. Never go beyond what the
     basis supports.
   - Allowed: weighing what matters most; whether a target closes or keeps a gap measured by a benchmark;
     whether something recommended was carried into the plan; whether a goal can be measured as written.
   - Not allowed: legal verdicts; predicting what anyone will do or decide; telling the reader to sign or
     refuse; judging people's motives.
   - Use "likely" only for an inference about the future. Don't hedge a judgment that the cited numbers settle.
   - Use judgments only in sections that list a judgment basis, and only where the instruction asks for one.
     It is fine to make none.
   Pack writes use hive-write/5. Versions 4, 3 and 2 stay accepted. Bump the study engine marker so existing
   studies show ENGINE_UPDATED.
   infra/oracle/v4_planner.py: accept "hive-write/5" for write (keep v4, v3 and v2). Update test_v4_planner.py.

4. Fix: notes per section
   The general_notes block renders only the notes whose ids ("note:N1" and so on) appear in that section's
   templateDescription. If none are named, render all of them (today's behaviour). This applies to both
   audiences.

5. Fix: no repeated sentences
   After the writer returns, drop a sentence whose normalised text (lower case, collapsed spaces, straight
   quotes, no trailing period) equals an earlier sentence in the same report. Count it as dropped on the write
   run.

6. Fix: questions written by the writer (customer)
   - Writer input: for a section whose templateDescription contains "question menu", include the rows that
     the questions block would render as "questionMenu": [{ id, text }].
   - The section has no questions block (§7), so the questions come from the writer. Keep the existing cap of
     one lead-in sentence ONLY for sections that still have a questions block.

------------------------------------------------------------------------------------------------
7. Pack edition iep-us-federal 0.5.8
   Copy 0.5.7 and publish exactly as 0.5.7 was (catalog, trace glob; assert-packs-traced passes). Add
   PACK-0.5.8-CHANGES.md.

7a. report:customer changes (all other sections stay exactly as in 0.5.7):

    section:the-short-answer
    - judgmentBasis: ["chain:CH2", "calculation:C8", "calculation:C9", "check:T0", "check:G1"]
    - templateDescription: replace the whole text with:
      "narrative: if check T0 is not SHOWN, start with one sentence that this plan's dates have passed and the
      parent may need the newer one. Then three short paragraphs. 1) What was decided and the main help, in two
      sentences at most, then one judgment sentence with our overall read: what the plan does well and its
      biggest gap. 2) The two or three most important things to look at, one sentence each
      (question:customer:L1 to question:customer:L3). 3) The last sentence of the section starts with
      \"Before the meeting,\" and names the single most useful step. Include the person's worries
      (question:Q4) if given. Do not repeat numbers that later sections give. Do not advise a signature."

    section:what-first-name-will-get
    - judgmentBasis: ["calculation:C4", "calculation:C8", "calculation:C9", "referenceTable:oral-reading-fluency-norms", "note:N4"]
    - templateDescription: keep the 0.5.7 text and append:
      " After the goal paragraph, if calculation:C8 and calculation:C9 both have values, add one judgment
      sentence on whether the goal would close the gap to typical readers, keep it the same, or widen it,
      using those values. If either has no value, make no judgment about the goal."

    section:whats-missing
    - judgmentBasis: ["chain:CH1", "chain:CH2", "chain:CH3", "check:G1", "check:S3", "check:S4", "check:T0", "calculation:C8", "calculation:C9"]
    - templateDescription: keep the 0.5.7 text and append:
      " For the single most important item only, add one judgment sentence saying why it matters most."

    section:before-the-meeting: unchanged (its notes are now only note:N6 because of §4).

    section:questions-to-ask-before-you-sign
    - blocks: [] ; paragraphStyle "numbered"
    - templateDescription: replace with:
      "narrative: five to seven questions the parent can ask at the meeting, most important first, one
      paragraph each, written the way she would say them out loud and naming the specific thing in this case
      (for example the goal, the program, the schedule or the missing paper). Each question cites the facts it
      is about. Use the question menu for topics, not wording. Do not advise a signature."

    section:before-you-sign: unchanged (its notes are now only N1, N2 and N3 because of §4).

7b. report:professional changes (all other sections stay exactly as in 0.5.7):

    section:bottom-line
    - judgmentBasis: ["chain:CH1", "chain:CH2", "chain:CH3", "calculation:C8", "calculation:C9", "check:T0", "check:G1", "check:S3", "check:S4"]
    - templateDescription: keep the 0.5.7 text and append:
      " End with one assessment sentence: the case's single most important issue and why."

    section:points-to-raise
    - judgmentBasis: ["chain:CH1", "chain:CH2", "chain:CH3", "check:G1", "check:S3", "check:S4", "calculation:C8", "calculation:C9"]
    - templateDescription: keep the 0.5.7 text and append:
      " After each issue, at most one assessment sentence on its weight relative to the others."

    section:goal-analysis
    - judgmentBasis: ["calculation:C4", "calculation:C8", "calculation:C9", "referenceTable:oral-reading-fluency-norms", "note:N4"]
    - templateDescription: keep the 0.5.7 text and append:
      " narrative: for each goal with C8 and C9 values, one assessment sentence on whether the target closes,
      keeps or widens the gap to the benchmark, and whether the goal is measurable as written."

    section:services-against-recommendations
    - judgmentBasis: ["chain:CH3", "check:S3", "check:S4", "calculation:C5"]
    - templateDescription: keep the 0.5.7 text and append:
      " One assessment sentence on how far the planned service carries the evaluator's recommendations."

7c. Pack contract + content: judgment rules
    Add an optional top-level pack definition kind "judgmentRule" (generic contract):
      { "id": string, "kind": "judgmentRule", "label": string, "basis": string[] (calculation ids),
        "compute": "DIFFERENCE(a, b)" using the basis ids in order,
        "labels": [ { "name": string, "min"?: number, "max"?: number, "words": string[] } ] }
    A label matches when min <= value < max (an absent bound means open). Validate that the labels don't
    overlap and that the words are non-empty. Carry the rules to the write runner.

    Add to pack 0.5.8 (verbatim):
    {
      "id": "judgmentRule:gap-trend",
      "kind": "judgmentRule",
      "label": "Does the goal close the gap to typical readers?",
      "basis": ["calculation:C9", "calculation:C8"],
      "compute": "DIFFERENCE(calculation:C9, calculation:C8)",
      "labels": [
        { "name": "closes", "max": -3, "words": ["close", "closes", "closing", "narrow", "narrows", "catch up", "smaller"] },
        { "name": "keeps", "min": -3, "max": 3, "words": ["same", "keep", "keeps", "as far behind", "no closer", "unchanged"] },
        { "name": "widens", "min": 3, "words": ["widen", "widens", "wider", "further behind", "fall further"] }
      ]
    }
    (C8 is the gap to typical readers at the baseline and C9 the gap at the goal date, in words correct per
    minute. A positive difference means the gap grows.)

------------------------------------------------------------------------------------------------
8. Tests
   - Contract: judgmentBasis validates (unknown id rejected) and carries through.
   - Guard: a judgment is kept with valid facts and basis. It is dropped for each of a–h. The reasons are
     recorded. A rewrite that changes basis or factIds is rejected.
   - Numbers: "75" passes when a cited fact contains 75. "30 minutes a day" is dropped when no fact or computed
     value has 30.
   - Direction: with C8 = 8 and C9 = 8, "keeps the gap the same" is kept and "closes the gap" is dropped. With
     C9 missing, every judgment citing C8 and C9 is dropped.
   - Verification: a mocked NOT_SUPPORTED or UNSURE drops the judgment, and SUPPORTED keeps it. A failed or
     timed-out call drops all judgments, and the write still succeeds without them.
   - Rendering: "Our read" (customer) and "Assessment" (professional) labels show with sources OFF and ON; basis
     chips show only with sources ON; print shows the labels.
   - Notes: a section naming note:N6 renders only N6; a section naming N1–N3 renders only those; a section naming
     none renders all.
   - Duplicates: an exact repeat (after normalising) is dropped and counted.
   - Questions: the customer questions section is narrative, numbered, receives the questionMenu, and has no
     one-sentence cap.
   - Planner accepts hive-write/5; v5 passes the domain-word lint.
   - Pack 0.5.8: the changed sections equal §7a and §7b; every other section deep-equals 0.5.7; the persona
     voices are unchanged; the edition loads, is in the catalog and is traced.

Run npm run typecheck, npm run lint, npm test -w apps/web, the contracts tests and
`python -m pytest infra/oracle/test_v4_planner.py -q`. Confirm `git branch --show-current` is v7-2-our-read.
Commit "V7-2: Our read judgments with pack basis, notes per section, no repeats, written questions; write v5;
pack 0.5.8" and push the branch. Do not merge.

Report: files changed, test results, and any parent-facing string over grade 8 (unchanged).
