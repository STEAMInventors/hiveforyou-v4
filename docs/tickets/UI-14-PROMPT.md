# UI-14 — One PDF button, no blank last page, short forms back, Pro report cleanup

Branch: create `ui-14-report-polish` from main (e227dc8 or later). Never work on main, never merge. No migration, no prompt change, no pack change, no Oracle change. Don't invent UI. The parent report keeps the UI-13 prototype (`docs/prototypes/report-parent-v1.html`). The Pro report follows the rules below.

**What this accomplishes:** AB tested UI-13 in production and found four problems:

1. The PDF ends with an extra page that holds only the "Prepared with HiveForYou · Printed …" line.
2. The Report page shows **two** PDF buttons: the old "Save as PDF" in `ReportsPanel` and the new "Print or save as PDF" in the report bar.
3. The customer report lost its list of short forms. The `abbreviations` block, meaning the short forms found in the papers, is dropped in the parent layout (`PackReportSections.tsx` line 507), and "Words in this report" only matches words in the report's own text.
4. The Pro report never got the UI-13 clean-up:
   - It's still a warm card inside the panel, with the Show sources switch alone at the top.
   - "You asked:" repeats the title.
   - The last chips of a section run straight into the next heading.
   - Chips are cut to "Repayment plan (ame…".
   - "Ask now" uses a red dot, and "Missing: …" is red text.

---

## §1. One PDF button, through the entitlement check

- Remove "Save as PDF" from `ReportsPanel`.
- The report bar's "Print or save as PDF" is the only PDF button, on both customer and pro reports. It calls the same `checkEntitlementAction("export_pdf")` first, then `window.print()`, exactly as `ReportsPanel.printReport` does today. Move that function; don't copy it.
- The phone More menu item "Print or save as PDF" (`HivePhoneTabs.tsx`) uses the same function.
- The other `ReportsPanel` controls move **into the report bar**, on the left, in this order: the audience switch (Customer / Pro), "Back to latest" (when shown), "Generate again". Ask stays in the page header; remove the duplicate `SectionAskButton` here if the header already has Ask.
  - Desktop bar: [audience switch] [Back to latest] [Generate again] …… [Sources switch] [Print or save as PDF].
  - Tablet: the same, with the short labels ("Sources", "Print").
  - Phone: the audience switch sits under the Jump to bar, full width. Generate again goes in More.
- **Test:** exactly one element with the accessible name "Print or save as PDF" on the report page, at 390, 820 and 1440.

## §2. No blank last page

- The trailing "Prepared with HiveForYou · hiveforyou.com · Printed <date>" from `ReportPrintChrome` prints **inside the report footer block** (one line under "This explains your papers…"), not as a separate element after the report.
- Remove any `min-height`, bottom padding, `page-break-after` or empty wrapper after the footer in print.
- **Print check (ui:shots):**
  - the last PDF page must contain report text besides the footer, meaning more than 200 characters of text;
  - no page may have less than 100 characters of text.
  - Do this for `report-parent` and `report-pro`.

## §3. Short forms back on the customer report

"Words to know" on the customer report has three parts, in this order:

1. **"Short forms in your papers"**: the rows of the `abbreviations` block (`buildAbbreviationRows`, which already finds short forms in the papers *and* the report). Show them as the same two-column list: "**FAPE** · Free appropriate public education", then the meaning. Hidden if there are none.
2. **"Words in this report"**: as now, but without entries already shown in part 1.
3. **"All IEP words (n)"**: as now (search, A–Z, Show all; fully printed).

- Remove the `parentLayout` skip for `abbreviations` at `PackReportSections.tsx:507`. Render the block inside Words to know instead of as its own section.
- The section list (contents, chips, Jump to) shows "Words to know" once.
- **Tests:**
  - a fixture whose papers mention "FAPE" and "LRE" but whose report text doesn't still lists both under "Short forms in your papers";
  - no word appears twice across parts 1 and 2.

## §4. Pro report clean-up

Apply these UI-13 rules to the **pro** report too. Keep the pro density and wording:

1. **Report bar** as in §1, with the switch labelled "Show sources" (the pro wording).
2. **No warm card inside the panel** on screen. The paper look stays for print only. Same 1080px column, same contents list on the right.
3. **"You asked:"** only when the question differs from the title. The test from UI-13 covers both audiences.
4. **Section spacing:** 40px above each section heading, always, including after a row of chips. Today "Open issues for confirmation" chips touch "Where the documents disagree".
5. **Chips:**
   - Allow up to **220px** on desktop and 160px on phone before truncating.
   - Use the document's short display name when it has one (the same name the Documents table shows), plus " · p.N".
   - Repeated chips of the same document and page in one paragraph collapse into one.
6. **Colour (§8b):**
   - "Ask now" uses the to-do dot, and "Later" the grey dot. Never red.
   - "Missing: <document>" under a row uses `todo-fg` text with the to-do dot. Red (`--error`) is only for real errors.
7. **"What the documents show" table:**
   - Keep it.
   - On phones under 760px, each row stacks: state pill, then the label, then the values with chips.
   - No horizontal scroll.
8. **Print:**
   - Same rules as the customer report.
   - The table prints with a repeated header row (`thead { display: table-header-group }`) and `break-inside: avoid` per row.

## §5. Gallery and checks

- Add `report-pro` to the print check in §2.
- In the `report-parent` fixture, add papers that mention FAPE and LRE, for §3.
- ui:shots at 390, 820 and 1440 for `report-parent`, `report-pro` and `report`.
- Run only the tests for files you change, then `npm run build` and `npm run ui:shots`. **Don't run the full suite.**

## Report back

- Branch, commit hash, pushed.
- The PDF page counts for `report-parent` and `report-pro`, with confirmation that the last page has report text.
- ui:shots result.
- Anything you couldn't do as written.
