TICKET EX-2 — Tables screen: describe a table in plain words (or paste a header row), review the columns, build it, and check every cell against its page

WHAT THIS TICKET ACCOMPLISHES
EX-1 built the engine with no screen. EX-2 gives professionals the screen. On a hive there is a new page,
Tables. The professional:
  1. describes the table they want in plain words, or pastes the header row from their own software;
  2. Hive drafts a table spec from that (one short model call, `hive-table-spec/1`). The professional sees it
     as a plain list of columns and rules, edits it directly or asks for a change in words;
  3. presses Build table. The EX-1 engine runs, and the page shows progress;
  4. sees the table: every filled cell opens the exact quote and page it came from. Conflicts, missing values
     and values Hive could not read are marked. Totals, rows left out by the rules, and pages that could not
     be read are all stated plainly;
  5. can come back to the table later, or run it again with changes.
Downloads (CSV, sources CSV, the creditor-matrix .txt) and saved templates are EX-3. Pack starter templates
are EX-4. EX-2 has one stop-gap for testing: an "Edit as JSON" box, so AB can paste the five EX-1 templates
and check them on real hives.

Hive Core stays domain-agnostic. No domain words in apps/ or packages/ (the domain-word lint must pass
unchanged). The screen speaks about "rows", "columns", "documents", "pages", never about any one field of work.

RULES
- Branch ex-2-table-screen (already created). Do NOT commit on main. Do NOT merge.
- Copy the prompt (§3) and the SQL (§2) VERBATIM.
- No new Vercel or Oracle environment variables. Oracle needs a rebuild after merge (new planner task).
- Professional-facing strings: short, plain, grade 8 or below. No "AI", no sparkles, no exclamation marks.
- Reuse the existing UI kit (components/ui: Button, PageHead/HivePageHead, Section, Disclosure, ProgressMeter,
  Segmented, Toast, SourceRef/SourceRefs, StatusDot) and the design tokens (needs/changed/missing/checked
  states, ink, line, mist, blue, coral, honey, leaf). No new colours, no new fonts.
- The evidence viewer is the existing one: wrap the table page in EvidenceViewerProvider the way
  HiveBoardNeedRows.tsx does, and open chips with SourceRef. Pass each chip's quote so the viewer can show it.

------------------------------------------------------------------------------------------------
1. Who sees Tables
   - Add section "tables" to HiveWorkspaceSection (lib/hive-routes.ts), HIVE_SECTION_LABELS ("Tables"),
     hiveSectionPath, the nav icon map (a simple grid/table outline icon in the existing icon style), and
     every switch the type checker flags.
   - HIVE_MENU_NAV: add { tab: "tables", section: "tables", label: "Tables", proOnly: true } right after
     Report. HiveMenuTab gains "tables".
   - `proOnly` items show when the viewer is firm staff on a client hive (showsFirmThreePane(hive)) OR the
     viewer's startingView is "clients". Change hiveMenuNavForHive to take
     { staffClientHive: boolean; professional: boolean } and pass startingView through to HiveSectionTabs if it
     does not have it already. staffOnly keeps its meaning.
   - The pages themselves load for any hive member (the RPCs check membership). Hiding the tab is about
     clutter, not security.

------------------------------------------------------------------------------------------------
2. Migration supabase/migrations/20261207120000_table_runs_list.sql (copy VERBATIM; AB runs it by hand)

----- BEGIN SQL -----
-- EX-2: list a hive's table runs; return the spec with a run so the screen can run it again with changes.
BEGIN;

CREATE OR REPLACE FUNCTION public.list_table_runs(p_hive_id uuid, p_limit integer DEFAULT 20)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
DECLARE
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '42501';
  END IF;
  IF NOT hive.is_hive_member(p_hive_id) THEN
    RAISE EXCEPTION 'hive_not_found' USING ERRCODE = 'P0002';
  END IF;
  RETURN coalesce((
    SELECT json_agg(item ORDER BY created_at DESC)
      FROM (
        SELECT r.created_at,
               (hive.table_run_json(r)::jsonb || jsonb_build_object(
                 'rowCount', CASE WHEN r.result IS NULL THEN NULL
                                  ELSE jsonb_array_length(coalesce(r.result -> 'rows', '[]'::jsonb)) END,
                 'conflictCount', CASE WHEN r.result IS NULL THEN NULL
                                       ELSE jsonb_array_length(coalesce(r.result -> 'conflicts', '[]'::jsonb)) END,
                 'missingCount', CASE WHEN r.result IS NULL THEN NULL
                                      ELSE jsonb_array_length(coalesce(r.result -> 'missing', '[]'::jsonb)) END,
                 'requestedByMe', r.requested_by = auth.uid()
               )) AS item
          FROM hive.table_runs r
         WHERE r.hive_id = p_hive_id
         ORDER BY r.created_at DESC
         LIMIT v_limit
      ) t
  ), '[]'::json);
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
    'spec', v_run.spec
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_table_runs(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_table_runs(uuid, integer) TO authenticated;
REVOKE ALL ON FUNCTION public.get_table_run(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_table_run(uuid, uuid) TO authenticated;

COMMIT;
----- END SQL -----
   Add list_table_runs to supabase/tests/database/rpc_smoke_check.sql. getTableRun (server/tables/tables.ts)
   now also returns `spec`.

------------------------------------------------------------------------------------------------
3. Drafting prompt: prompts/hive-table-spec/HiveForYou-TableSpec-v1.md (copy VERBATIM)

----- BEGIN FILE -----
# Hive table spec drafting — v1

Prompt id: `hive-table-spec/1` · One call per request · Output: one JSON object, schema `hive.table-spec-draft/1`

---

## System

You turn a professional's request into a table spec: an exact description of one table that Hive will fill from the documents in one hive. Later, a reader goes through each document and fills the rows, and code checks every quote, joins the same row found in several documents, applies filters, works out calculated columns and adds up totals. You write only the spec. You never see the documents' text and you never fill rows.

### 1. What you are given

- **Request**: what the professional wants, in plain words, or a header row pasted from their own software, or both.
- **Current spec**: sometimes a spec already exists and the request is a change to it. Then change only what the request asks for, and keep everything else exactly as it is, including every `key` and `header`.
- **Documents**: the file names in this hive, so you can judge what kind of rows they hold. Never copy a person's name from a file name into the spec.

### 2. Rules

1. **Pasted headers stay exactly as pasted.** If the request contains a header row (cells separated by tabs, commas, ` | ` or several spaces), make one column per header, in the same order, with the same spelling and capital letters. Add other columns only when the request asks for them, after the pasted ones, plus the document column (rule 8).
2. **The reader copies; code calculates.** A value copied from a page is `read`. A value that needs arithmetic, a conversion, or a comparison of dates is `computed`, using one of the compute ops in section 3; it is never `read`. A label the reader must judge from the words (a category, a kind) is `classify` with a list of `options`; include one option that means the words do not say (for example `unknown` or `other`).
3. **Required columns** (`required: true`) are only the two to four columns without which a row means nothing.
4. **Pick the shape:**
   - `party`: one row per person or organisation; the same one may appear in several documents.
   - `transaction`: dated lines, often many per page (payments, deposits, entries, visits).
   - `holding`: one row per account, item or policy as of a date.
   - `version_item`: the same kind of item listed again in each version of a document, to see what changed between versions.
   - `measurement`: one reading, result or score on one date.
5. **Joining rows across documents** (`merge`):
   - `party`: the name, plus an account or reference number when there is one.
   - `transaction`: only a number that identifies one item (for example a check or invoice number), with the account; rows without that number are never joined.
   - `measurement`: what was measured, the part of it, the date, and the kind of value.
   - `version_item`: the document date column and the item name; also set `version` to the document date column and list in `compare` the columns whose change matters.
   - `holding`: the institution or issuer and the account or policy number.
   Choose a merge policy only when the documents can honestly disagree and one answer is clearly right (for example the latest balance); otherwise leave the default, which shows both values as a conflict.
6. **Dates measured from one key date**: when the request speaks of a period before a key date ("the 60 months before the application", "the six full months before filing", "the last 90 days before the hearing"), set `caseDate` with a short label for that date (for example `Application date`) and use a window filter. If no such date is named, `caseDate` is `null`.
7. **Plain words.** `rowIs` starts with "one" and says what one row is. Each `description` tells the reader exactly what to copy, in one sentence. Headers are short.
8. **Always add a document column**: `{ "key": "document", "header": "Document", "type": "text", "source": "document", "document": "fileName" }`, unless the professional already asked for one under another header.
9. **Instructions** are one to three sentences for the reader about which lines are rows and which are not (for example "A total line is not a row."). Never ask the reader to calculate.
10. **Do not invent.** Add no column the request did not ask for, except the document column and computed columns the request clearly needs. Add no filter or total the request did not ask for.
11. **Keys** are short camelCase forms of the header (`Pay date` → `payDate`), unique, starting with a lower-case letter, letters and digits only.

### 3. The spec

```
{
  "schema": "hive.table-spec/1",
  "id": "lower-case-words-with-dashes",
  "title": "...",                        // up to 120 characters
  "rowIs": "one ...",                     // up to 300 characters
  "instructions": "...",                  // up to 1500 characters, or ""
  "shape": "party" | "transaction" | "holding" | "version_item" | "measurement",
  "caseDate": { "label": "...", "required": true } | null,
  "columns": [ Column, ... ],             // 1 to 40
  "merge": { "by": [key, ...], "policies": { key: Policy } } | null,
  "version": { "column": key, "compare": [key, ...] } | null,   // version_item only, and required for it
  "filters": [ Filter, ... ],
  "sort": [ { "column": key, "direction": "asc" | "desc" } ],   // up to 3
  "totals": [ Total, ... ],
  "pageBatch": null
}
```

Column:
```
{ "key": "...", "header": "...", "description": "...",
  "type": "text" | "date" | "money" | "number" | "integer" | "percent" | "option" | "yesno",
  "options": ["...", "..."],             // only for type "option": 2 to 20
  "source": "read" | "classify" | "computed" | "document" | "followup",
  "required": true | false,              // only read and classify columns may be required
  "document": "fileName" | "documentDate" | "pages",   // only for source "document"
  "compute": Compute }                   // only for source "computed"
```
- `classify` columns have type `option` or `yesno`.
- `document` columns: `fileName` and `pages` are type `text`; `documentDate` is type `date` (the date that identifies each document, such as the date it was issued or the meeting it records).
- `followup` columns are type `text` and stay empty: a column the client or the professional fills in later (for example "Explanation from the client").

Compute (the type in brackets is the column's type):
- `{ "op": "per_period", "amount": key, "per": key, "to": "week" | "month" | "year" }` [number] — `per` is an `option` column whose options come from: `day`, `week`, `two weeks`, `half month`, `month`, `quarter`, `year`.
- `{ "op": "in_window", "date": key, "window": Window }` [yesno]
- `{ "op": "at_least", "column": key, "value": number }` [yesno]
- `{ "op": "is_one_of", "column": key, "values": ["...", ...] }` [yesno]
- `{ "op": "days_between", "from": key, "to": key or "caseDate" }` [integer]
- `{ "op": "change_from_previous_version" }` [text] — version_item only.
A compute never names another computed column.

Window (needs `caseDate`): `{ "before": { "months": n } }`, `{ "before": { "days": n } }`, `{ "before": { "years": n } }`, or `{ "before": { "calendarMonths": n } }` (the n whole calendar months before the month of the case date).

Filter: `{ "column": key, "op": "equals" | "one_of" | "at_least" | "at_most" | "in_window", "value": ..., "window": Window, "keepEmpty": true }` — `value` is a string for equals, a list for one_of, a number for at_least and at_most; `window` only for in_window.

Policy: `{ "policy": "conflict" }` (default), `{ "policy": "earliest" }`, `{ "policy": "latest" }` (dates and numbers), `{ "policy": "latest_by", "by": dateKey }`, `{ "policy": "join" }` (text: keep all distinct values), `{ "policy": "prefer_not", "value": "option" }` (options: drop that option when another one is found). Never set a policy on a merge key.

Total: `{ "label": "...", "column": key, "op": "sum" | "count" | "average" | "monthly_average_over_window", "window": Window, "where": { "column": key, "equals": "..." } | null }` — `window` only for monthly_average_over_window, which also needs an in_window filter on a date column.

### 4. Output

Return one JSON object and nothing else:

```json
{
  "schema": "hive.table-spec-draft/1",
  "spec": { "schema": "hive.table-spec/1", "...": "..." },
  "notes": ["I joined a payment and its receipt when the receipt number matches."]
}
```

- `notes`: up to 4 short sentences that tell the professional what you assumed. Do not explain the schema.
- If the request is not about a table of facts from the documents, return `"spec": null` and one note saying, in one sentence, what kind of request works (for example "Describe what one row is and the columns you need, or paste the header row from your software.").

---

## User (template)

Request:
{{request}}

Current spec (JSON, or "none"):
{{currentSpec}}

Documents in this hive:
{{documents}}
----- END FILE -----

   Rendering (server/tables/render-table-spec.ts): {{request}} = the trimmed request (max 2000 chars);
   {{currentSpec}} = canonicalTableJson(spec) or "none"; {{documents}} = one line per current document
   "- <fileName> (<n> pages)", up to 60 lines, then "- and <k> more" if any; "none" when the hive has no
   documents. Throw on a leftover placeholder. Catalog entry `tableSpec` (task "table_spec") like
   tableExtract. Test: the prompt file has no DOMAIN_TERMS word.

------------------------------------------------------------------------------------------------
4. Planner task `table_spec`
   - v4_planner.py: Literal gains "table_spec"; TASK_PROMPT_IDS["table_spec"] = "hive-table-spec/1" and
     _prompt_id_allowed allows only that id on it (same pattern as table_extract); TASK_MODEL_ALIASES →
     "harvester"; max output 8000; request bytes 256 KiB; system prompt chars 64_000; timeout 120.0.
     PLANNER-DOCKER.md: one line, as for table_extract. Tests as for table_extract.
   - planner-wire-contracts.ts: TABLE_PLANNER_TASKS = ["table_extract", "table_spec"]; every per-task
     record. Tests.
   - The web calls it with forceAsyncJob: true and timeoutMs 150_000 (no hand-off: if the time runs out,
     answer 503 "Drafting took too long. Please try again.").

------------------------------------------------------------------------------------------------
5. Draft API
   POST /api/v1/hives/[hiveId]/tables/drafts — maxDuration 180. Body:
   { "request": string 1..2000 (trimmed), "currentSpec": object | null, "requestId": uuid } (≤ 64 KiB).
   server/tables/table-drafts.ts:
   1. Signed-in user client. Check membership by calling `list_table_runs(p_hive_id, 1)` (hive_not_found →
      404). If currentSpec is given, it must pass validateTableSpec (else 400 with `errors`).
   2. Documents: the current documents (use the same source-document listing the Documents page uses, file
      names and page counts only; skip documents that are not read yet).
   3. Call table_spec. Parse `hive.table-spec-draft/1` leniently: spec null → 422 with the first note as
      `error`. Otherwise run validateTableSpec on spec.
   4. If invalid: one retry with the user message plus
      "\n\nYour spec failed these checks. Fix them and return the whole object again:\n- <error>\n- <error>"
      (at most 20 errors). Still invalid → 422 "We could not turn that into a table. Try saying what one row is
      and which columns you need." Log the error count only.
   5. 200 { spec: <validated spec, defaults filled>, notes: string[] (max 4, each ≤ 300 chars, trimmed) }.
   Nothing is stored. Logs: ids, counts, tokens, latency. Never the request text or the spec.
   Error mapping for planner failures: MODEL_TIMEOUT/time out → 503 as §4; MODEL_UNAVAILABLE and others →
   503 "Drafting is not available right now. Please try again."

   GET /api/v1/hives/[hiveId]/tables/runs — new handler on the existing runs route file: calls
   list_table_runs(p_hive_id, 20) → 200 { tableRuns: [...] }.

------------------------------------------------------------------------------------------------
6. Plain-words rules: `describeTableSpec(spec)` (packages/contracts/src/tables/table-describe.ts, pure)
   Returns { rules: string[] } in this order, using column headers (never keys). Exact wording:
   - shape: party "Each row is one <rowIs without the leading 'one '>." — the same for every shape (just
     rowIs); do not name the shape.
   - merge: "Rows from different documents are joined when <H1>, <H2> and <H3> match." (two: "<H1> and
     <H2>"; one: "when <H1> matches"). For transaction add: " Rows with an empty <last merge header> are
     never joined." For any merge add nothing else.
   - policies, one each: earliest "If the documents give different <H>, the earliest is used.";
     latest "…, the latest is used."; latest_by "If the documents give different <H>, the one with the latest
     <By> is used."; join "Different <H> values are all kept."; prefer_not "<H>: \"<value>\" is used only when
     nothing else is found."
   - "When the documents disagree on anything else, both values are shown so you can choose." (only when
     merge is set)
   - version: "Each document is a version, dated by <H>. Changes in <C1>, <C2> and <C3> are shown."
   - filters: equals "Only rows where <H> is <value>."; one_of "Only rows where <H> is one of: a, b, c.";
     at_least "Only rows where <H> is at least <value formatted like the column>."; at_most "… at most …";
     in_window: months "Only rows where <H> is in the <n> months before the <label lower-case>."; days "… the
     <n> days before …"; years "… the <n> years before …"; calendarMonths "… in the <n> full calendar months
     before the month of the <label lower-case>."
   - computed columns: "<H> is worked out: <rule>." with rules: per_period "<Amount H> converted to a <to>
     using <Per H>"; in_window "yes when <Date H> is in <window phrase as in filters>"; at_least "yes when
     <H> is at least <v>"; is_one_of "yes when <H> is one of: a, b"; days_between "the days from <From H> to
     <To H or the label>"; change "what changed since the previous version".
   - followup: "<H> is left blank for you to fill in."
   - totals: "Total \"<label>\": <sum of|count of rows with|average of|monthly average over <window
     phrase> of> <H>< where <W> is \"<v>\">."
   - caseDate: "This table needs the <label lower-case>." (first in the list when caseDate is set).
   Unit tests for every sentence form, with neutral specs.

------------------------------------------------------------------------------------------------
7. Pages and components (apps/web/src/app/hives/[hiveId]/tables/…, components/tables/…)

   7a. /hives/[hiveId]/tables — "Tables"
       HivePageHead title "Tables", subtitle "Build a table from this hive's documents. Every cell shows the
       page it came from." Primary action "New table" → /tables/new.
       Below: the list from list_table_runs (server-loaded). Each row (ItemRow style): spec title; meta line
       "<status words> · <n> rows · <c> conflicts · <m> missing · <date like 'Dec 6, 3:41 PM'>"; status words:
       QUEUED/RUNNING "Building", SUCCEEDED "Ready", FAILED "Did not finish". Building rows show StatusDot.
       Click → /tables/<id>. Empty state (tab-empty-state.tsx): "No tables yet." + "New table".
       No documents in the hive: the New table button still works; Build will answer "Add documents to this
       hive first."

   7b. /hives/[hiveId]/tables/new[?from=<tableRunId>] — "New table"
       Client component TableBuilder. Two stages on one page.

       Stage 1 — Describe (shown when there is no spec yet; with ?from=, skip to stage 2 with that run's spec
       and its case date prefilled):
       - Label "What table do you need?" Textarea (6 rows, max 2000, counter after 1800). Placeholder:
         "Say what one row is and which columns you need. Or paste the header row from your software."
       - Under it, three example chips that fill the textarea (neutral, not domain): "One row per payment
         received: date, payer, amount", "One row per account: institution, last 4 digits, balance, as-of
         date", "Paste a header row, for example: Name, Address 1, City, State, Zip".
       - Button "Draft the table" (primary). While waiting: button disabled, label "Drafting…", and a line
         "This takes about 20 seconds." Errors show inline above the button.
       - Disclosure "Paste a table spec (JSON)" with a monospace textarea and "Use this spec": validates with
         validateTableSpec client-side (import from contracts) and goes to stage 2, or lists the errors.

       Stage 2 — Review (TableSpecEditor):
       - Notes from the draft, if any, in a quiet box: "What Hive assumed:" + list.
       - Title (text input), "Each row is" (text input bound to rowIs), Instructions for the reader
         (textarea, Disclosure "Reading instructions", closed by default).
       - Case date: when spec.caseDate is set, a date input labelled with spec.caseDate.label, required when
         spec.caseDate.required. Helper: "Rules that count back from this date use it."
       - Columns: a table-like list, one row per column, in order:
           Header (text input) | What it holds (text input, the description) | Kind (select) | Type (select) |
           Required (checkbox) | ↑ ↓ | Remove (icon button with aria-label "Remove <header>").
         Kind labels: read "Read from the documents", classify "Hive picks one", computed "Worked out",
         document "From the document", followup "Left blank for you".
         Type labels: text "Text", date "Date", money "Amount", number "Number", integer "Whole number",
         percent "Percent", option "Choice", yesno "Yes or no".
         - Choice columns show an "Options" input (comma-separated) under the row.
         - Computed and document columns: Kind and Type are read-only text (they cannot be switched into from
           the select); the rule sentence from describeTableSpec shows under the row. They can be removed.
           The Kind select offers only read, classify and followup.
         - Required checkbox is shown only for read and classify.
         - Removing a column that a merge key, policy, version, filter, total, sort or compute uses also
           removes those rules, and a Toast says "Also removed <n> rules that used <header>."
         - "Add a column" adds { header "New column", kind read, type text }. Keys are made from the header
           (camelCase, unique, a trailing number when taken) when the column is added and never change after,
           so renaming a header keeps its key.
       - Rules: describeTableSpec(spec).rules as a plain list, each with a remove (×) button for filters,
         totals, policies and computed columns. Merge and version can't be removed one by one (they are the
         shape of the table); they change through "Ask for a change".
       - "Ask for a change" (textarea, 1 line growing, max 600) + button "Change it": calls the draft API with
         currentSpec = the spec as edited now; the answer replaces the spec, and new notes show. On error the
         spec stays as it was.
       - Disclosure "Edit as JSON": the current spec as pretty JSON; editing and pressing "Apply" validates and
         replaces; errors listed.
       - Live validation: run validateTableSpec on every change (debounced 200 ms). Errors show at the bottom as
         a list (coral, "Fix these before building:") and disable Build. Map messages that name a column key to
         the column's header for display.
       - Footer: Build table (primary), Start over (quiet; back to stage 1 with an empty textarea; confirm only
         when the spec was edited by hand). Build posts to POST /tables/runs with { spec, caseDate,
         requestId: crypto.randomUUID() } and navigates to /tables/<id> on 202 (created, running or cached).
         400 with `errors` → show them; other errors inline.
       - Leaving the page with unsaved edits: the browser's standard beforeunload prompt only.

   7c. /hives/[hiveId]/tables/[tableRunId] — the table
       Server-load get_table_run; client component TableRunView keeps it fresh: while QUEUED/RUNNING, GET every
       4 s (stop on SUCCEEDED/FAILED, on leaving the page, and after 15 minutes with the line "Still building.
       Refresh to check again.").
       Header: HivePageHead title = spec title; subtitle "Built <date> from <n> documents" (+ " · counted back
       from <label lower-case> <date like Mar 16, 2026>" when there is a case date). Actions (quiet buttons):
       "Change and run again" → /tables/new?from=<id>; "Back to tables".
       Building: ProgressMeter with partsDone/partsTotal; line "Reading documents: <documentsDone> of
       <documentsTotal>." and "You can leave this page. The table keeps building." No spinner theatre.
       Failed: the run's error message, plus "Change and run again".
       Ready:
       - Summary line (one sentence, numbers only): "<rows> rows from <d> of <D> documents." then, only when
         non-zero, " <c> values disagree." " <m> required values are missing." " <f> rows were left out by your
         rules." " <u> pages could not be read." Each clause is a button that filters the grid (disagree,
         missing) or opens the section below (left out, unread).
       - Grid (TableGrid): a real <table> with a sticky header row and a sticky first column (row number).
         Columns in spec order, header text exactly as in the spec, with a small kind marker under computed
         ("worked out"), document ("from the document") and followup ("blank for you") headers. Horizontal
         scroll inside a container at col-wide width; cells single-line, truncated with title = full display.
         100 rows per page with "Show next 100"; filter chips above the grid: All · Disagree (<c>) · Missing (<m>)
         · Could not read (<n unparsed>) — Segmented control.
         Cell look by status:
           ok        → display text; the cell is a button that opens the cell panel. Money/number/percent
                       right-aligned; money with two decimals as display gives it.
           conflict  → honey wash (changed-bg/changed-fg) "<k> values" — opens the panel.
           unparsed  → the as-written text in italics with a small coral dot; title "Hive could not read
                       this as a <type label lower-case>."
           empty + required → coral wash (missing-bg/fg) "Missing".
           empty (not required) → nothing.
           computed  → display, plain (opens the panel showing the rule and its inputs).
           followup  → empty with a dashed bottom border.
         Rows flagged "removed_in_version" show the row muted with "Removed" in the change column.
       - Cell panel (a right-side sheet on desktop, a bottom sheet under 760px; Escape and an × close it; focus
         returns to the cell): header name; the value large; "As written: “<asWritten>”" when it differs from the
         display; for each source: the quote in the quote font (Source Serif) and a SourceRef chip (document +
         page) that opens the evidence viewer at that page with that quote; conflict: each candidate with its
         own quote and chip, under "The documents disagree:"; history (policy kept the others): "Also found:"
         list with chips; computed: the rule sentence and the input cells' values; flags in plain words:
         year_from_document "The year was taken from the document's own dates."; model_value_differs → do not
         show; filter_value_missing:<k> "This row has no <H>, so the rule on <H> could not be checked.";
         input_conflict/input_empty/input_unparsed → "<H> could not be worked out because <input H> is
         <in dispute|empty|unreadable>."; cannot_convert_period "Hive does not convert a per-day value."
         Any other flag is not shown.
       - Totals (below the grid, a small card): each total "<label>: <value with the column's format>" and,
         when rowsSkipped > 0, " (<rowsSkipped> rows not counted: their value is missing, unreadable or in
         dispute)".
       - Disclosure "Rows left out by your rules": per filter, the rule sentence and the count.
       - Disclosure "Documents" (open by default when any page could not be read): each document with "<rows>
         rows" and, when pages are unread, "Pages <list> could not be read: <reason words>" where too_dense
         "too much on the page to read in one pass", timeout "reading took too long", model_unavailable
         "reading was not available", unreadable_answer "the reading could not be used", missing "no text for
         this page". Documents with status no_rows say "No rows".
       - Disclosure "How this table was built": the describeTableSpec rules.
       Keyboard: grid cells are focusable buttons in reading order; arrow keys are not required.
       Accessibility: <th scope="col">; the conflict/missing words are text, not colour only.
   7d. Use the existing date formatting helpers (formatTableDates or the ones the reports page uses) for
       dates in prose; grid date cells show the cell display as given (YYYY-MM-DD) for now (formats are EX-3).
   7e. Chip labels: the evidence viewer needs labels per document id: build them from result.documents
       (fileName). pageCountFor from the run's documents (totalPages).

------------------------------------------------------------------------------------------------
8. Small engine additions (packages/contracts/src/tables)
   - Export from the index whatever the client needs (validateTableSpec, describeTableSpec, types).
     Make sure nothing the client imports pulls node:crypto into the browser bundle: specDigest stays
     server-only (split the module if needed). Check with `next build` output that no node built-in is in a
     client chunk.
   - `columnKeyFromHeader(header, takenKeys)` (pure) for the editor; tests.
   - `removeColumn(spec, key)` returning { spec, removedRules: number } that drops every rule using the key
     (merge.by entries — and merge itself if `by` becomes empty —, policies naming it or using it as `by`,
     version (if it is the version column, also remove the version-only change compute column), compare
     entries, filters, totals (column or where), sort, computes naming it). The result must validate; tests
     for each rule kind.

------------------------------------------------------------------------------------------------
9. Tests
   - Contracts: describeTableSpec sentences; columnKeyFromHeader; removeColumn; all five EX-1 templates (from
     eval/tables/templates, in an eval test) produce the expected rule lists (eval may use domain words).
   - Web: draft route (validation, membership 404, spec null → 422, invalid → one retry → 422, success shape,
     timeout → 503); GET runs list; render-table-spec; TableBuilder (describe → draft → review; paste JSON
     path; ?from= prefill; remove a column used by a filter removes the filter and toasts; validation disables
     Build; Build posts and navigates); TableRunView (polling stops on SUCCEEDED; summary clauses; status cell
     looks; panel shows quote + chip for ok, conflict candidates, computed rule; unread pages wording; totals
     skipped wording); nav: Tables shows for startingView "clients" and for staff on a client hive, hidden for
     an own-hive starting view "own" user.
   - Planner pytest for table_spec. Wire tests.
   - Domain-word lint passes unchanged.

------------------------------------------------------------------------------------------------
10. Docs
   docs/HiveForYou-NEXT.md: EX-2 section (screens, the draft task, migration, Oracle rebuild).

------------------------------------------------------------------------------------------------
Run npm run typecheck, npm run lint, npm test, `py -m pytest infra/oracle/test_v4_planner.py -q`, and
`npm run build -w apps/web` (or the repo's build command) and confirm no node built-in lands in a client chunk.
Confirm `git branch --show-current` is ex-2-table-screen. Commit
"EX-2: Tables screen — draft spec from plain words or headers, spec editor, build, table with page-level evidence"
and push. Do not merge.

Report: files changed; test counts; screenshots are not needed; any rule you could not follow exactly and why;
anything in the existing UI kit you had to extend.
