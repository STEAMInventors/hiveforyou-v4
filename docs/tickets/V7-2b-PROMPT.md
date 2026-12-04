TICKET V7-2b — Make judgments visible to debug, give the checker its evidence, and clean up what revision 13 showed

WHAT THIS TICKET ACCOMPLISHES
Revision 13 (Maya, pack 0.5.8) showed the judgment check works but rejected both judgments. We can't see why,
because the run keeps only a reason letter. This ticket:
- stores every dropped judgment with its text, basis and the checker's reason;
- gives the checker the actual evidence behind each basis (calculation inputs and value, the relevant
  reference-table rows, the note text) so a correct judgment can be confirmed;
- reads negation in direction words ("won't close the gap" means "keeps");
- removes repeated sentences after the rewrite pass, including near-duplicates;
- flags em dashes in the parent report;
- stops sending temperature to models that refuse it;
- saves the real error on every failed planner call;
- adds a model health probe, so a retired model shows up in health, not in a report.

RULES
Branch v7-2b-judgment-debug (already created). Do NOT commit on main. Domain-agnostic code only. No new
environment variables, no migrations. Commit this ticket as docs/tickets/V7-2b-PROMPT.md.

------------------------------------------------------------------------------------------------
1. Store dropped judgments in full
   voice.judgmentDropped entries become:
     { reason, section: heading, text, factIds, basis, checkerVerdict?: "NOT_SUPPORTED"|"UNSURE"|null,
       checkerReason?: string|null }
   For reason "h", fill checkerVerdict and checkerReason from the check output (the "reason" field the
   prompt already asks for). Keep the total size under the existing writer_output limit: cut text and
   checkerReason to 400 characters each.

2. The checker gets the evidence, not just labels
   For each judgment, the judgment_check input now carries, per basis id:
   - calculation: label, description, the formula or op, each input value with its source fact quote,
     and the computed value with its unit;
   - referenceTable: label, source citation, and the rows relevant to this case. Relevant means the rows
     the calculation used. If no calculation used the table, send at most 12 rows.
   - check: label, the verdict for this case, and the cited facts' quotes;
   - chain: label and the rows for this case, with their links and any missing link;
   - note: its full text.
   Keep the cited facts' quote and value as today. Add to the prompt instruction (hive-judgment-check/2, a
   new prompt id; keep /1 accepted on the planner):
   "The basis is expert reference material supplied by the product, such as published norms or a rule. Treat
   it as true. Judge only whether the sentence's view follows from the case facts together with this basis.
   Arithmetic on the given values is allowed. Answer NOT_SUPPORTED only if the view contradicts them or needs
   information not given. Answer UNSURE only if the sentence is ambiguous."
   infra/oracle/v4_planner.py: accept hive-judgment-check/2 for judgment_check (keep /1). Update the test.

3. Direction words: read negation
   In the direction guard (g), a label word preceded within three words by a negation ("not", "n't", "no",
   "never", "won't", "doesn't", "does not", "will not", "isn't", "is not") is read as negated. A negated
   "closes" word counts as the "keeps" label; a negated "widens" word counts as "keeps"; a negated "keeps"
   word does not match any label. Tests:
   - "won't close the gap" passes when the label is keeps;
   - "doesn't narrow the gap" passes when the label is keeps;
   - "will not close the gap" fails when the label is closes.

4. Repeats after the rewrite
   Run dropRepeatedSentences again as the last step before the view is built, after the reading-grade and
   style rewrite. Also drop near-duplicates within one section: a sentence whose word set (lower case, no
   punctuation, no stop words) has a Jaccard similarity of 0.8 or more with an earlier sentence in that
   section. Count both in repeatedDropped. Maya's revision 13 must lose:
   - the second "We didn't find a place in the plan…";
   - the second "A number would make it easier…";
   - the second "You can bring someone…";
   - the second "who teaches the sessions" sentence.

5. Em dashes in the parent report
   For the customer audience, the style check flags a sentence containing an em dash (—) or a spaced en dash
   ( – ). The rewrite instruction for that flag: "Replace the dash with a comma, a full stop or 'like', and
   keep the meaning." The rule is the same as for other flags (identical factIds, no new flags, reading grade
   met). The professional report is unchanged.

6. No temperature for models that refuse it
   In infra/oracle/v4_planner.py, stop sending temperature (and top_p/top_k if present) on every LiteLLM call.
   Newer Claude models refuse non-default values, and the newest API version removes them. Update
   test_v4_planner.py.

7. Real errors on failed calls
   Everywhere the web app records a planner call as failed (the write calls, judgment_check, the
   reading-grade rewrite), store errorCode and a short errorMessage (at most 300 characters) from the caught
   error: the planner's error_code and diagnostic_reason when present, otherwise the error's name and
   message. No bare catch {} without recording.

8. Model health probe
   Add GET /health/models on the planner (same auth as other non-health endpoints). For each distinct alias
   in TASK_MODEL_ALIASES and the env-configured task aliases, it sends one tiny completion ("Reply with OK",
   max 5 tokens) through LiteLLM. It returns { alias: { ok, latencyMs, error? } }. It does not run on the
   plain /health (no cost there). Document it in infra/oracle/PLANNER-DOCKER.md with a curl example. Test it
   with a mocked LiteLLM.

8b. A narrative section went missing
    Maya's revision 13 parent report has no "What the plan gives Maya" section (section:what-first-name-will-get),
    even though pack 0.5.8 lists it. Find out why. Did the writer return nothing for it? Was it dropped by a guard,
    or by the block-only filter (its template has the word "narrative", so it should not be)? Or was the heading
    placeholder {first name} not filled, so the section failed to match?
    Fix the cause. Then add a write-run diagnostic: list every narrative section of the template that ends up
    with no sentences, as voice.emptySections: [sectionId]. Add a test with the 0.5.8 customer template where
    every narrative section is present.

------------------------------------------------------------------------------------------------
9. Tests
   - judgmentDropped stores text, section, factIds, basis, checker verdict and reason, all within the limits.
   - The judgment_check payload includes calculation inputs and value, the reference-table rows a calculation
     used, check verdicts with quotes, chain rows and note text.
   - The planner accepts hive-judgment-check/2; /1 stays accepted.
   - Negation cases as in §3.
   - Repeats: exact and near-duplicate sentences are dropped after the rewrite; distinct sentences are kept.
   - Em dash: flagged and rewritten for the customer audience only.
   - The planner sends no temperature (a test asserts the outgoing LiteLLM payload has none).
   - Failed calls record errorCode and errorMessage.
   - /health/models returns per-alias results with mocked LiteLLM ok and failing.

Run npm run typecheck, npm run lint, npm test -w apps/web, the contracts tests and
`python -m pytest infra/oracle/test_v4_planner.py -q`. Confirm `git branch --show-current` is
v7-2b-judgment-debug. Commit "V7-2b: judgment evidence and debug, negation, repeats after rewrite, em dashes,
no temperature, real errors, model health probe" and push the branch. Do not merge.
