TICKET UI-5 — One product: one inset work panel on every page, phone/tablet/desktop layouts, plain words, one next step
per page, Ask as a drawer, colour by meaning, finished states, Documents as a library, visual Timeline, and the small
fixes from the Dec 7 UI/UX review

WHAT THIS TICKET ACCOMPLISHES
The Dec 7 UI/UX review found that HiveForYou's core is strong (page-tied evidence, the report, the professional hive
list, the client phone page) but the layer around it is uneven: pages are framed differently so the hive heading jumps
between tabs; the menu changes names between views; internal words (Study v4, revision, Accepted, Pro, Ask AI, Hive
Board) reach parents; several pages do not say what to do next; the assistant takes a third of the Board; loading and
empty states are plain. This ticket fixes all of that in one pass. It replaces the UI-HEAD-1 ticket (do not use that
branch if it exists). No data model, API, SQL, prompt, pack or Oracle change: every number, list and action on these
screens already exists; this ticket rearranges, renames and restyles them.

Review doc: https://claude.ai/artifact/YcGC7hgswdJFVcM4un6pPQ
Mockups (Parent overview, Professional board with the Ask drawer, Documents library):
https://claude.ai/artifact/HXvmWh1BQP3uZgbYR7ntoG — match their hierarchy, order and copy. Where they differ from this
ticket, the ticket wins: the mockups show white cards on grey, but §1g (one inset panel, hairlines inside) and §1h
(phone and tablet layouts) decide the structure; the brand guide and tokens decide exact colours and fonts.

RULES
- Branch ui-5-polish (already created). Do NOT commit on main. Do NOT merge.
- No new backend behaviour. If a part of this ticket needs data the page does not load today, do the part that works
  with what is loaded, and list the gap in the report. Never add a query to make a screen look like the mockup.
- Route paths and section keys stay the same (board, documents, study, timeline, reports, tables, audit, notes). Only
  labels change.
- Hive Core stays domain-agnostic; the domain-word lint must pass unchanged.
- Parent-facing strings grade 8 or below. No "AI" in labels or badges, no sparkles, no exclamation marks. One honest
  line about what the assistant is stays (§4c).
- Reuse the UI kit (components/ui) and tokens. Extend a kit component only when two or more pages need the change;
  list every extension in the report.
- Work in the order of the sections below and commit at the end of each section (one commit per section, message
  "UI-5 §<n>: <title>"), so review can follow it. Push once at the end.

------------------------------------------------------------------------------------------------
§1 One page frame (from UI-HEAD-1)

1a. WorkspaceShell.tsx: one exported constant HIVE_MAIN_FRAME for the main column:
    "flex w-full flex-1 flex-col gap-4 px-4 py-5 min-[1100px]:px-8 min-[1100px]:py-7 min-[1100px]:pb-16"
    Left-aligned (no mx-auto). It is the inner padding of the §1g panel on desktop and tablet, and the page padding on
    phones (where px-4 applies). Width cap: Board max-w-none, every other section max-w-col-wide. The cap is the only
    difference. Do not touch the clientFirmHive branch (the narrow client view).
1b. The hive loading state uses HIVE_MAIN_FRAME, so the heading does not move when a page finishes loading.
1c. `scrollbar-gutter: stable` on the element that scrolls hive pages (name it in the report).
1d. Remove page-level centring under the frame (keep the max widths): reports/page.tsx (max-w-col-read wrapper),
    HiveTeamNotesPanel.tsx, HiveHome.tsx ("mx-auto w-full max-w-col-read" branch), study/page.tsx and
    findings/PersonalFindingsStudy.tsx empty states, DocumentsPanel.tsx. report-layout.tsx is shared: add
    `align: "center" | "start"` (default "center") and pass "start" inside the hive workspace. Search the workspace for
    any other page-level wrapper with mx-auto / justify-center directly under the frame; fix and list them.
1e. Title row. HiveWorkspaceHead stays the page's only h1. Every section renders, directly under it, the same
    SectionHead component (new, components/workspace/SectionHead.tsx): optional breadcrumb, section title as h2
    (Outfit 600, 20px), optional one-line meta (13px ink-3), and an action slot on the right (one primary button,
    up to two secondary). Use it on every section, including the three Tables pages (replace their HivePageHead;
    "Tables › <title>" breadcrumb on New table and on a table). A section that has no action passes none.
1f. Type scale inside hive pages: four sizes only — hive title (h1, existing), section title 20, body 15, meta 13 —
    plus the overview sentence (§3, Outfit 500, 22–24). Numbers and dates in lists and tables use tabular-nums.
    Remove other sizes you meet in the files this ticket touches.

1g. Inset work panel (desktop and tablet; replaces any card-on-grey layout):
    - The top bar and the left menu sit on the canvas (mist) with no borders of their own except the menu's existing
      right edge, which is removed. All section content sits in ONE white panel: background paper, 1px border
      line-strong, radius 14px, no shadow; gap 8px from the menu, the top bar and the window's right/bottom edge on
      ≥1100px; 8px on tablet. The panel scrolls inside itself; the canvas does not scroll.
    - Inside the panel: no bordered cards. Sections are separated by the SectionHead, 24–32px of space and 1px `line`
      hairlines. Lists (Next steps, Documents, hive list, Tables list, Audit trail, Team notes) are rows with a `line`
      divider between rows, no outer box. The one tinted block allowed is the Overview sentence block (§3): background
      mist, radius 12px, no border.
    - The report keeps its paper sheet (page-warm, its own soft edge) inside the panel. The Tables grid keeps its
      bordered box (it is a spreadsheet).
    - Floating layers: the Ask drawer, the cell panel, the columns panel, menus and dialogs float above the panel
      (shadow-pop, 1px line-strong border on their open edge). Never more than one floating layer plus a menu.
    - Borders that sit on the canvas use line-strong; borders inside white surfaces use line.
    - The hive list (/hives) and the Tables pages use the same panel.

1h. Phone and tablet layouts. Three layouts, by width: phone < 760px, tablet 760–1099px, desktop ≥ 1100px (today
    everything under 1100px gets the phone layout).
    Phone (< 760px):
    - No inset panel: content edge to edge on paper, hairlines between sections, 16px side padding.
    - Header: logo mark, hive name (truncated), a search icon (opens search full screen), avatar. 56px tall.
    - A bottom tab bar replaces HiveSectionTabs: five slots, icon + label, 56px plus the safe-area inset
      (env(safe-area-inset-bottom)). Parent: Overview · Papers · Found · Report · More. Pro: Overview · Documents ·
      Findings · Report · More. "More" opens a sheet with the remaining sections (Timeline, Tables, Team notes,
      Activity/Audit trail) per audience. Labels come from ui-words (short forms added there).
    - A sticky action bar above the tab bar carries the section's primary action from SectionHead (e.g. "See what's
      missing", "Add papers"); SectionHead hides its primary button on phones so it is not shown twice.
    - Ask drawer, cell panel, columns panel and export menu open as bottom sheets (drag handle, up to 92% height,
      swipe down or Escape closes).
    - Tables grid: horizontal scroll inside its box with the tick-box and first visible column sticky; tapping a row
      number opens a row sheet listing every visible column's value with its quote and chip.
    - Report: single column; the contents rail becomes a "Jump to" select at the top.
    - Upload buttons (Add, Add papers, Add a clearer copy) use `accept` plus `capture="environment"` for images on
      phones so the camera is offered first, with the file picker still available.
    Tablet (760–1099px):
    - Inset panel (§1g) with 8px gaps.
    - The left menu becomes a 72px rail: icon above a short label (11–12px), active item highlighted; a toggle at the
      bottom expands it to the full 232px menu over the panel (overlay, Escape closes). Never the phone tabs.
    - Ask drawer: overlays the panel from the right, 400px in landscape, full width in portrait.
    - Overview and Documents: two columns in landscape, one in portrait (container queries or width breakpoints).
    Every size:
    - Every tappable target ≥ 44×44px; text ≥ 15px for reading and ≥ 13px for labels.
    - Anything shown only on hover (row actions, cell tooltips, chip previews) has a tap equivalent (a visible "…"
      button or the row itself).
    - The page never scrolls sideways; only the Tables grid and wide report tables scroll inside their own box.
    - The composer and Ask input stay above the on-screen keyboard (visualViewport-based offset or the
      interactive-widget=resizes-content viewport setting; state which in the report).
    - Rotating or resizing keeps the open drawer, its tab, the selected cell and the scroll position.

------------------------------------------------------------------------------------------------
§2 Words and menu

2a. New file apps/web/src/lib/ui-words.ts: every label and recurring phrase below lives here, keyed by audience
    ("parent" = own personal hive viewer; "pro" = firm staff on a client hive or a professional starting view; "client"
    = invited client). Components import from it; no copy of these strings elsewhere.
2b. Menu labels and order (section keys unchanged):
    | Section | parent | pro |
    | board | Overview | Overview |
    | documents | Your papers | Documents |
    | study | What we found | Findings |
    | timeline | Timeline | Timeline |
    | reports | Report | Report |
    | tables | (hidden) | Tables |
    | notes | (hidden) | Team notes |
    | audit | Activity | Audit trail |
    Update HIVE_MENU_NAV, HIVE_SECTION_LABELS, the mobile tabs, breadcrumbs and page titles to read from ui-words.
2c. Replace these phrases everywhere a parent or client sees them (search the components; list every file changed):
    - "Study v<N> · Accepted", "Study v<N>, accepted <date>", "Accepted Study v<N>", "Study revision <N> — open study",
      "From study revision <N>" → parent: "Checked <Mon D>"; pro: "Checked <Mon D> · <n> documents since" (omit the
      clause when 0). The "Open the study" button goes away on the parent Overview (the menu has What we found).
    - "Pro" as a noun ("your Pro", "Pro requests", "No requests from a Pro yet") → the professional's first name when
      known, else "your professional".
    - "Ask AI (private)" / "Ask AI — Private" → "Ask about your papers"; "Pro Conversation (shared)" / "Pro
      Conversation — Shared" → "Messages with <first name>" (or "Messages with your professional").
    - "AI assistant" badges → removed (see §4c for the one disclosure line).
    - "Hive Board" → "Overview".
    - Staff-only words stay for pros where they are precise (Audit trail, Findings).
2d. A test scans the parent and client components (list them in the test) for: /Study v\d/, /revision/i, /\bPro\b/,
    /\bAI\b/, /Hive Board/, and fails on a match in rendered copy (ignore code identifiers and comments).

------------------------------------------------------------------------------------------------
§3 Overview pages

3a. Parent Overview (PersonalHiveBoard.tsx), per the "Parent overview" mockup:
    - SectionHead: no title text (the hive h1 is enough); meta "Your hive · <n> papers · Checked <Mon D>"; right side:
      people avatars (initials, max 4, +N) and "Invite" (secondary) — this replaces "People in this hive" and "Share
      with a professional" inside the card.
    - Lead card: one sentence + one primary button + one secondary link. Sentence built by a pure function
      `parentOverviewSentence(summary)` (lib, unit-tested), from data the page already has:
        reading in progress → "We're reading your papers. <done> of <total> are done."
        no papers → (empty state, §5)
        otherwise → "Your papers are read." then, in order, only the clauses that apply:
          missing: 1 → " One thing is missing." / n → " <n> things are missing."
          to review: 1 → " One thing needs your eye." / n → " <n> things need your eye."
          still to come: 1 → " One paper is still to come." / n → " <n> papers are still to come."
          none of the three → " Nothing is missing."
      Primary button: missing > 0 → "See what's missing" (What we found, missing filter); else to review > 0 → "See
      what needs your eye"; else "Read the report". Secondary link: "Read the report" unless it is the primary.
    - The lead block is the mist-tinted block from §1g (not a card). Below it, sections inside the panel separated by
      hairlines (the mockup's white cards become these sections), two columns on desktop and tablet landscape, one
      column otherwise: "What's missing" (top 3 missing items with their page chip,
      "All <n>" link), "Questions to ask" (if the page has the questions the parent report shows; else a card that
      says "Your report lists the questions to ask." with a "See questions" link to the report section — report which
      you could do), "What we need from you" (open requests with Add; "Everything else is in." when none), and
      "Messages with <first name>" (latest message, time, unread pill, "Reply" opens the Messages tab of the drawer,
      §4). Remove the stats card (the three tiles and the unlabeled bars) and "My work and Pro requests".
3b. Professional Overview (HiveHome.tsx staff path), per the "Professional board" mockup:
    - Keep the opening sentence exactly as it is computed today.
    - Order: sentence card (with the four status links) → Next steps → Client requests → anything else the page shows
      today (people, notes) after those.
    - Next steps rows: the whole row is one link/button to the item (opens the evidence as today); show the status pill,
      title, one meta line, and the item's first page chip on the right. Remove the per-row "Look at it" button; keep
      "Write the request" as the row's text action only for missing items.
    - Client requests: when all groups are 0, one line card "Nothing waiting on you or on <client first name>." with
      "Add a request" (secondary). When any group has items, keep the groups, but hide a group whose count is 0.
    - The right-hand assistant column is removed from the page body (it becomes the drawer, §4). The main column takes
      max-w-col-read (760px) and stays left-aligned.
    - Meta under the hive title: "<hive description> · Checked <Mon D> · <n> documents since".

------------------------------------------------------------------------------------------------
§4 Ask drawer and messages

4a. New AskDrawer (components/hives/AskDrawer.tsx): right-hand panel, 400px wide on ≥1100px (pushes nothing; overlays
    with a light scrim under 1100px), a full-height bottom sheet under 760px. Focus moves into it on open; Escape, the ×
    button and the scrim close it; focus returns to the opener. Two tabs: "Ask" (the existing assistant thread and
    composer, moved here unchanged in behaviour) and "Messages" (the existing people conversation for this hive, moved
    here unchanged). Parent wording: "Ask about your papers" / "Messages with <name>"; pro: "Ask about this hive" /
    "Messages with <client first name>". Hide "Messages" when the hive has no conversation with another person.
4b. Opening it: (1) an "Ask" button in the SectionHead action slot on Overview, What we found, Timeline and Report
    (secondary); (2) the header search: when the typed text ends with "?" or starts with how/what/when/where/why/who/
    which/is/are/can/does/did/do, the first result row is "Ask: <text>", which opens the drawer with the question sent;
    (3) "Reply" on the Messages card opens the Messages tab. The drawer's open state and tab survive moving between
    sections of the same hive (keep it in the existing WorkspaceChromeProvider or similar).
4c. Under the Ask composer, one line: "Answers come only from the papers in this hive and can be wrong. Check the page
    chips." (pro: "…documents in this hive…"). This replaces every "AI assistant" badge. The assistant's own name, if the
    firm set one, stays as the thread's speaker name.
4d. Remove HiveBoardMessaging's tab block from the parent Overview and the assistant column from HiveHome; the AskBar on
    narrow screens becomes an "Ask" button: on phones it sits at the right end of the §1h sticky action bar; on tablet it
    stays in SectionHead.
4e. Client view (ClientHome): layout unchanged; when there is an unread message, the messages section renders above the
    Ask section. Client copy shows only "<n> things left to send" style counts, never "to review" or "missing" counts.

------------------------------------------------------------------------------------------------
§5 States: loading, reading, empty, error

5a. Loading: a loading.tsx (or Suspense fallback) for every hive section that renders skeleton blocks in the real
    layout — the hive title row, SectionHead, and the section's main blocks — inside HIVE_MAIN_FRAME. No spinner as
    the only content. Respect prefers-reduced-motion (no shimmer then).
5b. Reading: while documents are being read, the parent Overview lead card shows the reading sentence (§3a), a thin
    progress bar with "<done> of <total>", and the list of documents ticking from "Reading…" to "Read" (use the existing
    read progress data and poll the page uses today). The pro Overview shows the same progress line under its
    sentence.
5c. Empty states (use TabEmptyState; one title, one line, one action; exact copy, parent / pro):
    | Overview, no papers | "Add your first paper" / "Add documents" · "We read every page and tell you what's missing." · Add papers / Add documents |
    | Your papers / Documents, none | same as above |
    | What we found / Findings, no study yet | "Nothing to show yet" · "This fills in once your papers are read." · Add papers (parent) / Add documents (pro) |
    | Timeline, no dated events | "No dates found yet" · "Dates from your papers appear here in order." · no action |
    | Report, none | "No report yet" · "Your report is written once your papers are read." · (existing generate action if any) |
    | Tables, none | "No tables yet" · "Build a table from this hive's documents. Every cell shows its page." · New table |
    | Team notes, none | "No notes yet" · "Notes here are seen only by your team." · (composer stays below) |
5d. Errors: every hive section's error.tsx uses one HiveSectionError: "This page didn't load." + "Try again" (reset) +
    a quiet "Reference <correlation id>" when one exists. No raw error text.

------------------------------------------------------------------------------------------------
§6 Documents as a library (DocumentsPanel and DocumentsSourceLibrary), per the "Documents library" mockup

6a. A table: Document (file or display name, with a second line for issuer/account when the page has it), Kind,
    Covers (the period or date the document covers), Pages (right-aligned), Added ("<who> · <Mon D>"), Status ("Read",
    "Reading…", "<n> pages unreadable", "Could not read"). Use only fields the page loads today; drop a column whose
    data is not there and say so in the report. Rows link to the document viewer.
6b. Above the table: filter chips "All <n>", one per kind present (max 5, then "More"), and "Needs attention <n>"
    (unreadable pages or failed reads); a text filter on the right. Sort by clicking a header (Document, Kind, Covers,
    Added; default Added newest first).
6c. Unreadable or failed rows: the status cell carries the action — pro "Ask for a clearer copy" (opens the existing
    request composer prefilled with the document name), parent "Add a clearer copy" (opens the existing upload).
6d. "Still to come" (DocumentsStillToCome) sits under the table as one dashed card: "Still to come: <n> records",
    the list in one line, and for pros "Remind <first name>" which opens the existing request composer prefilled with
    those items (no new sending path).
6e. Replace "Review missing content" with "Pages we could not read (<n>)" and "Show analysis progress" with the
    reading progress line (§5b). "Add documents" / "Add papers" is the section's primary action.

------------------------------------------------------------------------------------------------
§7 Timeline, Findings, Report, Audit trail, Team notes, search, sign-in

7a. Timeline (HiveTimelinePanel): a vertical timeline — a 2px line on the left, a dot per event, the date in a fixed
    column (tabular-nums), year separators, the text and its page chip. A "Today" divider between past and future
    events; future events get a honey "Ahead" pill. For pros, the SectionHead action "Export as a table" links to
    /tables/new?describe=<urlencoded "One row per dated event: date, event, what happened, document"> and the Tables
    builder (TableBuilder) prefills its textarea from `describe` (stage 1, not auto-submitted).
7b. Findings / What we found: titles and labels from ui-words; the "Accepted Study v<N> · Findings describe…" line in
    FindingsPageView becomes the §2c meta plus the existing disclaimer sentence on its own line.
7c. Report: a sticky bar at the top of the report column (below the SectionHead, sticks on scroll) holding the actions
    the report already has (Show sources, regenerate, any download) and the §4b "Ask" button. "From study revision <N>"
    → "Based on <n> documents · checked <Mon D>".
7d. Audit trail / Activity: two columns (date 120px, what happened); "Study versions" collapses into a Disclosure
    "Earlier checks (<n>)", closed by default.
7e. Team notes: show note times as "Oct 25, 10:00 AM" (local), never the raw ISO string (HiveTeamNotesPanel renders
    note.createdAt as is today).
7f. Header search (HiveOmni): with an empty query, show up to six rows: "What's missing" (opens the missing list),
    "Dates ahead" (Timeline scrolled to Today), and the hive's three most recent documents; then the §4b Ask row when
    the query is a question. Group results under small headings (Documents, Findings, Timeline, Tables) when there are
    results of more than one kind.
7g. Sign-in (SignInFlow): the email input uses the kit's text input style (the current field shows its left and right
    borders cut). Fade the honeycomb background pattern to at most 3% opacity, or remove it if it is one decorative
    layer.
7h. Signed-out home: the composer's rainbow ring shows only on focus (rest state: 1px line border); "Setting this up for
    clients?" becomes a quiet text link to the right of "Start" inside the composer's bottom row (wraps under it on
    phones). No other home changes in this ticket.

------------------------------------------------------------------------------------------------
§8 Professional density
    In pro views only, list rows (Next steps, Documents table, Tables list, hive list) use 13.5px body and 40px row
    height; parent views keep 15px and 48px. One helper (e.g. `useDensity()` reading the same audience as ui-words).

------------------------------------------------------------------------------------------------
§8b Colour: neutral by default, one accent, status only where it means something
    The palette stays; how the UI uses it changes. Principle: blue means "you can click this"; status colour appears
    only on items that need attention; the four honeycomb colours are for the logo and the focus ring, not decoration.
    a. Tokens (apps/web/src/app/globals.css):
       - `--ink-3`: #6b737d → #626a74 (meta text must reach 4.5:1 on mist as well as on white).
       - Define `--canvas: var(--mist)` and `--color-canvas`, and add `canvas` to the Tailwind colours: `bg-canvas` is
         used in WorkspaceShell and MyHivesPanel today but no token exists, so it does nothing.
       - One evidence yellow: `--color-honey-chip` → var(--cite), `--color-honey-chip-border` → var(--cite-ring),
         `--color-honey-chip-hover` → #fee9a0. Every page chip, quote highlight and SourceRef uses the cite colours.
       - New status tokens (add to the existing needs/changed/missing/checked set):
         `--review-bg: #eef1f4` (hover), `--review-fg: var(--ink)`, `--review-dot: var(--blue)` (drawn as a ring);
         `--todo-bg: var(--honey-wash)`, `--todo-fg: var(--honey-deep)` (a parent's to-do);
         `--error-bg: var(--coral-wash)`, `--error-fg: var(--coral-deep)` (real errors, always with an icon).
    b. Roles (apply in StatusDot, status pills, list rows, summaries, chips — every component this ticket touches and
       every use of the kit's status components):
       | Meaning | Before | After |
       | Action, link, selected menu item, focus | blue | blue (only) |
       | To review | blue text / blue dot | review pill: ink text on review-bg, small blue RING dot (not filled) |
       | Changed / a value to pick | honey | unchanged |
       | Missing — pro | coral | unchanged (missing-bg / missing-fg) |
       | Missing — parent | coral | todo-bg / todo-fg, wording "needs you" style (e.g. "1 thing missing" stays the text) |
       | Error (load failed, upload failed, could not read) | coral | error-bg / error-fg with a warning icon |
       | Checked / done / read | green dot + green text | plain ink-2 text, no dot; a leaf check icon only in tables where a column of states must scan |
       | Progress | segmented green bars | one 4px bar: track line, fill ink (pro) or blue (parent), with "<done> of <total>" |
       | Logo colours | logo, status, composer ring | logo and the focus ring only |
       Status words that are links (e.g. "4 to review" in the overview sentence card) are ink text with an underline on
       hover, not blue, so a status never looks like a button and a button never looks like a status.
    c. Professional views (pro audience, §8): ink on paper, no coloured dots on rows that are fine; colour only on
       review rings, changed/pick, missing and errors. Parent views may keep the leaf check on "Read" in Your papers.
    d. Borders follow §1g: one panel border per page in line-strong (line on mist is only ~1.16:1 and nearly
       invisible); hairlines inside white surfaces in line; no card that relies on shadow alone; shadows only on
       floating layers.
    e. Signed-out home: the composer's rainbow ring only on focus (already §7h); the "Ready now / Coming soon" badges use
       review/changed styles, not green.
    f. No hard-coded hex colours in components touched by this ticket (the few today — #C9CED4, #DADEE3, #D3D7DD,
       #C9CED6, #C2C8D0 — become `line` / `line-strong`). No dark mode in this ticket.

------------------------------------------------------------------------------------------------
§9 Tests
- Frame: for board and each other section, the main frame has the same classes except the width cap; never mx-auto.
- Inset panel (§1g): one panel element per hive page with the line-strong border; no bordered card inside it except
  the Tables grid box; the report sheet keeps page-warm.
- Layouts (§1h): at 390px the bottom tab bar renders with the audience's five slots and "More" lists the rest; the
  sticky action bar shows the section's primary action and SectionHead hides it; at 820px the rail renders (not the
  tabs) and expands as an overlay; at 1440px the full menu renders; drawers render as bottom sheets at 390px; upload
  inputs carry capture on phones.
- Screenshot check: a script, scripts/ui-shots.mts (`npm run ui:shots`), starts the app, opens every page in the dev
  gallery at 390×844, 820×1180 and 1440×900 with Playwright (already a dev dependency if present; otherwise add
  @playwright/test as a dev dependency and say so), saves PNGs under eval/ui-shots/<width>/ (git-ignored), and fails
  when any page's document scroll width is larger than its viewport width or when any button, link or input inside
  the main content is smaller than 44×44 at 390px. Add gallery pages for the screens this ticket changes that the
  gallery does not cover yet (Documents library, Timeline, Tables run, a signed-in Overview for parent and pro) using
  fixtures, so the check covers them. Run it and paste its summary (pages × widths, failures) in the report.
- SectionHead: one h1 per hive page (render each section page's head in a test); Tables breadcrumb.
- ui-words: menu labels per audience; the §2d copy scan.
- parentOverviewSentence: every branch and singular/plural; primary button choice.
- Parent and pro Overview order and content (stats card gone; requests collapse; rows clickable).
- AskDrawer: open from button, from a question in search, from Reply; Escape and focus return; tab persists across
  sections; Messages tab hidden with no conversation; disclosure line present; no "AI assistant" text.
- States: each section's loading renders skeletons inside the frame; each empty state's copy; HiveSectionError.
- Documents: columns present for loaded fields; chip filters; sort; needs-attention action per audience.
- Timeline: Today divider and Ahead pill with a fixed clock; Export link and builder prefill from `describe`.
- Team notes date format; search empty-state rows; sign-in input class.
- Colour (§8b): a contrast test computes WCAG ratios for every fg/bg token pair used for text (ink-3 on white and on
  mist ≥ 4.5; each status fg on its bg ≥ 4.5; white on blue-deep ≥ 4.5) and fails below; StatusDot renders the review
  ring, no dot for checked, the parent missing style for the parent audience; `bg-canvas` resolves; no hex literal in
  the touched components (a simple scan).
- Existing tests updated only where they assert the old copy or classes.

§10 Docs: docs/HiveForYou-NEXT.md — a UI-5 section: what changed, the ui-words file, the drawer, and "no backend change".

Run npm run typecheck, npm run lint, npm test (state counts; the known domain-mapping-investigation-schedule failure
and full-suite timeouts may remain), npm run build. Confirm `git branch --show-current` is ui-5-polish. Push the
branch (one commit per section). Do not merge.

Report: files changed per section; the scrolling element (§1c); every centring wrapper removed (§1d); every phrase
replaced (§2c) with file names; any part you could not do with the data the page already loads, and what is missing;
UI kit extensions; every token changed or added (§8b); the keyboard approach (§1h); the ui:shots summary; test counts.
