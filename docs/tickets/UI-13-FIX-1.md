# UI-13 fix 1 — print is broken (95 pages, one word per line); a few screen details

Branch: `ui-13-parent-report`. One commit on top of 0d18d8c. Do not merge. Run only the tests for files you change, then `npm run build` and `npm run ui:shots`, then push.

**What this fixes:** Claude generated the gallery PDF from `report-parent` (Chrome, Letter). The 95 pages aren't mostly the word list. **The whole report prints in a column one or two words wide**, so every section runs to many pages. In detail:

- the title wraps word by word;
- the shortcut tiles collapse into overlapping text;
- the running header sits on top of the first lines;
- the footer reads "Page 0" on every page.

The ui:shots print check passed because it only looks for page count > 1 and the last section's text. On screen the layout is close to the prototype, with a few gaps listed in §3.

---

## §1. Fix the print width

1. Find which ancestor squeezes the report in print. Likely candidates:
   - the report grid keeping its 200px contents column (or a `min-content` track) after the contents list is hidden;
   - a flex child with `w-0` / `min-w-0` and no basis;
   - the 1080px column wrapper picking up a print width of 0.
2. **Under `@media print`:**
   - the report root and every ancestor are `display: block; width: auto; max-width: none; min-width: 0; height: auto; overflow: visible; position: static`;
   - the report grid becomes a single column;
   - the contents list, chips and the report bar get `display: none`, not just `visibility: hidden`;
   - the tiles print as a simple 3-column row or are hidden. **Hide them in print**: the sections themselves follow.
3. **Page box:** `@page { size: auto; margin: 18mm 16mm 20mm; }`. The running header and footer from `ReportPrintChrome` must not overlap the body:
   - either put them in `@page` margin boxes (`@top-left`, `@bottom-left`, `@bottom-right` with `counter(page)`, which Chrome supports);
   - or remove `position: fixed` and print the header once at the top and the footer once at the end.
   Pick one and say which.
4. **Page numbers:** with margin boxes, "Page n of N" via `counter(page)` / `counter(pages)`. Otherwise drop the page number. Never print "Page 0".
5. **Body text in print:** 11.5pt, line-height 1.5, ink on white. Headings stay with their next block (`break-after: avoid`). Rows, questions, steps and glossary entries use `break-inside: avoid`.
6. **Word list in print:**
   - "Words in this report" prints in full.
   - "All IEP words" prints in **two columns** (`columns: 2; column-gap: 10mm`) at 10pt, each entry `break-inside: avoid`.
   - The search box and the Show all button are hidden.

## §2. A print check that catches this

Strengthen the ui:shots print check for `report-parent` (Chrome, Letter):

1. Extract the PDF text, or use `page.evaluate` under `emulateMedia({ media: "print" })`. The report title must render on **one or two lines** (its element's height < 3 × its line height), and the widest paragraph's width in print must be **≥ 450px**.
2. The page count must be **≤ 25** for the fixture. Report the actual count.
3. No page text may contain "Page 0".
4. Keep the existing checks (last section present, footer present).

## §3. Screen details

1. **Empty sections are hidden.** "What the testing found" and "What's missing, and why it matters" render as a heading with nothing under it. A section with no paragraphs, blocks or items doesn't render, and doesn't appear in the contents, chips or Jump to.
2. **`general_notes` and plain-list sections use the report prose style** (17px, 1.65, 680px). Today "Before the meeting" and "Before you sign" are 14.5px.
3. **"Copy the questions" is a normal inline button** (auto width). Today it stretches across the column.
4. **On the phone the Sources switch has its label:** "Sources", beside the switch, as drawn.
5. **The gallery frame** for `report-parent` uses a Maya parent hive (name, sidebar and meta), not the Dana Ellis example hive. Gallery only.

## Report back

- Commit hash, pushed.
- The cause of the narrow column.
- Which header/footer approach you used.
- The new PDF page count.
- ui:shots result.
