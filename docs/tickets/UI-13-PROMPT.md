# UI-13 — Parent report: answer first, act easily, every IEP word explained, prints in full

Branch: create `ui-13-parent-report` from main (af72028 or later). Never work on main, never merge. No migration, no prompt change, no Oracle change, unless §1's publish step needs the pack catalog refreshed in Oracle. If it does, stop and say so. Hive Core stays domain-agnostic: no IEP words in code; all words come from the pack.

**Specs:**

- **`docs/prototypes/report-parent-v1.html`:** the report layout. Match it exactly, and follow the numbered notes at the bottom.
- **`docs/packs/iep-glossary-additions.json`:** 71 new IEP term definitions for the pack, written by Claude. Use them as written.

**What this accomplishes:** Today the parent report opens with:

- a "Show sources" checkbox;
- a title, then "You asked:" repeating that title;
- an "At a glance" table.

The useful parts (questions to ask, papers to request, the request letter) sit at the bottom. Red dots mark both "now" and "later". Jargon is only explained in a list at the end. "Print or save as PDF" produces **one page**.

This ticket:

- puts the short answer first;
- adds three shortcut tiles to the sections a parent acts on;
- makes sections readable, with tap-to-explain words;
- makes "Copy the questions" and "Copy a request letter" one click;
- explains **every** IEP word in the pack (128 after this ticket), not only those in the report;
- makes printing produce the whole report.

---

## §1. Pack: add the IEP words (edition 0.6.3)

1. Create `iep-us-federal` **0.6.3** from 0.6.2 the way earlier editions were made (new folder under `packs/drafts/iep-us-federal/v0.6.3`, identity version and description, a `changes` entry: "Adds 71 plain-language term definitions for parents.").
2. Add every term from `docs/packs/iep-glossary-additions.json` exactly as written (id, label, abbreviation, expansion, meaning, alsoWritten, match).
3. On the existing terms `term:abbr-pwn`, `term:abbr-sld`, `term:abbr-lre` and `term:abbr-fape`, add `"match": "expansion"`, so the spelled-out phrase ("prior written notice", etc.) is also recognised in text. Change nothing else in those terms.
4. Run the pack checks (`assert-packs-traced` and the pack tests) and publish 0.6.3 through the normal publish path (catalog included).
5. If any term fails a pack rule (length, banned words, reading grade), **stop and list them**. Don't rewrite them yourself.

**Report:** the edition folder, the check results, and whether publishing needs anything on the Oracle side.

## §2. Report layout (customer audience only)

Build the prototype exactly. The pro report doesn't change in this ticket, except where a shared component change is unavoidable; list those.

- **Report bar** (note 1):
  - the "Show where it says this" switch, which replaces the Show sources checkbox (same preference storage);
  - "Print or save as PDF".
  - Drop "You asked:" when the title is the pack title or equals the question.
  - On screen the report is no longer a warm card inside the panel. The paper look stays for print only.
- **Title and meta** (note 2), **the short version card** (note 3), **the shortcut tiles** (note 4) and **sections** (note 5):
  - dated step lists;
  - section spacing, which fixes today's collision between a section's last paragraph and the next heading;
  - body at 17px with a 680px line length.
- **Tap-to-explain words** (note 5):
  - Find pack terms in the rendered text by `label`, `abbreviation`, `alsoWritten`, and `expansion` when `match: "expansion"`.
  - Case-insensitive, whole words only, first use per section, never inside a quote or chip.
  - The popover shows the label (and the expansion for abbreviations) plus the meaning. It's keyboard-reachable (button with `aria-describedby`). No popover on phones under 760px: tapping scrolls to the word in Words to know.
- **Questions** (note 6), with "Copy the questions".
- **Papers to ask for** (note 7):
  - to-do and grey dots; no red;
  - "now" papers ticked, "later" papers unticked;
  - "Copy a request letter (n papers)" plus Preview. This replaces "Copy a request you can send" and "See the details".
- **Words to know** (note 8):
  - "Words in this report", then "All <pack> words (n)" with a "Find a word" search, A–Z letter headings and "Show all n words".
  - The short-forms block merges into it.
  - In print, the full list is always expanded.
- **Footer** (note 9), with the not-legal-advice line on customer reports.
- **Responsive:**
  - desktop: the right-hand contents list with scroll-spy (note 10);
  - tablet: a row of section chips (note 11);
  - phone: "Jump to" plus the context action in the action bar (note 12).
- **The tiles** pick sections by block type and position, as note 4 says. Never match heading text in code.

## §3. Print or save as PDF prints the whole report

Today printing produces one page. The likely cause is that the hive shell is `h-dvh overflow-hidden` and the report scrolls inside the work panel, so print only captures the visible box.

- Find the cause and fix it in print CSS. Under `@media print`:
  - every ancestor of the report gets `height: auto; overflow: visible; position: static`;
  - hide the sidebar, rail, top bar, search, phone tabs, action bar, Ask, the report bar and the contents/chips;
  - the report prints at full width on white;
  - links print as text;
  - source chips print as plain "(IEP p.1)" text;
  - the Words to know list prints fully expanded.
- Keep `ReportPrintChrome` (the printed header and footer with the stamp).
- Page breaks: avoid breaking inside a question, a paper row, a glossary entry or a dated step (`break-inside: avoid`). Section headings stay with their first paragraph (`break-after: avoid`).
- **Check:** a Playwright test renders the gallery report and calls `page.pdf()`.
  - It must produce **more than one page** for the long fixture.
  - The PDF text must include the last section and the footer.
  - Add this to ui:shots or as a separate script, and say which.

## §4. Gallery

- Add a gallery page `report-parent` with an IEP customer report shaped like the prototype (Maya), using 0.6.3 terms, with enough sections to need several printed pages.
- Keep the existing `report` (client, bankruptcy) and `report-pro` pages, and check that they still render.

## Tests and checks

**Tests:**

- term matching (label, abbreviation, alsoWritten, expansion; first use only; not inside quotes);
- the tile selection rules;
- the letter count follows the ticked boxes;
- the glossary search finds alsoWritten forms;
- "You asked" is hidden when the question equals the title;
- the print test from §3.

Run only the tests for files you change, plus the pack tests. Then `npm run build` and `npm run ui:shots` (add `report-parent` at 390, 820 and 1440). **Don't run the full suite.**

## Report back

- Branch, commit hash, pushed.
- §1: the edition and check results, and anything on the Oracle side.
- §3: the cause, and the page count of the gallery PDF.
- ui:shots result.
- Anything in the prototype you couldn't build as drawn.
