TICKET V7-1 — The parent report becomes a plan: four parts, guarded general advice, Opus writer

WHAT THIS TICKET ACCOMPLISHES
The parent report stops reading like a form and starts reading like an advocate's brief. It follows the shape
that worked in the Google comparison:
1. what happened, step by step;
2. what the testing found and what the plan gives;
3. what's missing, numbered, each with why it matters and what to ask for;
4. a plan for the meeting: before the meeting, the questions to ask, and before you sign.

To make part 4 possible, the writer may now give general advice ("write a short note about your child and
email it before the meeting"). A code guard makes sure general advice never carries a fact about this case.
Every statement about the case still needs its source.

The writer moves to Opus (`heavy_lifter`), the same model that builds the study.

The professional report is unchanged, apart from the stronger model.

RULES
- Branch v7-1-parent-plan (already created). Do NOT commit on main.
- Hive Core stays domain-agnostic: every IEP word lives in the pack (packs/drafts/iep-us-federal/v0.5.7).
- Copy all pack text in this file VERBATIM. If a parent-facing string fails the reading-grade check, report it
  and leave it unchanged.
- No new environment variables and no migrations.
- Commit this ticket as docs/tickets/V7-1-PROMPT.md.

------------------------------------------------------------------------------------------------
1. Pack contract: two optional fields on a report section (generic, both audiences)
   - "paragraphStyle": "plain" | "numbered" | "list" (default "plain").
     • numbered → render each narrative paragraph as an item of an <ol>;
     • list → render each as an item of a <ul>;
     • the print/PDF layout follows the same style.
   - "allowsGeneral": boolean (default false). Only these sections may contain general-advice sentences (§3).
   Validate both at compile time; carry them through the legacy adapter into the writer input and the view.

2. Pack contract: optional "guidance": string[] on persona voice
   General advice the writer may use as written or adapt. Validate at compile time: non-empty strings, no digits
   other than in a written range like "2 or 3", and no "{first name}". The compiler renders it into the Voice
   section as:
     "General advice you may use or adapt (only in sections that allow general advice):" followed by one line
     each, or nothing when the list is empty.

3. General-advice sentences
   - Writer output: a sentence may have "kind": "general" with empty factIds.
   - Code guard after the writer returns (write-runner; both audiences). Drop a general sentence when ANY of
     these is true:
     a. its section does not have allowsGeneral;
     b. it contains the subject's first name (case-insensitive, whole word);
     c. it contains any number that appears in any fact's quote or value for this study (compare digit
        sequences, ignoring commas);
     d. it contains a date (a month name followed by a number, or a numeric date like 11/12/2024 or 2024-11-12);
     e. it is beyond the caps: 3 per section and 8 per report.
   - General sentences go through the same style check and rewrite as other sentences (avoidWords, AI tics,
     repeated openings), and must meet the reading grade.
   - Record counts on the write run: generalKept, generalDropped.
   - Rendering: like any sentence. When Show sources is ON, a paragraph with general sentences gets a chip
     "General advice" (no document link) alongside its document chips.

4. Writer prompt v4 (prompts/hive-write/HiveForYou-Write-v4.md, prompt id "hive-write/4")
   Copy v3 and keep every rule. Add, in domain-blind words:
   - The two sentence kinds besides normal: "framing" (unchanged) and "general". A general sentence gives advice
     that is true for anyone in the reader's situation. It never states a fact about this case, never names the
     subject, and never uses a number or date from the documents. Use it only in sections that allow general
     advice. Prefer the guidance list; you may adapt it.
   - Sections with paragraphStyle "numbered" or "list": write one short paragraph per item. Each item stands
     on its own.
   - In "what is missing" style sections, each item says what is missing, why it matters for the subject, and
     what to ask for. Never call something illegal, non-compliant or a violation, and never say a timeline was
     legal or on time. Describe what the documents show.
   - Never estimate a number the documents do not give (for example, splitting weekly minutes into a daily
     figure). If it isn't written, say it isn't written.
   Pack writes use hive-write/4. hive-write/3 and /2 stay accepted. Bump the engine version so existing studies
   show ENGINE_UPDATED.

5. Opus writer and limits
   - infra/oracle/v4_planner.py:
     • accept "hive-write/4" for write (add it next to hive-write/3);
     • TASK_MAX_OUTPUT_TOKENS["write"] = 16000;
     • TASK_LITELLM_TIMEOUT_SECONDS["write"] = 600.0;
     • update test_v4_planner.py.
   - Check how the web app calls write. If write is not already an async planner job (submit, then poll, like
     canonicalize), make it one, so a 10-minute Opus call never runs inside a single Vercel request. Report what
     you found and what you changed.
   - The model choice is the existing Oracle setting PLANNER_WRITE_LITELLM_ALIAS (in infra/oracle/v4-planner.env
     on the server). Do not change code for it. Add a line to infra/oracle/PLANNER-DOCKER.md saying the write
     alias is heavy_lifter as of V7-1. I will set the value on the server.

6. Reading-grade test scope
   Exclude persona voice avoidWords from the reading-grade test: they are words never to write, not text shown
   to the reader. preferPhrases, reassurances and guidance stay in the test.

------------------------------------------------------------------------------------------------
7. Pack edition iep-us-federal 0.5.7
   Copy 0.5.6 and publish exactly as 0.5.6 was (catalog, trace glob; assert-packs-traced passes). Add
   PACK-0.5.7-CHANGES.md. The professional report is unchanged.

7a. report:customer sections, in this exact order. Sections not listed here are removed from the customer report
    (section:what-the-school-decided, section:does-the-plan-match-the-testing, section:what-signing-means).

    1) id "section:the-short-answer", heading "The short version", blocks [], paragraphStyle "plain".
       templateDescription:
       "narrative: if check T0 is not SHOWN, start with one sentence that this plan's dates have passed and the
       parent may need the newer one. Then three short paragraphs. 1) What was decided and the main help, in two
       sentences at most. 2) The two or three most important things to look at, one sentence each
       (question:customer:L1 to question:customer:L3). 3) Exactly one sentence that starts with \"Before the
       meeting,\" and names the single most useful step. Include the person's worries (question:Q4) if given. Do
       not repeat numbers that later sections give. Do not advise a signature."

    2) id "section:what-happened", heading "What happened, step by step", blocks [], paragraphStyle "list".
       templateDescription:
       "narrative: the steps from the first request for testing to the plan starting, in date order, one
       paragraph per step, each one sentence that starts with the written date (chain:CH4, checks T1 to T9). Then
       one sentence on the dates the plan covers and, if check T0 is not SHOWN, that those dates have passed.
       Describe what happened; never say whether a timeline was legal or on time."

    3) id "section:what-the-testing-found", heading "What the testing found", blocks [], paragraphStyle "plain".
       templateDescription:
       "narrative: one short paragraph for each evaluation, in the order they were done (check:E2, check:P1,
       chain:CH1). For each: what it looked at, what it found in everyday words, any strength it names, and what
       the evaluator recommended. Give scores exactly as written. If no test names or standard scores are
       written, say so once and that it is a good thing to ask for."

    4) id "section:what-first-name-will-get", heading "What the plan gives {first name}", blocks [],
       paragraphStyle "plain". templateDescription: keep the 0.5.6 text of this section exactly, except replace
       "where the goal says she should be" with "where the goal says {first name} should be" and "baseline is
       where she starts" with "baseline is where {first name} starts".

    5) id "section:whats-missing", heading "What's missing, and why it matters", blocks [],
       paragraphStyle "numbered". templateDescription:
       "narrative: every important open item, most important first, one paragraph each, at most seven (checks
       that are not SHOWN, chain rows with a missing link, question:customer:L3). Each paragraph has two or three
       sentences: what is missing or unclear, why it matters for {first name}, and what to ask for. Consider:
       needs without a goal; a recommended teaching method the plan does not name; how the service minutes are
       split and which classes are missed; why the setting was chosen; where the parent's concerns are written;
       missing test names or standard scores; notices or rights papers not in the file; and whether the plan's
       dates have passed. Leave out anything the file shows is in place."

    6) id "section:before-the-meeting", heading "Before the meeting", blocks ["general_notes"],
       paragraphStyle "numbered", allowsGeneral true. templateDescription:
       "block general_notes (note:N6). narrative: three to five things the parent can do before the meeting, one
       paragraph each, most useful first. Tie each to this case where the file supports it, such as asking in
       writing for a missing record or for test scores. General advice is allowed here; prefer the guidance list."

    7) id "section:questions-to-ask-before-you-sign", heading "Questions to ask at the meeting",
       blocks ["questions"], paragraphStyle "plain". templateDescription:
       "block questions: check questions and standing questions together, at most seven, most important first
       (question:customer:L4). Questions for the next meeting. Do not advise a signature."

    8) id "section:before-you-sign", heading "Before you sign", blocks ["general_notes"],
       paragraphStyle "numbered", allowsGeneral true. templateDescription:
       "block general_notes (note:N1, note:N2, note:N3) (question:customer:L5). narrative: two to four things to
       check before signing, one paragraph each: that the parent's concerns are written into the plan, that the
       open items she asked about were answered in writing, how often she will see progress numbers, and that she
       can take the plan home to read first. If the file shows either, say in one sentence that consent to
       evaluate (check:T1) is separate from consent for services (check:T7, note:N1). Do not recommend signing or
       refusing. General advice is allowed here."

    9) id "section:what-to-ask-the-school-for": keep exactly as in 0.5.6.
    10) id "section:what-happens-next": keep exactly as in 0.5.6.
    11) id "section:words-used-in-these-documents": keep exactly as in 0.5.6.
    12) id "section:short-forms": keep exactly as in 0.5.6.

7b. persona:customer voice: add "guidance" (copy verbatim):
    [
      "Write a short note about your child at home: what is going well, what is hard, and what worries you. Email it to the team a few days before the meeting and ask them to add it to the plan.",
      "Ask for a copy of any draft plan before the meeting, so you have time to read it.",
      "You can bring someone with you to the meeting, like a friend, a relative or an advocate.",
      "Take notes at the meeting, or ask for a copy of the team's notes afterward.",
      "You don't have to sign at the meeting. You can take the plan home and read it first.",
      "Ask how often you will see progress numbers. Some parents ask for a short update every month.",
      "If you don't understand a word or a score, ask the team to explain it. That's part of their job.",
      "Ask for anything important in writing, and keep a copy of what you send."
    ]

7c. persona:professional voice: add "guidance": [] (empty).

------------------------------------------------------------------------------------------------
8. Tests
   - Contract: paragraphStyle and allowsGeneral validate and carry through; guidance validates (rejects
     "{first name}" and stray digits) and renders in the compiled Voice section.
   - Rendering: numbered → <ol>, list → <ul>, plain → paragraphs, in the web report and in print.
   - General guard: kept in an allowsGeneral section; dropped when the section doesn't allow it, when it names
     the subject, when it contains a number from the facts, when it contains a date, and beyond the caps.
     Counts are recorded. The "General advice" chip shows only with sources ON.
   - The prompt-v4 text contains no domain words (lint) and the planner accepts hive-write/4.
   - Write runs as an async job (or the existing path is shown to be async) and respects the new cap and timeout.
   - Pack 0.5.7: the customer section order and ids exactly as 7a; the removed sections are gone; the professional
     report deep-equals 0.5.6; the guidance list equals 7b; every guidance string is grade 8 or below.
   - Reading-grade test no longer checks avoidWords.

Run npm run typecheck, npm run lint, npm test -w apps/web, the contracts tests and
`python -m pytest infra/oracle/test_v4_planner.py -q`. Confirm `git branch --show-current` is
v7-1-parent-plan. Commit
"V7-1: parent report as a plan, guarded general advice, write prompt v4, Opus-ready limits; pack 0.5.7"
and push the branch. Do not merge.

Report: files changed, test results, whether write was already async and what you changed, and any string that
failed the reading-grade check (unchanged).
