TICKET EX-3 — The table page a professional uses: spreadsheet grid, Export (CSV, sources CSV, Excel), choose columns, pick between values, tick rows out

WHAT THIS TICKET ACCOMPLISHES
EX-2 shows a built table, but the page reads like a report and there is no way to get the data out. A
professional on this page wants one thing: a clean table in the columns their own software expects, that they can
trust and download. EX-3 turns the table page into that:
  - a dense spreadsheet grid (gridlines, sortable headers, a tick box per row, tabular numbers, small corner marks
    for problems), with the quote and page one click away in a side panel;
  - an Export button: CSV, a sources CSV (document, page and quote for every value), and Excel (the table plus a
    Sources sheet and an About sheet);
  - Columns: show or hide, reorder, rename the export header, and add a column in one line (which rebuilds);
  - where documents disagree, the professional picks the value ("Use this"); the pick is saved with the table and
    survives a rebuild;
  - unticked rows, and rows with a value nobody picked, stay out of the export by default.
The choices (columns, headers, order, sort, picks, unticked rows, export settings) are one saved "view" per table
run, shared by everyone on the hive. The engine and the reading are unchanged.
It also carries the five small EX-2 follow-ups (§9).

Hive Core stays domain-agnostic: no domain words in apps/ or packages/ (the lint must pass unchanged).

RULES
- Branch ex-3-table-export (already created). Do NOT commit on main. Do NOT merge.
- Copy the SQL (§2) VERBATIM. AB runs it by hand before merging.
- No new Vercel or Oracle environment variables. No Oracle change in this ticket.
- New dependency: `exceljs` in apps/web only, server-side only (never imported by a client component). Pin the
  current major. No other new dependency.
- Professional-facing strings: short, plain, sentence case, no exclamation marks, no "AI". Singular and plural
  always right (use one `plural(n, "row", "rows")` helper everywhere in the tables UI).
- Reuse the UI kit and tokens (needs/changed/missing/checked, ink, line, mist, blue, honey, coral, leaf). Numbers
  and dates in the grid use `font-variant-numeric: tabular-nums` with the UI font (not a monospace font).
- Export files never contain formulas.

------------------------------------------------------------------------------------------------
1. The view: `hive.table-view/1` (packages/contracts/src/tables/table-view.ts, pure)

   1a. Row keys. `tableRowKeys(spec, result): string[]` — one stable key per result row, in result order, the
       same for the same rows in a rebuild over the same documents:
       - When spec.merge is set and every merge.by cell of the row has a non-empty value (ok or picked or
         conflict candidates aside — use the cell display; for a conflict merge-key cell use the first
         candidate's display): "m:" + the normalized merge values joined with "|" (same normalization as the
         merge in table-assemble.ts; export it from there rather than copying). Rows flagged
         "removed_in_version" add ":removed".
       - Otherwise: "s:" + first source documentId + ":" + first source page + ":" + the displays of the
         required read/classify columns joined with "|".
       - Duplicates within one result get "#2", "#3", … in result order.
   1b. TableView
       {
         "schema": "hive.table-view/1",
         "columns": [ { "key": string, "header": string (1..80), "visible": boolean } ],  // every spec column
                                                                                        // exactly once, in
                                                                                        // display order
         "sort": { "column": key, "direction": "asc" | "desc" } | null,
         "wrap": boolean,
         "excludedRows": string[],             // row keys, ≤ 5000
         "picks": { [rowKey]: { [columnKey]: string } },   // the picked candidate's display, ≤ 5000 cells
         "dateFormat": "MDY" | "ISO",          // MM/DD/YYYY or YYYY-MM-DD
         "unpicked": "leave_out" | "blank"     // rows whose value was not picked
       }
       `defaultTableView(spec)`: spec columns in spec order, spec headers, all visible; sort null; wrap false;
       no exclusions; no picks; dateFormat "MDY"; unpicked "leave_out".
       `normalizeTableView(raw, spec): TableView` — never throws: unknown keys dropped; missing spec columns
       appended (visible, spec header) in spec order; columns not in the spec dropped; duplicates dropped; empty
       or over-long header → spec header; sort on an unknown column → null; caps applied (extra entries
       dropped). Picks and exclusions for row keys not in the current result are KEPT (they may match after a
       rebuild) but ignored when applied.
   1c. `applyTableView(spec, result, view, rowKeys)` → ViewTable:
       {
         columns: [ { key, header, type, source, visible } ] (view order),
         rows: [ { rowKey, rowId, included: boolean, leftOutReason: null | "unticked" | "unpicked",
                   cells: { [key]: ViewCell } } ] (sorted: view.sort if set, else result order; stable),
         counts: { rows, included, unticked, unpicked, toPick, missing, unreadable },
         totals: [ { label, value, rowsCounted, rowsSkipped, skippedReasons: { missing, unreadable, toPick } } ]
       }
       ViewCell = the result cell plus `status` "picked" when a pick applies: a conflict cell whose candidates
       include a candidate with display equal to the pick → value/display/asWritten/sources of that candidate,
       status "picked", the other candidates kept for the panel. A pick that matches no candidate is ignored.
       A row is "unpicked" when any VISIBLE cell is still status "conflict". included = not excluded AND (not
       unpicked OR view.unpicked === "blank"). With "blank", unpicked conflict cells export as empty.
       Sorting: by the column's value (dates and numbers by value, text case-insensitively), empty last in
       both directions.
       Totals: recompute every spec total over the INCLUDED rows with picks applied, using the same function the
       engine uses (refactor table-assemble.ts so the totals step is an exported pure function; do not
       duplicate it). Skipped reasons counted.
   1d. Display by format: `formatCellForView(cell, type, dateFormat)`: date → "MM/DD/YYYY" or "YYYY-MM-DD";
       money → two decimals, no currency sign, no thousands separator ("1184.50", "-45.00"); number/percent →
       plain number as display gives it; integer → no decimals; yesno → "yes"/"no"; text → display. Empty → "".
       The grid shows the same strings (so the grid is what the CSV will contain), except money in the grid uses
       a thousands separator for reading ("1,184.50"); the export never does.
   Tests (neutral fixtures): row keys stable across two assemblies of the same parts in another part order;
   duplicates numbered; normalizeTableView every rule; picks applied and ignored; unpicked leave_out vs blank;
   unticked; sort by date/number/text with empties last; totals recomputed with picks and exclusions and
   their skipped reasons; formatCellForView each type and both date formats.

------------------------------------------------------------------------------------------------
2. Migration supabase/migrations/20261208120000_table_run_views.sql (copy VERBATIM)

----- BEGIN SQL -----
-- EX-3: one saved view per table run (columns, headers, order, sort, picks, unticked rows, export settings).
BEGIN;

ALTER TABLE hive.table_runs
  ADD COLUMN IF NOT EXISTS view jsonb,
  ADD COLUMN IF NOT EXISTS view_version integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS view_updated_by uuid,
  ADD COLUMN IF NOT EXISTS view_updated_at timestamptz;

ALTER TABLE hive.table_runs DROP CONSTRAINT IF EXISTS ck_table_runs__view_size;
ALTER TABLE hive.table_runs
  ADD CONSTRAINT ck_table_runs__view_size CHECK (view IS NULL OR pg_column_size(view) <= 262144);

CREATE OR REPLACE FUNCTION public.save_table_run_view(
  p_hive_id uuid,
  p_table_run_id uuid,
  p_view jsonb,
  p_expected_version integer
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
DECLARE
  v_run hive.table_runs%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '42501';
  END IF;
  IF p_view IS NULL OR jsonb_typeof(p_view) <> 'object' OR p_expected_version IS NULL THEN
    RAISE EXCEPTION 'invalid_request' USING ERRCODE = '22023';
  END IF;
  IF NOT hive.is_hive_member(p_hive_id) THEN
    RAISE EXCEPTION 'hive_not_found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_run FROM hive.table_runs
   WHERE id = p_table_run_id AND hive_id = p_hive_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'table_run_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_run.view_version <> p_expected_version THEN
    RAISE EXCEPTION 'view_conflict' USING ERRCODE = 'P0001';
  END IF;
  UPDATE hive.table_runs
     SET view = p_view,
         view_version = view_version + 1,
         view_updated_by = auth.uid(),
         view_updated_at = now()
   WHERE id = p_table_run_id
  RETURNING * INTO v_run;
  RETURN json_build_object('view', v_run.view, 'viewVersion', v_run.view_version);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_table_run(p_hive_id uuid, p_table_run_id uuid)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
DECLARE
  v_run hive.table_runs%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '42501';
  END IF;
  IF NOT hive.is_hive_member(p_hive_id) THEN
    RAISE EXCEPTION 'hive_not_found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_run FROM hive.table_runs WHERE id = p_table_run_id AND hive_id = p_hive_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'table_run_not_found' USING ERRCODE = 'P0002';
  END IF;
  RETURN json_build_object(
    'tableRun', hive.table_run_json(v_run),
    'needsDispatch', v_run.status IN ('QUEUED', 'RUNNING')
                     AND (v_run.lease_expires_at IS NULL OR v_run.lease_expires_at < now())
                     AND v_run.updated_at < now() - interval '20 seconds',
    'result', v_run.result,
    'spec', v_run.spec,
    'view', v_run.view,
    'viewVersion', v_run.view_version
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_table_run_view(uuid, uuid, jsonb, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_table_run_view(uuid, uuid, jsonb, integer) TO authenticated;
REVOKE ALL ON FUNCTION public.get_table_run(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_table_run(uuid, uuid) TO authenticated;

COMMIT;
----- END SQL -----
   Add save_table_run_view to rpc_smoke_check.sql and to any RPC coverage script.

------------------------------------------------------------------------------------------------
3. View API
   - GET /tables/runs/[tableRunId] (existing) also returns { view: normalizeTableView(view ?? default, spec),
     viewVersion }.
   - PUT /api/v1/hives/[hiveId]/tables/runs/[tableRunId]/view — body { view, viewVersion } (≤ 256 KiB).
     Load the run (get_table_run) for its spec; normalizeTableView; save_table_run_view with p_expected_version
     = viewVersion. 200 { view, viewVersion }. view_conflict → 409 { view, viewVersion } (the current ones, so
     the client can take them). hive/table not found → 404. Log ids and counts only.
   - Carry the view forward on a rebuild: POST /tables/runs accepts optional `fromTableRunId` (uuid). After
     start_table_run returns, if the returned run's viewVersion is 0 and fromTableRunId is another run on the same
     hive: load that run's view, adapt it to the new spec with normalizeTableView (new columns appear at the end,
     visible; removed columns drop out; headers the professional renamed are kept for keys still present), and
     save it with expected version 0 (ignore a 409: someone already set a view). Picks and exclusions are carried
     as they are (they match by row key and value). The builder's "Change and run again" and "Add a column" both
     send fromTableRunId.

------------------------------------------------------------------------------------------------
4. Export (server only)
   GET /api/v1/hives/[hiveId]/tables/runs/[tableRunId]/export?format=csv|sources|xlsx
   Loads the run; 409 "This table is still building." unless SUCCEEDED. Uses the SAVED view (not unsaved
   client state: the client saves before it starts a download, §6). Builds with applyTableView; exports the
   included rows, in view order, visible columns only, headers from the view.
   File name: "<title> <YYYY-MM-DD of finishedAt>.<ext>", title cut to 60 chars, keeping only letters, digits,
   spaces, "-" and "_" (others removed, spaces collapsed). Content-Disposition attachment with both filename and
   filename*=UTF-8''. Cache-Control: no-store.
   Log event "table.export" with tableRunId, format, rows exported, rows left out (unticked, unpicked). No
   content.

   4a. CSV (text/csv; charset=utf-8): UTF-8, no BOM, CRLF line ends, RFC 4180 quoting (quote a field that holds a
       comma, a double quote, CR or LF; double the quotes). First line: the headers. Then one line per included
       row: formatCellForView for each visible column; followup columns empty; unpicked conflict cells empty
       (only reachable with "blank"). Text-type cells (type text or option) whose first character is "=", "+",
       "@", a tab or a CR get a leading "'" (spreadsheet formula guard). Numbers and dates are never prefixed.
   4b. Sources CSV (format=sources): headers exactly
       Row,Column,Value,Document,Page,Quote
       One line per source of every non-empty visible cell of every included row, rows in export order, columns
       in view order: Row = the row's line number in the table CSV (1 = first data row); Column = the view
       header; Value = the exported value; Document = file name; Page = page number; Quote = the quote. Computed
       cells: one line with Document "Worked out by Hive" (keep this exact text), Page empty, Quote = the rule
       sentence from describeTableSpec for that column. Document columns (fileName/pages/documentDate) get no
       line. Same CSV rules as 4a; the formula guard applies to Value and Quote.
   4c. Excel (format=xlsx; application/vnd.openxmlformats-officedocument.spreadsheetml.sheet), built with exceljs:
       - Sheet 1, named by the title (max 31 characters, without : \ / ? * [ ]): header row bold, frozen, with an
         auto filter; one row per included row; cell types: date → a real date (UTC midnight) with numFmt
         "mm/dd/yyyy" or "yyyy-mm-dd" per the view; money → number with numFmt "#,##0.00"; number/percent/integer
         → number; everything else → string (strings are written as values, never formulas, so no prefix is
         needed here). Column widths from content, between 8 and 50.
       - Sheet "Sources": the sources CSV as a sheet (same headers and rows; Row links to nothing).
       - Sheet "About": two columns, label and value: Table, Built (date), Documents (count), the case-date label
         and date when set, Rows exported, Rows left out (unticked), Rows left out (value not picked), then one
         row per rule sentence from describeTableSpec under the label "Rule".
   Tests: CSV quoting and CRLF; formula guard only on text-type cells; date formats; money format; followup empty;
   unpicked leave_out vs blank; unticked rows absent; headers renamed; hidden columns absent; sources lines
   (row numbers line up with the CSV, computed lines, no lines for document columns); xlsx opens with exceljs in
   the test and has the three sheets, typed cells, numFmts, frozen header and auto filter; file names
   sanitized; 409 while building.

------------------------------------------------------------------------------------------------
5. The table page (/hives/[hiveId]/tables/[tableRunId]) — rebuilt
   Building and Failed states stay as they are. Ready state, top to bottom:

   5a. Header row: title (the spec title, h1 as now). One meta line:
       "<included> of <rows> rows in the export · <D> documents · Built <Mon D, YYYY>" + when there is a case date
       " · <Label> <MM/DD/YYYY>" + when toPick > 0 " · <n> value(s) to pick" (honey text, a button that sets the
       To pick filter).
       Right side, in this order: "Columns" (secondary, icon), "Change and run again" (secondary), "Export"
       (primary, with a chevron; opens the export menu). On narrow screens they wrap under the title.
       Remove the EX-2 summary sentence with clause buttons and the separate "Change and run again / Back to
       tables" links (keep "Back to tables" as the breadcrumb: Tables › <title>).
   5b. Export menu (a popover anchored to the button; Escape closes; focus trapped while open):
       - Three actions, each with a one-line description:
         "CSV" — "The table with your headers, ready to import."
         "Sources (CSV)" — "Document, page and quote for every value."
         "Excel" — "The table, its sources and how it was built."
       - Settings under a divider:
         "Dates": segmented MM/DD/YYYY | YYYY-MM-DD.
         "Rows with a value not picked": radio "Leave the row out" (default) | "Keep the row, leave the value blank".
       - One status line, plain: "Exports <included> rows." + when unticked > 0 " <n> unticked row(s) left out." +
         when unpicked > 0 and leave_out " <n> row(s) left out until you pick a value." (a link that closes the
         menu and sets the To pick filter).
       - Choosing an action: save the view first if there are unsaved changes (await the PUT), then download
         through a hidden link to the export URL. Show "Preparing…" on the item while saving/downloading.
         Settings changes are view changes (saved like any other).
   5c. Filter chips (Segmented): All <rows> · To pick <toPick rows> · Missing <rows with a missing required
       value, from result.missing> · Unreadable <rows with an unparsed visible cell> · Left out <unticked +
       unpicked-left-out rows>. A search box on the right ("Filter rows"), filtering the grid by any visible
       cell's text (case-insensitive). Chips and search only change what the grid shows, never the export; under
       the grid, when a chip or search hides rows: "Showing <n> of <rows> rows. Export includes every ticked row."
   5d. Grid (replace TableGrid):
       - <table> with border-collapse, 0.5px gridlines (line token), header row background mist, sticky header,
         sticky first two columns (tick box, row number). Row height 32px (40px under 760px). Cell padding 6px.
         Horizontal scroll in a container at col-wide width; the page itself never scrolls sideways.
       - Column 1: a checkbox per row (aria-label "Include row <n> in the export"); the header checkbox
         ticks/unticks every row the current chip and search show (aria-label "Include all shown rows").
         Unticked rows: text ink-3. Column 2: row number (position in the current sort).
       - Visible columns in view order with the view headers. Header is a button that cycles sort
         none → ascending → descending → none, with an arrow icon and aria-sort. Computed, document and followup
         columns show a small second line under the header ("worked out", "from the document", "blank for you").
       - Cells show formatCellForView text (money with thousands separator in the grid only). Numbers, money,
         percent, integers right-aligned; dates left-aligned; all with tabular-nums. view.wrap false → one line,
         truncated, title = full text; true → wrap. Every non-empty cell, and every marked cell, is a button that
         opens the cell panel.
       - Marks (a 7px triangle in the cell's top-right corner, plus visually hidden text for screen readers):
         to pick (conflict) → honey triangle, the cell text "<k> values" in honey-deep; missing required → coral
         triangle, cell text "—"; unreadable → ink-3 triangle, the as-written text in italics; picked → no
         triangle, a small leaf dot before the value (sr text "You picked this value").
       - Rows flagged removed_in_version: muted with "Removed" in the change column (as EX-2).
       - 200 rows per page, then "Show next 200".
   5e. Totals strip (only when the spec has totals), directly under the grid, one line per total:
       "<label>  <value>" right-aligned value in tabular-nums, money with two decimals and thousands separator;
       when rowsSkipped > 0: "<n> row(s) not counted: <k> missing, <k> unreadable, <k> to pick" (only the non-zero
       reasons). Computed over the included rows (1c).
   5f. Cell panel (keep the EX-2 side sheet; changes):
       - Title "<header> · row <n>". Opens for every cell with content or a mark, unreadable cells included.
       - To pick: "The documents disagree. Pick the value to export." then each candidate: value, its quotes with
         page chips, and a "Use this" button. After a pick: that candidate shows "Picked · Undo", the others stay
         listed under "Other values found". Picks save the view.
       - Unreadable: "Hive could not read this as a <type>. As written: “<asWritten>”" plus the quote and chip.
       - Focus returns to the cell button that opened the panel when it closes (Escape, ×, or the backdrop).
   5g. Columns panel (a right side sheet, same frame as the cell panel), title "Columns":
       - One line per spec column in view order: a drag handle (pointer drag to reorder) and up/down buttons
         (keyboard), a checkbox "Show" (aria-label "Show <header>"), the header as an editable text input (empty on
         blur → back to the spec header), and the kind/type in small ink-3 text ("Read · Date", "Worked out ·
         Number").
       - "Wrap long text" checkbox (view.wrap).
       - "Reset" (quiet): headers, order and visibility back to the spec.
       - "Add a column": a one-line input ("Describe the column, for example: evaluator's name") and "Add". This
         calls the draft API with currentSpec = the run's spec and request "Add one column: <text>. Change nothing
         else." On success show the new column header(s) and "Rebuild with this column" (primary) with the line
         "Rebuilding reads the documents again. It can take a few minutes." That posts a new run with the new
         spec, the run's case date and fromTableRunId, then navigates to it. On error show the draft error.
       - Every change saves the view (debounced 600 ms, §6).
   5h. Under the grid, collapsed Disclosures: "Rows left out by your rules", "Documents" (open by default only
       when pages could not be read), "How this table was built". Same content as EX-2.

------------------------------------------------------------------------------------------------
6. Saving the view (client)
   One hook, useTableView(hiveId, runId, initialView, initialVersion): local state; every change marks it dirty
   and schedules a PUT 600 ms after the last change; one PUT in flight at a time; on 200 store the new version;
   on 409 take the server's view and version and show a Toast "Someone else changed this table. Showing the
   latest." On a network error retry once after 2 s, then Toast "Your changes were not saved. Try again." and
   keep the local state dirty. `flush()` returns a promise that resolves when nothing is dirty (used by Export).
   While dirty, the beforeunload prompt is on.

------------------------------------------------------------------------------------------------
7. Tables list page
   Only change: the meta line uses the plural helper ("1 row", "1 conflict").

------------------------------------------------------------------------------------------------
8. Builder (/tables/new) — small changes
   - "Change and run again" arrives with ?from=; Build sends fromTableRunId.
   - Plurals.

------------------------------------------------------------------------------------------------
9. EX-2 follow-ups (all required)
   a. Unreadable cells open the cell panel (5d, 5f).
   b. Focus returns to the opening cell when the panel closes (5f).
   c. Singular and plural everywhere in the tables UI ("1 row", "1 value disagrees", "1 page could not be read",
      "1 row not counted").
   d. Draft time budget (server/tables/table-drafts.ts): one deadline for the whole request, 165 s from the start.
      The first call gets min(150 s, time left − 10 s); the retry runs only when at least 30 s are left and gets
      time left − 10 s; otherwise answer 422 with the usual "We could not turn that into a table…" message.
      Test both paths with a fake clock.
   e. The Missing chip counts and filters by result.missing (rowId + column), mapped to view rows, exactly.

------------------------------------------------------------------------------------------------
10. Tests
   - Contracts: §1 and the totals refactor (existing assemble tests unchanged and passing).
   - Web: export route (§4 list); view PUT (200, 409 returns current, 404, normalize applied); POST runs with
     fromTableRunId carries the view (renamed header kept, new column appended, removed column dropped, 409
     ignored); useTableView (debounce, single flight, 409, retry, flush); grid (tick/untick, header checkbox only
     shown rows, sort cycle and aria-sort, marks and sr text, picked dot, unreadable opens panel, focus return);
     export menu (status line counts and plurals, saves before download, settings save the view); columns panel
     (show/hide, reorder by buttons, rename and blank-revert, reset, add a column → rebuild posts the new spec with
     fromTableRunId); chips and search never change the export counts; totals strip skipped reasons; draft time
     budget.
   - Eval: with the lookback-ledger recorded result, a test that picks 3000.00 for P1, unticks P10, exports CSV
     and checks: 9 data lines, P1 amount "3000.00", dates in MM/DD/YYYY, total "Total listed" = 33490.18 (30990.18
     + 3000.00 − 500.00), and the sources CSV row numbers match.
   - Domain-word lint unchanged and passing.

------------------------------------------------------------------------------------------------
11. Docs
   docs/HiveForYou-NEXT.md: EX-3 section (page, export formats, view and migration, no Oracle change).

------------------------------------------------------------------------------------------------
Run npm run typecheck, npm run lint, npm test, npm run build (confirm exceljs is not in any client chunk and no
node built-in is either). Confirm `git branch --show-current` is ex-3-table-export. Commit
"EX-3: table page for export — grid, Export (CSV, sources, Excel), columns, picks, ticked rows, saved view"
and push. Do not merge.

Report: files changed; test counts; the exceljs version; anything in the UI kit you extended; any rule you could
not follow exactly and why.
