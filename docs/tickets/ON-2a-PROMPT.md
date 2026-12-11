TICKET ON-2a — Home page sign-up: "Who is this for?", the four cards up front, and a person's first hive

Depends on main 703648d (ON-1 merged).

WHAT THIS TICKET ACCOMPLISHES
Second onboarding ticket (design: project doc `claude/HiveForYou-PRO-ONBOARDING.md`; prototype
`prototype/new/HiveForYou-Onboarding-v5.html`, Home group: Home page, Sign up, Their hive). Today a new visitor presses Start and
goes straight to email sign-in; nothing asks whether they are here for themselves or for clients, and the four "what you can hive"
cards sit far down the page. After this ticket the home page has a clear Sign up, the four cards sit right under the box, and every
sign-up first answers one question, "Who is this for?", already chosen from what they typed. A person then lands in their new hive
with a line saying what it looks like and the papers that usually help; a professional goes to today's practice setup (ON-2b
replaces that screen with "Is this your practice?"). Invitation links never see the question (ON-1).

RULES
- Branch on-2a-signup (AB created and pushed it). Never commit on or push to main.
- UI: follow the prototype for the sign-up panel (both steps), the header and the cards, using the existing home page components
  and brand tokens. Where this ticket differs from the prototype, the ticket wins (differences are listed in §7).
  No black UI anywhere on the page (see §5). One filled button per screen. 44px targets on phones; visible focus; labels on inputs.
- No migration. No new environment variables. No feature flags. No new model calls (the guesses here are plain rules; the model
  version comes later). Hive Core code stays domain-agnostic: words that name a field live in content/front-page.ts or come from packs.
- Commit this ticket as docs/tickets/ON-2a-PROMPT.md (AB did).

------------------------------------------------------------------------------------------------
1. Header (SignedOutChrome)
   Right side, in this order: "What you can hive" (link to #domains, as today), "For professionals", "Sign in" (text link, opens the
   panel at the email step, no question), "Sign up" (button, opens the panel at the question). "Sign up" is the filled button except
   on the home page where the hero Start is visible: there it is the outlined button (one filled button per screen).
   "For professionals" now opens the panel at the question with "My clients" chosen (no longer scrolls to #pros).

2. The four cards up front (SignedOutHome, content/front-page.ts)
   a. Move the domains cards (resolveHomeDomains, same four entries, same badges: Ready now / Coming soon / Any document) to directly
      under the composer, in place of the "Try:" row. Remove TryPrompts and its test; keep tryPrompts' texts as the cards' prompts.
   b. Each HomeDomain gets `prompt` (the sentence that fills the box): iep = "I want to review my child's IEP before the meeting.",
      bankruptcy = "I'm getting my papers ready to file for bankruptcy.", medicaid = "I'm applying for Medicaid long-term care for my
      mom.", everything = "I got a letter and I want to know what it means and what to do.". Clicking a card fills the box with its
      prompt and focuses it (same behaviour as the Try chips today). Cards are buttons (keyboard and screen reader).
   c. Layout: 4 across at 1100px+, 2 across from 600px, 1 across on phones. Card: badge, title, one line of text (the existing text,
      shortened to one sentence where it is longer: keep the first sentence).
   d. The #domains section lower down is removed (the header link now scrolls to the cards). Keep the privacy line and the Maya
      example ("What you get back") below the cards, unchanged.

3. Composer outline fix
   AB's screenshot of production at 1920px shows the box's top and bottom lines running wider than the box and the side lines
   starting lower than the top, so the corners do not meet. Reproduce it in ui:shots at 1920 and 1440, find the cause (the
   .ring-brand / .ring-brand-on pseudo-element, or a separator above and below the textarea), and fix it so the composer is one rounded
   box: line-strong 1px at rest, the four-colour ring with lift on hover and focus-within (globals.css comment). Report the cause.

4. The sign-up panel (SignInPanel / SignInFlow / FrontSignInProvider)
   a. New first step "who", shown when the panel is opened by Start (with a draft), Sign up, For professionals or "Setting this up
      for clients?". Not shown for Sign in, for invitation links, or when the person is already signed in.
   b. Step "who": title "Who is this for?". When the box has text, a grey quote line shows its first 70 characters + "…" and
      " · N documents" when files are attached. Two option buttons (aria-pressed), as in the prototype:
        Me or my family — "Understand my own papers and get ready for what's next."
        My clients — "I'm a professional: a lawyer, advocate or case manager."
      Below them, one line in blue-deep saying why an option is chosen (or nothing). Continue (filled, full width) is disabled until
      an option is chosen. Close (×) keeps the draft.
   c. The pre-choice is a plain rule in content/front-page.ts (`WHO_HINTS`), not a model:
        My clients when the text contains (whole words, case-insensitive) any of: my client, my clients, our client, our firm,
          a client, debtor, on behalf of, attorney, paralegal, advocate for. Reason: "Chosen from what you wrote: it mentions a client."
        Me or my family when it contains any of: my son, my daughter, my child, my kid, my mom, my mother, my dad, my father,
          my wife, my husband, my partner, my parent, me, my. Reason "…it's about your family." for the family words,
          else "Chosen from what you wrote.".
        Client words win over family words. Opened from For professionals or "Setting this up for clients?": My clients, reason
          "You chose to set up your practice." Empty box: nothing chosen, no reason line.
      Changing the choice by hand clears the reason line.
   d. Step 2 is today's sign-in step (Google, Microsoft, email code), with title "Create your account" and the line
      "For you and your family. Free to start." or "For your practice. Free to start." and, under the email button,
      "Already have an account? Sign in" (switches to today's sign-in, createAccount false, no question).
      My clients → startClients true (today's path to /setup). Me or my family → startClients false (today's ensureSelfProfile path).
      The draft (text and files) is kept exactly as today (saveGuestDraft → MY_HIVES_CREATE_PATH).
   e. An existing account that signs up again: Me or my family with an existing 'clients' profile goes to next as today (no change of
      starting view); My clients with an 'own' profile goes to /setup as today.

5. No black on the page
   The professionals band (#pros) uses bg-ink. Change it to bg-mist with ink text and its button to the primary (blue-deep) button.
   Search the signed-out pages (home, privacy, terms, examples) for bg-ink / text-paper blocks and list any others in the report
   without changing them.

6. A person's first hive (PersonalHiveBoard, owner of a personal hive, before the first study exists)
   a. "Looks like" line: run selectPublishedDomainPack's scoring on the hive's request text alone against the published catalog
      (intentHints and documentHints, as the selection does), and take the best pack with at least 1 hit (display only; this never
      pins or selects a pack and never changes the study). Show: "**Looks like** a <pack practice-area label> question. We'll check
      once your papers are read." with "Got it" (dismiss, remembered per hive in localStorage with try/catch). No match: no line.
      The label is the pack's own display label (published catalog / pack title, short form). If no short label exists, use the
      HomeDomain title whose packIds contain the pack id; say which you used.
   b. "Papers that usually help": when that pack matched and the hive has no study yet, list that pack's customer papers (the same
      source DocumentRequestList / the Overview "papers to ask for" uses: documents with a customerRequest) with each paper's plain
      label and its "why" line, and an "Add" button that opens the hive's existing upload for that paper. No In/Missing badges in this
      ticket. When the first study exists, this list is not shown (the board's existing "what's missing" takes over).
   c. Personal hives only, owner only. Firm and client hives are unchanged.

7. Where this ticket differs from the prototype (ticket wins)
   - Cards replace the Try row (the prototype shows cards but the live page also had Try chips).
   - First hive: no In/Missing badges and no "That's right / Change"; just "Got it".
   - Share and the member landing already shipped in ON-1.

------------------------------------------------------------------------------------------------
TESTS AND CHECKS
- Only tests for files you change or add: WHO_HINTS rule table (each phrase, client beats family, whole words: "mymom" does not match,
  empty text), panel step order per opener (Start, Sign up, For professionals, clients link, Sign in, invitation), Continue disabled
  until chosen, startClients per choice, header button fill rule, cards fill the box, first-hive line and list shown/hidden rules.
- Domain-word lint: no new hits. `npm run build`, then `npm run ui:shots` (new shots: home with cards at 390/820/1440/1920, the
  panel's "who" step pre-chosen each way, the first-hive line and list).
- Don't run the full suite. Don't check CI. Push.

REPORT BACK
- Branch, commit hash, pushed. The composer outline cause and fix. Any other black blocks found (§5). The label source used in §6a.
- ui:shots result, changed and new shots.
- Anything in the prototype you could not follow, and why.

AFTER MERGE (AB)
No migration. Merge to main; test on the live site in a private window:
1. Home page: Sign up top right; four cards under the box; clicking Bankruptcy fills the box.
2. Type "my client got a notice of case" and press Start: "My clients" is chosen with the reason. Type "my son's IEP meeting is
   Tuesday", attach a PDF, press Start: "Me or my family" is chosen. Finish sign-up with a new +tag address: you land in your new hive
   with "Looks like a … question" and the papers that usually help.
