TICKET V7-3b — Judgments survive when they are right, stop at the record, and carry units

Depends on V7-3 (merged as 3045b40).

WHAT THIS TICKET ACCOMPLISHES
Maya's revision-15 reports dropped five judgments that were correct, printed one factual error, and showed
four rendering faults. The voice records (reports 872085ce…, 608eca1c…) show why:

- The goal judgment died in BOTH reports on guard g. "The target keeps the gap the same rather than closing
  it" and "the gap stays the same size rather than closing" are right (C8 = 8, C9 = 8, label "keeps"). But the
  guard's negation list has no "rather than", so "closing" counted as a second, opposite label.
- Three professional ranking judgments died at the checker (reason h). judgmentBasisEvidence sends a check as
  label + verdict + fact ids only. It never sends the check's finding ("study date Dec 4, 2026 is past the end
  date", "No exclusionary-factors form or section is in the file") and never sends the study date. So the
  checker answered, correctly for what it saw: "The study date is not given."
- Goal analysis said Maya was "8 percentile points below the 50th-percentile benchmark". The gap is 8 words
  correct per minute. C4, C8 and C9 are stored without a unit, so the writer guessed one. The state table
  shows "Gap to typical reader at baseline 8" and "0.6 per week".
- Rendering: the professional Bottom line (paragraphStyle "list") came out as one paragraph; copied text reads
  "Assessment:One" (the space sits inside an inline-flex span and is dropped); em dashes survive in the
  professional report because the dash flag and fallback run for customers only; "What we could and couldn't
  check" sits in the middle of the professional report.

The ticket also sets what a judgment may say (product decision):
- Judge the record and weigh the issues. Never state a legal conclusion (violation, FAPE denied, invalid,
  owed). That call belongs to the professional.
- A paper missing from the file is missing from the FILE, not proof the school never did it. A judgment that
  rests on a missing record must say so in record terms.
- When the person calls the plan new or not yet signed, and the plan in the file has ended, the report opens
  with that mismatch.

No prompt version bump, no planner change, no Oracle rebuild: the new writing rules live in the pack voice and
compile into {{READER_VOICE}}.

RULES
- Branch v7-3b-judgment-evidence (already created). Do NOT commit on main.
- Domain-agnostic code; IEP words only in the pack (packs/drafts/iep-us-federal/v0.6.1).
- Copy pack text VERBATIM.
- No new environment variables, no migrations.
- Commit this ticket as docs/tickets/V7-3b-PROMPT.md.

------------------------------------------------------------------------------------------------
1. Direction guard: negation (packages/contracts/src/pipeline/judgment-guard.ts)
   a. A label word is negated when, within the three words before it, there is:
      - a token from NEGATION_TOKENS or a token ending in n't (unchanged);
      - one of the tokens "without", "nor", "neither";
      - the word pair "rather than" or "instead of" (both words inside the window, adjacent, in that order).
   b. effectiveLabelName is unchanged: a negated closes/widens reads as keeps; a negated keeps matches nothing.
   c. Tests, with the gap-trend rule from pack 0.6.1 and C8 = 8, C9 = 8:
      - PASS "The target keeps the gap the same rather than closing it; raise at the meeting whether the goal is
        ambitious enough to make progress toward grade-level performance." (basis C4, C8, C9, norms table)
      - PASS "At the start of the plan, Maya was about as far behind typical second-grade readers as the goal
        would leave her at the end, so the gap stays the same size rather than closing." (basis C8, C9, N4)
      - PASS "The goal keeps the gap instead of narrowing it."
      - PASS "The goal keeps her behind without closing the gap."
      - FAIL (g) "The goal closes the gap rather than keeping it the same." (closes ≠ keeps)
      - FAIL (g) "The goal closes the gap." (unchanged behaviour)

2. Checker evidence (packages/contracts/src/pipeline/judgment-evidence.ts; write-runner.ts judgmentCheckRows)
   a. A `check` basis item adds:
      - `finding`: the canonical study checklist item's `note` for that check ("" when absent);
      - `question`: the pack check's `question` when present.
      The label stays the pack label (it is the rule in plain words).
   b. A `chain` basis item: every row keeps its label; every link cell that is { missing: true } is sent as
      { missing: "<link label from the pack chain definition>" } instead of a bare flag, so the checker sees
      WHICH link is missing.
   c. Each judgment row sent to the checker carries `studyDate` (ISO): canonical study `studyDate`; else the
      value of the pack's case-scope DAYS_BETWEEN calculation whose end is the study date, if stored; else omit
      the field.
   d. The fallback used when study.checklist is absent passes `note: ""`.
   e. No change to hive-judgment-check/2 or its instruction.
   f. Tests:
      - judgmentBasisEvidence for check:T0 with verdict NOT_SHOWN and note "IEP period Nov 12, 2024 to Nov 11,
        2025; study date Dec 4, 2026 is past the end date." returns finding equal to that note.
      - chain evidence names the missing link label.
      - judgmentCheckRows includes studyDate when the study has one.

3. Units on calculations
   a. Pack schema: a calculation definition may carry an optional `unit` (string, plain words).
   b. Engine (applyReadStudyCalculations / domain-pack-rules): when a COMPUTED result has an empty
      computedUnit, store the definition's `unit`. A non-empty computedUnit from the inputs (QUANTITY/MONEY)
      wins. "date" and "calendar days" are unchanged.
   c. Every place a computed value is shown (computed block, state table "Gain needed per week", "Gap to typical
      reader…", chips, the writer payload's computed rows, the checker's calculation evidence) shows
      "<value> <unit>" when the unit is non-empty. Example: "8 words correct per minute", "0.6 words correct per
      minute per week".
   d. Unit check after the style pass (domain-agnostic): for every stored calculation with a unit and a
      non-empty `wrongUnits` list (pack field, see 6c), a sentence in any narrative section that contains that
      calculation's value as a digit sequence followed within three words by one of its wrongUnits is flagged
      "unit" and sent through the existing rewrite with this instruction appended:
      "State <label> in <unit>. It is not measured in <wrongUnits joined with ' or '>."
      If the sentence still matches after the rewrite, drop it and count it in voice.unitDropped.
      Test: "Maya was 8 percentile points below the 50th-percentile benchmark" is flagged for C8 = 8;
      "Maya was 8 words correct per minute below the 50th-percentile reader" is not.

4. Record, not school (guard i)
   a. Persona voice gains an optional list `recordPhrases` (writer-voice.ts allowed keys, cleanedList).
   b. A judgment whose basis includes a `check:` with verdict NOT_SHOWN or PARTLY_SHOWN, or a `chain:` whose
      stored rows contain a missing link, must contain at least one recordPhrase of the report's persona
      (case-insensitive, word-boundary match). If the persona has no recordPhrases, skip the rule.
   c. Order: flag such a sentence "record" in the style pass and rewrite it with this instruction appended:
      "Say the paper is not in the record provided, not that it was never done, and keep the view."
      After the rewrite, the guard re-runs as today; a judgment that still lacks a recordPhrase is dropped with
      reason "i" (add "i" to JudgmentDropReason and the voice record).
   d. Tests:
      - DROP (i) after a failed rewrite: "Without these records, the eligibility documentation is incomplete
        for the SLD category." (basis check:S3 PARTLY_SHOWN, chain:CH1 with a missing link)
      - KEEP: "The file does not show the SLD findings the regulation requires; if the district cannot produce
        them, this is the strongest procedural point." (same basis)
      - Not checked: a judgment with basis calculation:C8, calculation:C9 only.

5. Rendering and polish
   a. paragraphStyle "list": each sentence of a paragraph is its own <li>. A judgment sentence keeps its label
      on its own item. "numbered" and "plain" are unchanged.
   b. JudgmentLabel renders "Our read:" / "Assessment:" inside the styled span and a plain " " text node AFTER
      the span, so copied text reads "Assessment: One…". Update the styles test to assert the label text is
      "Assessment:" and the paragraph text contains "Assessment: The goal keeps the gap the same."
   c. Dashes in BOTH audiences: sentenceHasReportDash flags "dash" for professional as well; the
      DASH_REWRITE_INSTRUCTION is appended for both; replaceRemainingReportDashes runs for both.
      Keep an unspaced en dash between two words or numbers ("SLD–Reading", "2024–2025"): it is not a report
      dash. Add tests for both cases in the professional audience.

6. Pack edition iep-us-federal 0.6.1 (copy 0.6.0; publish exactly as before; PACK-0.6.1-CHANGES.md)

6a. persona:professional voice
    - avoidWords: append, in this order:
      "violation", "violated", "violates", "denied FAPE", "denial of FAPE", "noncompliant", "non-compliant",
      "unlawful", "illegal", "invalid", "entitled to", "owed", "compensatory"
    - recordPhrases (new):
      ["not in the record provided", "in the record provided", "the record", "in the file", "the file",
       "in what was provided"]
    - guidance (currently empty) becomes:
      [
      "Judge the record and weigh the issues the way a senior colleague would: which point is strongest, which matters most, and what would settle it. Never state a legal conclusion. Do not say a law was violated, that FAPE was denied, that a decision is invalid, or what the family is owed. That call belongs to the reader.",
      "A paper that is not in the file is missing from the file, not proven never done. Say it is not in the record provided and, where it matters, what follows if the district cannot produce it.",
      "Give every calculated number its unit as the computed values state it. A gap to typical readers is in words correct per minute, never in percentile points."
      ]

6b. persona:customer voice
    - recordPhrases (new):
      ["in the papers you shared", "in what you shared", "in these papers", "in the file", "not in the papers"]
    - guidance: append at the end, verbatim:
      "A paper that is not in what the parent shared may simply not have been handed over yet. Say it is not in the papers you shared, and suggest asking for it. Never say the school failed to do it."
      "Give every calculated number its unit as the computed values state it. A gap to typical readers is in words read correctly per minute, never in percentile points."

6c. Calculations
    - calculation:C4: "unit": "words correct per minute per week"
    - calculation:C8: "unit": "words correct per minute", "wrongUnits": ["percentile", "percent", "%"]
    - calculation:C9: "unit": "words correct per minute", "wrongUnits": ["percentile", "percent", "%"]

6d. report:professional, section:bottom-line templateDescription becomes:
    "narrative: if check T0 is not SHOWN and the request calls the plan new, proposed, a draft, or not yet signed, the first item says that the plan in the file is dated with its written date, that its dates ended on the written end date, and that the reader should confirm which plan the family is being asked to sign. Otherwise, if check T0 is not SHOWN, the first item states it with the dates. Then the four most important findings, ranked by note:N10, one sentence each, naming the record each rests on. Then one assessment sentence: the single most important issue and why, from note:N10's order. Then one assessment sentence on the overall state of the file. Judge the record, not the school, and make no legal conclusions."
    (judgmentBasis, heading, blocks, paragraphStyle unchanged.)

6e. report:customer, section:the-short-answer templateDescription: replace the first sentence
    "narrative: if check T0 is not SHOWN, start with one sentence that this plan's dates have passed and the parent may need the newer one."
    with
    "narrative: if check T0 is not SHOWN and the request calls the plan new, proposed, a draft, or not yet signed, start with one gentle sentence that the plan in the papers you shared is dated with its written date and its dates ended on the written end date, so it is worth checking this is the plan you are being asked to sign. Otherwise, if check T0 is not SHOWN, start with one sentence that this plan's dates have passed and the parent may need the newer one."
    The rest of the template is unchanged.

6f. report:professional section order: move section:coverage-and-caveats to sit after
    section:document-requests and before section:abbreviations. All other sections keep their order.

6g. Everything else deep-equals 0.6.0.

------------------------------------------------------------------------------------------------
7. Tests (in addition to those above)
   - Pack 0.6.1: 6a–6f exactly; everything else deep-equals 0.6.0; the catalog publishes 0.6.1.
   - writer-voice compiles recordPhrases into nothing user-visible ({{READER_VOICE}} shows guidance as before;
     recordPhrases are guard data only) and accepts the new key.
   - A rendered professional report: Bottom line has one <li> per sentence; no " — " anywhere; "SLD–Reading"
     kept; coverage-and-caveats is the second-to-last section; computed values show their units.
   - Engine: Maya fixture stores C8 = 8 with unit "words correct per minute" and C4 with
     "words correct per minute per week".

Run npm run typecheck, npm run lint, npm test -w apps/web and the contracts tests. Confirm the branch is
v7-3b-judgment-evidence. Commit "V7-3b: judgments keep negation, checker sees findings, units, record-not-school;
pack 0.6.1" and push the branch. Do not merge.
