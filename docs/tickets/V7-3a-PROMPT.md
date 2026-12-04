TICKET V7-3a — Run the pack's calculations in the read-study engine

WHAT THIS TICKET ACCOMPLISHES
The pack defines calculations: gap to typical readers (C8, C9), days between steps, and minutes against what
was recommended. The read-study engine, which builds every current study, never runs them. Its facts aren't
tagged with the pack's fields, and nothing calls evaluateDomainRules. So every calculation is empty, and
every judgment that rests on one is dropped or never attempted. Maya's goal judgment ("the goal keeps her as
far behind as she is now") can't appear until this is fixed.

After this ticket:
- read-study tags the facts that calculations need;
- code runs the pack's calculations on those facts;
- the results are stored on the canonical study, given to the writer, and used by the judgment guard and
  the checker.

RULES
- Branch v7-3a-study-calculations (already created). Do NOT commit on main.
- Domain-agnostic code: field ids come from the pack, never from code.
- No new environment variables and no migrations, unless the canonical study has no room for calculation
  results. In that case stop and tell me before adding one.
- Commit this ticket as docs/tickets/V7-3a-PROMPT.md.

------------------------------------------------------------------------------------------------
1. Which fields to tag
   From the compiled pack, collect every binding of every EXECUTABLE calculation that has entityId and fieldId
   (for example entity:student.gradeAsWritten, entity:annual-goal.baselineValue, targetValue, baselineDate,
   goalDate). That is the calculation field list. Each entry: { tag: "<entityId>.<fieldId>", label (from the
   ontology field), valueType (NUMBER, DATE or TEXT), caseSingleton (true or false) }.

2. Tagging in read-study
   - Add the calculation field list to the case brief and the reader briefs (read-study-briefs.ts).
   - Add to the reader output schema, per fact, optional "field": one tag from the list, and optional
     "instance": a short label that groups facts of the same non-singleton entity (for example "reading
     fluency goal"). The case call may also tag facts.
   - Add to the read-study prompts (new versions; keep the old ones accepted):
     "When a fact gives the value of one of these fields, set field to its tag. Use instance to group facts
     that belong to the same item, such as the same goal. Only tag a fact whose quote states the value."
     Domain-blind wording only.
   - Code validates each tag: the tag is in the list; the value parses as the field's valueType (a DATE as an
     ISO date; a NUMBER from its digits); the quote contains the value. A tag that fails is removed and the
     fact is kept. When there are conflicting values for one field and instance, keep the one from the anchor
     document, otherwise the latest dated document, and record the conflict.

3. Run the calculations
   After the merge and verification steps (in read-study.ts, before applyPackCanonicalizeOutput):
   - Build VerifiedCaseFacts from the tagged facts. Each instance becomes one entity instance; caseSingleton
     fields attach to the case.
   - Call evaluateDomainRules(compiledPack, evidence).
   - Store the results on the canonical study as calculations: [{ id, instance?, outcome, computedValue?, unit?,
     inputFactIds: [...], missingInputs?: [...] }].
   - Bump the study engine marker so existing studies show ENGINE_UPDATED.

4. Use the results
   - Writer input: include the study's calculations (id, label, instance, outcome, value, unit).
   - Judgment guard (c) and the direction rule (g) read these stored results.
   - The judgment_check evidence for a calculation basis uses the stored inputs (with their fact quotes) and
     the stored value.
   - Professional report: if the pack's professional template has a section with a calculations block, it
     renders. Otherwise no visible change in this ticket.

5. Diagnostics
   On the study revision, record calculationSummary: { executable, computed, notEstablished,
   missingInputsById }. Report it for Maya.

------------------------------------------------------------------------------------------------
6. Tests
   - Field list: built from 0.5.9; it contains the C8/C9 tags; no domain words in the code.
   - Tag validation: a wrong tag, a DATE that isn't a date, and a value not in the quote are each removed;
     the fact is kept.
   - Instance grouping: two goals tagged with different instances become two instances with separate results.
   - Maya, end to end from read-study fixtures that hold "Grade: 2", the 2024-10-18 evaluation date, the 42
     and 75 values and the 2025-11-11 target date: the canonical study has calculation:C8 = 8 and
     calculation:C9 = 8; the gap-trend label is "keeps"; the writer input carries them; a judgment citing C8
     and C9 passes guard c.
   - A missing input (no grade) leaves C8 and C9 not established, with missingInputs listing the grade.
   - Prompt versions are accepted; the old ones still work.

Run npm run typecheck, npm run lint, npm test -w apps/web and the contracts tests. If the planner's prompt
allowlist needs the new read-study prompt ids, update infra/oracle/v4_planner.py and its test, and say so
(that means an Oracle rebuild). Confirm the branch is v7-3a-study-calculations. Commit
"V7-3a: read-study tags calculation fields and runs pack calculations" and push the branch. Do not merge.

Report:
- files changed;
- whether infra/oracle changed;
- the calculationSummary for the Maya fixture;
- whether the canonical study needed a new column.
