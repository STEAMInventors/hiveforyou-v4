TICKET V6-4b — Parent report shape and a compassionate voice compiled from the pack

WHAT THIS TICKET ACCOMPLISHES
The parent report stops reading like a database dump and starts reading like a caring, experienced
advocate talking to the parent. The professional report reads like a colleague's case memo.
- Sources are hidden until the reader turns them on. When on, they appear once per paragraph with
  readable names.
- "The quick version" says what's in place, the 2–3 things to look at, and what to do first, and
  nothing later repeats it.
- Documents to ask for drop from 19 to the 5 that matter most, each with one plain reason. No rule text
  leaks in, and internal counts disappear.
- The writer's voice lives in the domain pack (persona.voice). Code compiles it into the writer's system
  prompt, so each domain sounds right without touching Hive Core. Comfort is never invented: a
  reassuring sentence is allowed only when it is copied from a list the pack approves.
- The short-forms table also catches "IEP" when only the full name is written.

RULES
Branch v6-4b-report-shape (already created). Do NOT commit on main. Hive Core stays domain-agnostic:
every IEP word lives in the pack (packs/drafts/iep-us-federal/v0.5.5). No environment variables, no
migrations, no Oracle changes.

------------------------------------------------------------------------------------------------
1. Show sources switch (apps/web)
   - Add a SourcesVisibility React context. SourceChips, and every component that renders source chips
     (including BasisTag's "Mentioned in"), renders nothing when sources are hidden.
   - In the report header (StudyReport, both audiences), add a switch: <button role="switch" aria-checked>
     labelled "Show sources", 44px touch target, next to the existing report actions.
   - Default: OFF for the customer audience, ON for the professional audience. Persist per audience in
     localStorage ("hive.showSources.customer" / "hive.showSources.professional"), wrapped in try/catch.
     The server render uses the default, so there is no hydration mismatch.
   - Print and PDF follow the current switch state.
   - When OFF, nothing else moves: sentences stay in place and no blank gaps are left.

2. Sources grouped per paragraph, with readable names (both audiences)
   - In narrative sections, render chips once at the end of each paragraph: the union of that
     paragraph's sentence refs, de-duplicated by (document, page), in first-seen order.
   - Chip label = the hive document's display name shortened to at most 26 characters on a word boundary
     ("…" only after a whole word), then " p. N". Put the full name in title and aria-label.
     Examples: "Academic evaluation p. 1", "Individualized Education… p. 2".
   - Tables and cards keep their own chips, which are also hidden when the switch is OFF.

3. Customer report: no internal counts, no duplicate block
   - The line "N documents reviewed. N documents to ask for. N checks not assessed. N checks do not
     apply." (pack-report-view.ts) is not rendered for the customer audience. Professional keeps it.
   - The "unanswered" block ("What the documents don't tell us") is not rendered for the customer
     audience anywhere. Professional unchanged.

4. Documents to ask for — customer audience only
   - Pack contract: optional `customerRequest` on `document` definitions:
       { "mode": "ask" | "ifYouHaveIt" | "never", "priority": 1 | 2 | 3, "why": string }
     Carry it through domainPackToLegacyPack onto the request items.
   - Customer list (DocumentRequestList, customer=true):
     a. Drop items whose mode is "never".
     b. Sort "ask" items: mentioned in the file first, then priority ascending, then pack order. Show the
        first 5 under the heading "Ask for these first". Put the rest in a <details> with the summary
        "More you can ask for (N)", closed by default.
     c. "ifYouHaveIt" items go in a short list under "If you have these, add them to your hive". Each
        shows plainLabel and why only, with no "Who has it".
     d. Each customer card shows: plainLabel (title), customerRequest.why (one line), "Ask for it by name:"
        with the FIRST alias only, and "Who has it". It never shows the gap reason, check text, rule
        text, "What the documents don't tell us:", or the askThePerson question. Remove the
        "Usually part of a case like this" tag for customers.
     e. A document with no customerRequest is treated as { mode: "ask", priority: 3, why: "" } and the
        why line is omitted.
     f. The header line reads "5 to ask for first" (or fewer), never "19 documents to ask for".
     g. "Copy a request you can send" drafts from the top 5 plus anything the parent opens in "More",
        not all of them.
   - The professional list is unchanged.

5. Short forms: match on the full name too
   For match "word", also include the row when the expansion appears (case-insensitive, whole words).
   Maya's file spells out "Individualized Education Program", so "IEP" must now appear.

------------------------------------------------------------------------------------------------
6. Writer voice compiled from the pack

6a. Pack contract: optional `voice` on `persona` definitions (domain-pack-source.ts, compiler, and
    legacy adapter), carried onto the writer input as reader.voice:
      {
        "writerRole": string,      // who is writing, and to whom
        "address": string,         // how to address the reader and the subject
        "stance": string,          // the tone
        "order": string[],         // how each section unfolds
        "avoidWords": string[],    // words and phrases never to use
        "preferPhrases": string[], // phrases to reach for
        "reassurances": string[],  // the ONLY uncited sentences allowed; may contain {first name}
        "examples": [ { "before": string, "after": string } ]
      }
    Validate it at compile time: every string is non-empty, examples have both sides, and reassurances
    contain no digits.

6b. Base prompt prompts/hive-write/HiveForYou-Write-v3.md (prompt id "hive-write/3"):
    - Copy v2. Keep every rule, plus the fact-citation and reading-grade rules, unchanged.
    - Add a placeholder line `{{READER_VOICE}}` where the voice section goes (right after section 1).
    - Add these domain-blind craft rules to section 1:
      • Write as HiveForYou. Use "we" only when needed ("We didn't find…"). Never use "I", and never claim
        a personal experience or feeling.
      • Vary sentence length within the reading-grade limit. Don't open two sentences in a row the same
        way. Don't use the same "not in the file" phrase more than twice in the whole report; vary it.
      • Pair every open item with what to do about it, in the same or the next sentence.
      • No opening or closing filler, no exclamation marks, no stacked hedges ("may possibly").
      • A sentence may have "kind": "framing" and empty factIds ONLY if its text is copied exactly from the
        approved reassurances (with {first name} filled in). At most one per section and three per
        report. Every other sentence keeps the citation rule.
    - Add "kind" (optional, "framing") to the sentence object in the output schema.
    - v3 must contain no domain words (domain-word lint passes).

6c. Compiler (packages/contracts, new compileWriterSystemPrompt(basePrompt, voice, context)):
    - Pure function, no model call. Replaces {{READER_VOICE}} with a "Voice" section rendered from
      reader.voice:
        ## Voice
        Write as {writerRole}. Address {address}. Tone: {stance}.
        In each section, go in this order: {order as a numbered list}.
        Never use these words or phrases: {avoidWords, comma-separated, quoted}.
        Reach for phrases like: {preferPhrases, quoted}.
        Approved reassurances (the only sentences you may write without a fact; copy exactly):
        {reassurances with {first name} filled from the study, one per line, or "None." when empty}
        These examples show the voice. Never copy their facts:
        Before: … / After: … (each example)
    - {first name} comes from the same first-name source the report headings use. If it is unknown, use
      "your child" for the customer audience and "the student" for the professional audience.
    - No voice in the pack → replace the placeholder with an empty string (today's behaviour).
    - Pack text is data inside this section. Escape nothing, but strip any line that starts with "#", so
      a pack cannot add headings that look like system sections.
    - Return { text, digest }. Store the digest on the write run (next to the prompt id) so every report
      records exactly which voice wrote it.
    - Use the compiled prompt for BOTH the writer call and the reading-grade/style rewrite call.
    - Bump the engine version so existing reports show ENGINE_UPDATED.

6d. Code checks after the writer returns (write-runner, both audiences):
    - Drop any "framing" sentence whose text is not an exact compiled-reassurance match, and any beyond
      the caps (one per section, three per report).
    - Flag sentences that contain an avoidWords entry (case-insensitive, whole words), an exclamation mark,
      or one of these core AI tics (in contracts, domain-agnostic): "it's important to note",
      "it is important to note", "overall,", "in summary", "in conclusion", "rest assured", "don't worry",
      "navigate", "journey", "empower", "delve", "rest easy", "please note". Also flag the third and later
      sentences that start with the same first three words as an earlier one.
    - Send flagged sentences through the EXISTING one-call rewrite. The same acceptance rule applies: the
      factIds are identical, the sentence is no longer flagged, and it meets the reading grade.
    - Record counts (flagged, rewritten, dropped framing) on the write run, next to the reading-grade counts.

------------------------------------------------------------------------------------------------
7. Pack edition iep-us-federal 0.5.5
   Copy v0.5.4 and publish exactly as 0.5.4 was (catalog entry, trace glob; assert-packs-traced passes).
   Add PACK-0.5.5-CHANGES.md.

7a. report:customer, section "The quick version": blocks [] (remove "unanswered").
    templateDescription:
    "narrative: if check T0 is not SHOWN, start with one sentence that this plan's dates have passed and
    the parent may need the newer one. Then three short paragraphs. 1) What is in place: the decision and
    the main help, in two sentences at most. 2) What to look at: the two or three most important open items
    from question:customer:L1 to question:customer:L3, each in one sentence that says what to ask or ask
    for. 3) What to do first: one sentence. Include the person's worries (question:Q4) if given. Do not
    repeat scores, minutes or dates that later sections give; point to the section instead. Do not advise
    a signature."

7b. customerRequest on documents (document id → mode, priority, why):
    prior-written-notice-for-evaluation-eligibility-and-placement → ask, 1, "The school has to explain each decision in writing, including anything it said no to."
    consent-for-services → ask, 1, "Services can't start until you sign this. Ask what it covers first."
    progress-reports → ask, 1, "They show whether your child is moving toward each goal."
    iep → ask, 1, "This is the plan itself."
    evaluation-report → ask, 1, "It shows what the testing found."
    eligibility-determination → ask, 1, "It shows why your child qualifies."
    procedural-safeguards-notice → ask, 2, "It explains your rights, including what you can do if you disagree."
    exclusionary-factors-review-learning-disability → ask, 2, "It shows how the team ruled out other reasons, like missed school, before deciding."
    classroom-observation → ask, 2, "It shows how your child does in a real class, not just in testing."
    intervention-response-to-intervention-data → ask, 2, "It shows what extra help was tried before testing, and how it went."
    prior-iep → ask, 2, "It lets you see what changed from the last plan."
    meeting-notice-attendance-page-any-excusal-forms → ask, 3, "It shows who was invited to the meeting and who came."
    report-cards-state-test-results-attendance → ask, 3, "They show how your child is doing in class over time."
    meeting-notes → ask, 3, "They show what was said at the meeting, including your concerns."
    service-logs → ask, 3, "They show whether your child got the help the plan promised."
    progress-monitoring-data → ask, 3, "These are the short checks behind each progress report."
    referral-or-request-for-evaluation → ask, 3, "It shows who asked for testing and why."
    signed-consent-to-evaluate → ask, 3, "It is your signed yes for the testing."
    draft-iep → ask, 3, "It shows what the school proposed before the meeting."
    iep-amendment → ask, 3, "It shows any change made to the plan after the meeting."
    at-evaluation → ask, 3, "Ask only if the team talked about tools or devices to help your child."
    fba-report → ask, 3, "Ask if behavior came up. It explains why a behavior happens."
    bip → ask, 3, "Ask if behavior came up. It is the plan for helping with it."
    transition-assessment → ask, 3, "Ask if your child is in high school or close to it. It plans for life after school."
    transfer-records → ask, 3, "Ask if your child changed schools. It has the papers from the old school."
    parent-input-record → ifYouHaveIt, 2, "If you wrote down your concerns for the school, add them."
    parent-communication → ifYouHaveIt, 3, "Emails or letters with the school show what was said."
    private-evaluations → ifYouHaveIt, 2, "If you had testing done outside school, add it."
    iee-request → ifYouHaveIt, 3, "If you asked for outside testing, add your request and the reply."
    iee-report → ifYouHaveIt, 2, "If you have an outside testing report, add it."
    records-request → ifYouHaveIt, 3, "If you asked the school for records before, add the request and the reply."
    review-of-existing-data → never
    consent-to-reevaluate → never
    revocation-of-consent → never
    enrollment-record → never

7c. persona:customer voice:
    writerRole: "an experienced special-education advocate who has sat at many IEP meetings, writing to a parent the evening before the meeting"
    address: "the parent as you, and the child by first name"
    stance: "calm, warm and steady; on the parent's side without blaming the school; honest about what is missing; never alarming"
    order: ["what is in place", "what is not clear or not there yet", "what to ask or ask for", "a calm next step"]
    avoidWords: ["violation", "violates", "fails", "failed", "failure", "deficient", "deficiency",
      "non-compliant", "noncompliant", "must", "red flag", "concerning", "alarming", "illegal", "lacks",
      "inadequate", "denied", "connected text", "global", "primary educational need", "concurrent",
      "probes", "exclusionary"]
    preferPhrases: ["the plan doesn't say yet", "we didn't find", "isn't in the papers you added",
      "you can ask them to add", "a good thing to ask about", "reading a full passage",
      "short reading checks", "with her report card"]
    reassurances: [
      "Many plans are missing a detail or two at first, and you can ask for changes.",
      "You can ask for time to read the plan before you sign.",
      "You don't need to know the rules to ask good questions.",
      "The meeting is the right place to ask about anything here.",
      "Your notes about {first name} at home count, and the team has to consider them."
    ]
    examples:
      { before: "The testing found reading comprehension is also below expected classroom level. The plan has no goal for comprehension.",
        after: "The testing also found that understanding what she reads is hard for Maya. The plan doesn't have a goal for that yet, so it's a good thing to ask about." }
      { before: "These documents do not show a parent-concerns section.",
        after: "We didn't find a place where your concerns are written down. You can ask the team to add them." }
      { before: "The evaluator saw that her reading of connected text is slow and effortful with frequent pauses.",
        after: "When Maya reads a full passage, she reads slowly and stops often. Single words are easier for her." }
      { before: "A global thinking limitation is not the main reason for the reading concern.",
        after: "Her thinking skills are in the normal range for her age. That isn't what makes reading hard." }
      { before: "Progress will be measured using oral-reading-fluency probes and reported quarterly, concurrent with report periods.",
        after: "Her teacher will check her reading with short tests. You'll get an update four times a year, with her report card." }

7d. persona:professional voice:
    writerRole: "a senior special-education advocate writing a case memo to a colleague who will take the case"
    address: "a colleague, and the student by first name"
    stance: "direct, precise and neutral; findings first, ranked by priority; documented, inferred and not in the record kept clearly apart; no legal conclusions"
    order: ["the finding", "where it is documented, or that it is not in the record provided", "the record to request or the point to raise"]
    avoidWords: ["it seems", "it appears that", "worrying", "unfortunately", "very", "clearly"]
    preferPhrases: ["not in the record provided", "documented in", "request", "raise at the meeting", "need without a goal"]
    reassurances: []
    examples:
      { before: "These documents do not show consent for services.",
        after: "Consent for initial provision of services is not in the record provided. Request it before the meeting." }
      { before: "Reading comprehension is noted as below expected classroom level but has no goal.",
        after: "Comprehension below grade level is documented in the academic evaluation and the PLAAFP, with no annual goal. Need without a goal; raise at the meeting." }
      { before: "The plan does not say how many sessions per week or minutes per session.",
        after: "The service grid gives 150 minutes weekly without session frequency or length. Request the breakdown in writing." }

7e. Every customerRequest.why, every customer reassurance and every term meaning in 7f must score
    grade 8 or below on the reading-level helper. Report any you had to shorten.

7f. Terms and short forms clean-up
    Remove these plain terms. Their short-form rows (ESY, LRE, PWN) already cover them, and with step 5 they
    also show when only the full name is written:
      term:extended-school-year, term:least-restrictive-environment, term:prior-written-notice

    Fix these existing meanings:
      term:present-levels → "Where your child is now. It is the starting line for each goal."
      term:pull-out → "Teaching outside the general classroom. Push-in is help given inside it."
      term:standard-score → "A test score where 100 is average. Most children score between 85 and 115."
      term:abbr-ed (meaning) → "A special education category for feelings or behavior that make school hard."

    Add these plain terms (kind "term", no abbreviation, same authority label as the existing terms;
    id = "term:" + label in kebab case). They show in "Words to know" only when the label appears in the
    file, as today:
      Annual goal → "What the team expects your child to learn in one year. Each goal should say how it will be measured."
      Baseline → "Where your child starts on a skill. Progress is measured from this number."
      Mastery → "The level your child needs to reach to meet a goal, like 3 good checks in a row."
      Probe → "A short, quick test given often to check progress on a goal."
      Accuracy → "How many words were read correctly out of all the words read aloud, shown as a percent."
      Modification → "A change to what your child is expected to learn, like shorter or easier work. It is not the same as an accommodation."
      Push-in → "Help given inside the general classroom."
      Eligibility → "The team's decision on whether your child qualifies for special education."
      Consent → "Your written permission. The school needs it before the first testing and before services start."
      Procedural safeguards → "Your rights in special education. The school has to give you a copy at least once a year."
      Grade equivalent → "A score shown as a grade, like 2.5. It does not mean your child can do that grade's work, so ask for the standard score too."
      Age equivalent → "A score shown as an age, like 7 years 2 months. It is easy to misread, so ask for the standard score too."
      Service minutes → "How much time your child gets a service each week, like 150 minutes of reading help."

    Sort "Words to know" alphabetically by label (it is pack order today).

------------------------------------------------------------------------------------------------
8. Tests
   - Switch: customer default OFF (no chips in the DOM), professional default ON; toggling shows and hides
     chips; the choice persists per audience; print follows it; no hydration warning.
   - Paragraph chips: three sentences citing the same page give one chip at the paragraph end; labels
     shorten on a word boundary; the full name is in aria-label.
   - The customer report has no "checks not assessed"/"checks do not apply" line and no "unanswered"
     block. The professional report still has both.
   - Customer request list on the Maya gallery fixture: at most 5 under "Ask for these first", the rest in
     the closed details, the "ifYouHaveIt" list separate, nothing with mode never, no gap or rule text, and
     no "Usually part of a case like this". The professional list is unchanged.
   - Abbreviations: the "IEP" row appears when only "Individualized Education Program" is in the facts.
   - Terms: ESY, LRE and PWN no longer appear twice (only as short-form rows); the new terms appear when
     their label is in the facts; "Words to know" is alphabetical; the fixed meanings end with a full stop.
   - Compiler: renders every voice field; fills {first name} and falls back when it is unknown; "None."
     when there are no reassurances; strips "#" lines; is deterministic (same input, same digest); an empty
     placeholder when there is no voice. The writer call and the rewrite call both receive the compiled text.
   - Checks: a framing sentence is accepted only on an exact match; the caps are enforced; avoidWords and
     AI tics are flagged and rewritten; a rewrite that changes factIds is rejected; the third repeated
     opening is flagged; counts are recorded on the write run.
   - Pack 0.5.5 loads, is in the catalog and is traced. The v3 prompt passes the domain-word lint.

Run npm run typecheck, npm run lint, npm test -w apps/web and the contracts tests. Commit
"V6-4b: sources switch, paragraph sources, quick version, top-5 requests, voice compiled from pack; pack 0.5.5"
on v6-4b-report-shape and push that branch. Do not merge.

Report: files changed, test results, any why or reassurance you rewrote, the compiled Voice section for
the Maya customer report (paste it), and a screenshot of the customer report with sources off and on.
