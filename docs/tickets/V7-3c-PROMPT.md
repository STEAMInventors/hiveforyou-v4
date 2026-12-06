TICKET V7-3c — Ranking is computed, the request is read by code, and the record rule stops over-dropping

Depends on V7-3b (merged as ea2585e).

WHAT THIS TICKET ACCOMPLISHES
Maya's revision-16 reports are much better, but the voice records (reports 5e519db8…, bce9f7c9…) show
three remaining faults:

1. Rule i (record, not school) drops good judgments. Seven of the nine drops are reason i, for example:
   - "Confirm which plan the family is being asked to sign before doing anything else." (basis check:T0)
   - "This is the strongest programming gap because the need is documented in two places and the plan does
     not address it." (basis check:G1, chain:CH2)
   - Parent: "The reading goal has clear numbers and a way to measure it, which is a strong start. But the
     testing also found that understanding what she reads is hard, and the plan doesn't have a goal for that
     yet."
   None of these is about a missing PAPER. T0 is open because the dates passed; G1 because the plan lacks a
   goal. Rule i fires on every NOT_SHOWN/PARTLY_SHOWN check, which is too wide.
2. The ranking ignores note:N10. N10 puts "a need with no goal" first; the professional report ranked the SLD
   paperwork above the comprehension need, and the checker rightly rejected the writer's ranking sentence
   ("the ranking puts a need with no goal first, with other missing papers last"). The model cannot be relied
   on to apply a ranking rule written as text.
3. The writer could not cite the checks it was talking about: the SLD checks (E3–E9) are not in any section's
   judgmentBasis, so it cited S3 or G1 instead and the checker rejected the mismatch.

After this ticket:
- Code computes the ranked list of open issues from the study (pack-declared groups and ranks), gives it to
  the writer as an issue menu, and REORDERS tagged paragraphs into that order. Judgments may cite an issue,
  and the checker sees that issue's checks, findings, missing papers and rank.
- Code reads the person's request for pack-declared signals (here: "the plan is new or not yet signed") and
  passes the ones present to the writer; templates key off the signal, not off the writer noticing it.
- Rule i applies only to a judgment that states an absence AND rests on a check that a missing document
  would settle.

RULES
- Branch v7-3c-computed-ranking (already created). Do NOT commit on main.
- Domain-agnostic code; IEP words only in the pack (packs/drafts/iep-us-federal/v0.6.2) and the prompt's
  examples must stay domain-neutral.
- Copy pack text VERBATIM.
- No new environment variables, no migrations.
- Commit this ticket as docs/tickets/V7-3c-PROMPT.md.

------------------------------------------------------------------------------------------------
1. Rule i, narrowed (judgment-guard.ts, write-runner.ts)
   A judgment needs a record phrase only when BOTH hold:
   a. its basis includes a check (directly, or through a rankGroup basis, see 3e) whose id appears in
      `settlesCheckIds` of a canonical study gap of kind REQUESTABLE_DOCUMENT; and
   b. its text states an absence: it contains a NEGATION_TOKENS token, a token ending in n't, or one of
      "missing", "absent", "without", "lacks", "lacking", "none" (whole word, case-insensitive).
   Everything else about rule i (flag "record" → one rewrite → drop with "i") is unchanged.
   JudgmentGuardInput gets `documentSettledCheckIds: readonly string[]` built from the study gaps.
   Tests (use the texts above verbatim):
   - KEEP "Confirm which plan the family is being asked to sign before doing anything else." (no absence words)
   - KEEP "This is the strongest programming gap because the need is documented in two places and the plan
     does not address it." when check:G1 is not in any REQUESTABLE_DOCUMENT gap's settlesCheckIds.
   - KEEP the parent sentence above under the same condition.
   - DROP (i, after a failed rewrite) "Without these records, the eligibility documentation is incomplete."
     with basis check:E4, where a REQUESTABLE_DOCUMENT gap settles check:E4.
   - KEEP "The file does not show the exclusionary-factors review; if the district cannot produce it, this is
     the strongest procedural point." with the same basis.

2. Request signals (contracts + write-runner)
   a. Pack definition kind "signal":
      { "id": "signal:<name>", "kind": "signal", "label": string, "words": string[],
        "when": { "check": "check:<id>", "verdictNot": string[] } }   // "when" optional
   b. A signal is present when the trimmed intent contains any of its words as a whole word or phrase
      (case-insensitive, straight quotes) AND, if "when" is given, the study checklist verdict of that check
      is not one of verdictNot (a missing check counts as not present).
   c. The writer payload gets `signals: [{ id, label }]` (present signals only; [] when none). The voice
      record gets `signals: string[]` (ids).
   d. Tests: intent "Help me understand my child's new IEP… before I sign." with T0 NOT_SHOWN → present;
      same intent with T0 SHOWN → absent; intent "Explain this plan" with T0 NOT_SHOWN → absent.

3. Computed ranking (contracts: new open-issues.ts; write-runner; pack-report-view; guard; evidence)
   a. Pack definition kind "ranking":
      { "id": "ranking:<name>", "kind": "ranking", "label": string, "note": "note:<id>",
        "openVerdicts": string[], "defaultRank": number,
        "groups": [ { "id": "rankGroup:<name>", "label": string, "rank": number, "checks": string[] } ] }
   b. buildOpenIssues(study, pack) → ordered list. A group is open when at least one of its checks has a
      study checklist verdict in openVerdicts. An open check that is in no group becomes its own item with
      id "rankGroup:check-<check id without 'check:'>", label = the check's pack label, rank = defaultRank.
      Order: rank ascending, then the group's position in the pack (ungrouped checks after all groups of the
      same rank, in pack check order). Each item:
      { id, label, rank, checks: [{ id, label, verdict, finding }], missingDocuments: string[] }
      where finding = checklist note, and missingDocuments = titles of REQUESTABLE_DOCUMENT gaps whose
      settlesCheckIds meet the item's checks (deduplicated, gap order).
   c. Issue menu: a pack report section whose template text contains "issue menu" (case-insensitive) gets
      `issueMenu` = the full list (like questionMenu). The writer payload carries it with that section.
   d. Paragraph tags: a write-output paragraph may carry `issueId` (string). parseWriteOutput keeps it when it
      equals an id in that section's issueMenu and drops it otherwise. After the writer (and before the
      style pass), for each section with an issueMenu: take the paragraphs that carry an issueId, sort them
      stably by the menu order, and put them back into the same positions the tagged paragraphs occupied.
      Untagged paragraphs never move. Record voice.issuesReordered = number of sections whose order changed.
      Test: paragraphs [G (rank 6), A (rank 1), U (untagged), B (rank 2)]. Positions 0, 1 and 3 are tagged,
      so they receive A, B, G in that order and U stays at position 2. Result: [A, B, U, G].
   e. Judgment basis: a section judgmentBasis entry "rankGroup:*" allows any id in that section's issueMenu
      (guard c). Basis kind "rankGroup" passes guard d when the id is in the menu.
      judgmentBasisEvidence for a rankGroup id returns
      { id, kind: "rankGroup", label, rank, rankRule: <text of the ranking's note>, position: <1-based place
        in the menu>, checks: [{ id, label, verdict, finding }], missingDocuments }.
      Rule 1a treats a rankGroup basis as including its checks.
      The basis chip label is the group label.
   f. Rendering: unchanged; paragraphs render in their (reordered) order.

4. Writer prompt v7 (prompts/hive-write/HiveForYou-Write-v7.md; hive-write/7; keep v6–v2 accepted; planner
   allowlist + test; PIPELINE_PROMPT_IDS_V7 {"write": "hive-write/7"}). Copy v6 and add, after the
   "In sections with paragraphStyle…" rule:
   • When a section has an `issueMenu`, it is the ranked list of open issues, most important first, worked
     out from the documents. Write the items in that order. Give each paragraph that is about one issue an
     "issueId" equal to that issue's id. A paragraph that is not about one issue (for example a closing note)
     has no issueId. Never rank differently from the menu, and never call an issue more important than one
     above it.
   • A judgment about an issue's weight cites that issue's id in its basis. The issue's checks, findings and
     missing papers are what the judgment may rest on.
   • `signals` lists conditions that code found in the reader's request. Follow the section instruction for a
     signal only when it is in `signals`.
   In section 3 (Input), add: "optional `signals` — `{ id, label }[]`" and, under `report`, "a section may carry
   `issueMenu` — `{ id, label, rank, checks, missingDocuments }[]`".
   In the Output example, add `"issueId": "rankGroup:example"` to the paragraph object and add to the
   closing paragraph: "`issueId` is optional and must be an id from that section's `issueMenu`."
   Bump the engine marker.

5. Pack edition iep-us-federal 0.6.2 (copy 0.6.1; publish exactly as before; PACK-0.6.2-CHANGES.md)

5a. note:N10 text becomes:
    "Rank open items in this order. 1) A need the testing found that has no goal or service. 2) The plan's dates have passed. 3) A service or method the evaluator recommended that the plan does not name. 4) How much service, how often or where is not written. 5) A consent, notice or rights paper, or the record behind the eligibility decision, is not in the file. 6) Other missing papers or details."

5b. New definition (append after note:N10):
    {
      "id": "ranking:open-issues",
      "kind": "ranking",
      "label": "Open issues, most important first",
      "note": "note:N10",
      "openVerdicts": ["NOT_SHOWN", "PARTLY_SHOWN", "CONFLICT"],
      "defaultRank": 6,
      "groups": [
        { "id": "rankGroup:need-without-goal", "label": "A need found in testing has no goal or service", "rank": 1, "checks": ["check:G1", "check:S2"] },
        { "id": "rankGroup:plan-dates", "label": "The plan's dates have passed", "rank": 2, "checks": ["check:T0", "check:T0a"] },
        { "id": "rankGroup:recommendation-not-carried", "label": "A recommended service or method is not in the plan", "rank": 3, "checks": ["check:S3", "check:S4"] },
        { "id": "rankGroup:service-amount-setting", "label": "How much service, how often or where is not fully written", "rank": 4, "checks": ["check:S1", "check:L1"] },
        { "id": "rankGroup:consent-for-services", "label": "Consent to start services", "rank": 5, "checks": ["check:T7"] },
        { "id": "rankGroup:eligibility-record", "label": "The record behind the eligibility decision", "rank": 5, "checks": ["check:E3", "check:E4", "check:E5", "check:E6", "check:E7", "check:E9"] },
        { "id": "rankGroup:notices", "label": "Written notices and the rights notice", "rank": 5, "checks": ["check:T5", "check:T5a", "check:T6"] },
        { "id": "rankGroup:meeting-record", "label": "Meeting notice and who attended", "rank": 5, "checks": ["check:T4", "check:M1", "check:M2"] },
        { "id": "rankGroup:parent-voice", "label": "Strengths and the parent's concerns", "rank": 6, "checks": ["check:P3"] },
        { "id": "rankGroup:progress-records", "label": "Progress reports and service records", "rank": 6, "checks": ["check:G4", "check:PR3", "check:IM1"] },
        { "id": "rankGroup:goal-quality", "label": "How the goal is written and how ambitious it is", "rank": 6, "checks": ["check:G2", "check:G3"] },
        { "id": "rankGroup:special-factors", "label": "Special factors and extended school year", "rank": 6, "checks": ["check:A2", "check:A3", "check:AT1", "check:BH1"] },
        { "id": "rankGroup:copies-to-parent", "label": "Copies given to the parent", "rank": 6, "checks": ["check:T9", "check:E8"] },
        { "id": "rankGroup:test-accommodations", "label": "Accommodations, including for state and district tests", "rank": 6, "checks": ["check:A1"] },
        { "id": "rankGroup:blank-fields", "label": "Blank fields and unticked boxes", "rank": 6, "checks": ["check:F1"] }
      ]
    }

5c. New definition (append after ranking:open-issues):
    {
      "id": "signal:unsigned-plan",
      "kind": "signal",
      "label": "The person calls the plan new, proposed, a draft, or not yet signed, but the plan in the file has ended",
      "words": ["new", "draft", "proposed", "before I sign", "not signed", "unsigned", "sign it", "should I sign"],
      "when": { "check": "check:T0", "verdictNot": ["SHOWN", "NOT_APPLICABLE"] }
    }

5d. report:professional, section:bottom-line
    judgmentBasis: ["rankGroup:*", "note:N10", "calculation:C8", "calculation:C9"]
    templateDescription:
    "narrative, using the issue menu. If signal:unsigned-plan is in signals, the first item says that the plan in the file is dated with its written date, that its dates ended on the written end date, and that the reader should confirm which plan the family is being asked to sign. Otherwise, if rankGroup:plan-dates is in the issue menu, the first item states it with the dates. Give the first item no issueId. Then the four highest issues in the issue menu other than rankGroup:plan-dates, in menu order, one item each with its issueId, one sentence each, naming the record each rests on. Then one assessment sentence: why the first of those issues matters most, citing its issue id. Then one assessment sentence on the overall state of the file. Judge the record, not the school, and make no legal conclusions."

5e. report:professional, section:points-to-raise
    judgmentBasis: ["rankGroup:*", "note:N10", "chain:CH1", "chain:CH2", "chain:CH3", "calculation:C8", "calculation:C9"]
    templateDescription:
    "narrative: the issues in the issue menu, in menu order, at most eight, one paragraph each with its issueId. Each paragraph: the finding and the record it rests on; what the record lacks, naming the rule in plain terms; one assessment sentence on its weight against the other issues, citing its issue id; and the specific written request or meeting ask that would resolve it. Keep documented, inferred and not in the record provided clearly apart. No legal conclusions."

5f. report:professional, section:meeting-agenda
    judgmentBasis: ["rankGroup:*", "note:N10"]
    templateDescription:
    "narrative: an agenda for the next meeting from the issue menu, in menu order, at most eight items, one paragraph each with its issueId: what to raise, the record behind it, and the exact written request. If signal:unsigned-plan is in signals, the first item is to confirm which plan the family is being asked to sign. Then one paragraph, with no issueId, of two to four sentences the family can use in a parent-concerns letter. Never repeat a check label or rule text word for word."

5g. report:professional, section:coverage-and-caveats: append to the end of templateDescription:
    " When a value could not be worked out, name the missing information in plain words; never mention a field, a format or a calculation."

5h. report:customer, section:the-short-answer
    judgmentBasis: ["rankGroup:*", "chain:CH2", "calculation:C8", "calculation:C9", "note:N10"]
    Replace the first two sentences of templateDescription (from "narrative: if check T0 is not SHOWN and the request calls…" through "…the parent may need the newer one.") with:
    "narrative, using the issue menu. If signal:unsigned-plan is in signals, start with one gentle sentence that the plan in the papers you shared is dated with its written date and its dates ended on the written end date, so it is worth checking this is the plan you are being asked to sign. Otherwise, if rankGroup:plan-dates is in the issue menu, start with one sentence that this plan's dates have passed and the parent may need the newer one."
    and replace "2) The two or three most important things to look at, one sentence each (question:customer:L1 to question:customer:L3)." with
    "2) The two or three highest issues in the issue menu, in menu order, one sentence each (question:customer:L1 to question:customer:L3)."
    The rest is unchanged.

5i. report:customer, section:whats-missing
    judgmentBasis: ["rankGroup:*", "chain:CH1", "chain:CH2", "chain:CH3", "calculation:C8", "calculation:C9", "note:N10"]
    templateDescription:
    "narrative: the issues in the issue menu, in menu order, at most seven, one paragraph each with its issueId. Each paragraph has two or three sentences: what is missing or unclear, why it matters for {first name}, and what to ask for. Leave out anything the file shows is in place. For the first issue, add one judgment sentence that names it as the most important and gives the reason, citing its issue id. Do not claim consequences the facts and basis don't state."

5j. Everything else deep-equals 0.6.1.

------------------------------------------------------------------------------------------------
6. Tests (in addition to those above)
   - Pack 0.6.2: 5a–5i exactly; everything else deep-equals 0.6.1; the pack compiles; every check id in
     ranking groups exists; no check is in two groups; the catalog publishes 0.6.2.
   - buildOpenIssues on the Maya revision-16 fixture (or an equivalent fixture with G1 PARTLY_SHOWN, T0
     NOT_SHOWN, S3 PARTLY_SHOWN, S4 NOT_SHOWN, S1 PARTLY_SHOWN, T7 NOT_SHOWN, E4 NOT_SHOWN, T5 NOT_SHOWN):
     the first five ids are need-without-goal, plan-dates, recommendation-not-carried, service-amount-setting,
     consent-for-services, then eligibility-record before notices.
   - A writer output whose Issues-ranked paragraphs are tagged eligibility-record, need-without-goal,
     plan-dates is rendered need-without-goal, plan-dates, eligibility-record.
   - A judgment with basis ["rankGroup:eligibility-record"] in section:points-to-raise passes guards c and d;
     its checker evidence lists check:E4 with its finding and the missing-document title.
   - v7 is accepted by the planner and passes the domain-word lint.

Run npm run typecheck, npm run lint, npm test -w apps/web, the contracts tests and
`python -m pytest infra/oracle/test_v4_planner.py -q`. Confirm the branch is v7-3c-computed-ranking. Commit
"V7-3c: computed issue ranking, request signals, narrower record rule; write v7; pack 0.6.2" and push the
branch. Do not merge.
