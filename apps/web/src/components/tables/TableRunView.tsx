"use client";

import {
  applyTableView,
  describeTableSpec,
  displayOf,
  formatCellForGrid,
  formatMoneyForGrid,
  formatViewDate,
  normalizeTableView,
  tableRowKeys,
  validateTableSpec,
  type ExtractedTable,
  type TableSpec,
  type TableView,
  type ViewTable,
} from "@hiveforyou/contracts";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";

import { WORKSPACE_SECONDARY } from "@/components/button-classes";
import { EvidenceViewerProvider } from "@/components/study/EvidenceViewer";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { ProgressMeter } from "@/components/ui/ProgressMeter";
import { Segmented } from "@/components/ui/Segmented";
import { Toast } from "@/components/ui/Toast";

import { CellSheet } from "./CellSheet";
import { ColumnsSheet } from "./ColumnsSheet";
import { ExportMenu } from "./ExportMenu";
import { plural } from "./plural";
import { TableGrid, type GridRow } from "./TableGrid";
import { isBuilding, pageCountForResult, proseDate, readTableRun, unreadReason, type TableRunRecord } from "./table-run-model";
import { useTableView } from "./use-table-view";

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const PAGE_SIZE = 200;

const EMPTY_VIEW: TableView = {
  schema: "hive.table-view/1",
  columns: [],
  sort: null,
  wrap: false,
  excludedRows: [],
  picks: {},
  dateFormat: "MDY",
  unpicked: "leave_out",
};

type FilterId = "all" | "pick" | "missing" | "unreadable" | "left";
type ExportFormat = "csv" | "sources" | "xlsx";

type TableRunViewProps = {
  hiveId: string;
  initialRun: unknown;
  initialResult: unknown;
  initialSpec: unknown;
  initialView?: unknown;
  initialViewVersion?: number;
};

export function TableRunView({
  hiveId,
  initialRun,
  initialResult,
  initialSpec,
  initialView = null,
  initialViewVersion = 0,
}: TableRunViewProps) {
  const router = useRouter();
  const seeded = readTableRun(initialRun);
  const seededSpec = readSpec(initialSpec);
  const [run, setRun] = useState<TableRunRecord | null>(seeded);
  const [result, setResult] = useState<ExtractedTable | null>(isTable(initialResult) ? initialResult : null);
  const [spec, setSpec] = useState<TableSpec | null>(seededSpec);
  const [stale, setStale] = useState(false);
  const [filter, setFilter] = useState<FilterId>("all");
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE_SIZE);
  const [openCell, setOpenCell] = useState<{ rowKey: string; columnKey: string; opener: HTMLElement } | null>(null);
  const [columnsOpen, setColumnsOpen] = useState<HTMLElement | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [preparing, setPreparing] = useState<ExportFormat | null>(null);
  const leftOutRef = useRef<HTMLDetailsElement>(null);
  const documentsRef = useRef<HTMLDetailsElement>(null);
  const closeCell = useCallback(() => setOpenCell(null), []);
  const saved = useTableView(
    hiveId,
    seeded?.id ?? "pending",
    seededSpec ? normalizeTableView(initialView, seededSpec) : EMPTY_VIEW,
    initialViewVersion,
  );
  const runId = run?.id ?? null;
  const building = Boolean(run && isBuilding(run.status));
  const replaceIfClean = saved.replaceIfClean;

  useEffect(() => {
    if (!runId || !building) return;
    let stopped = false;
    let timer = 0;
    const started = Date.now();
    const poll = async () => {
      if (stopped) return;
      if (Date.now() - started >= FIFTEEN_MINUTES) {
        setStale(true);
        return;
      }
      try {
        const response = await fetch(`/api/v1/hives/${hiveId}/tables/runs/${runId}`);
        const body = (await response.json()) as { tableRun?: unknown; result?: unknown; spec?: unknown; view?: unknown; viewVersion?: number };
        if (stopped) return;
        const next = readTableRun(body.tableRun);
        if (next) setRun(next);
        if (isTable(body.result)) setResult(body.result);
        const nextSpec = readSpec(body.spec);
        if (nextSpec) {
          setSpec(nextSpec);
          replaceIfClean(normalizeTableView(body.view, nextSpec), typeof body.viewVersion === "number" ? body.viewVersion : 0);
        }
        if (next && isBuilding(next.status)) timer = window.setTimeout(() => void poll(), 4000);
      } catch {
        if (!stopped) timer = window.setTimeout(() => void poll(), 4000);
      }
    };
    timer = window.setTimeout(() => void poll(), 4000);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [hiveId, runId, building, replaceIfClean]);

  if (!run) return <p className="m-0 text-small text-ink-2">We could not find that table.</p>;
  const title = spec?.title || run.specTitle;
  const labels = new Map((result?.documents ?? []).map((document) => [document.documentId, document.fileName]));
  const pageCountFor = result ? pageCountForResult(result) : () => 1;

  return (
    <EvidenceViewerProvider hiveId={hiveId} labels={labels} pageCountFor={pageCountFor}>
      {run.status === "SUCCEEDED" && result && spec ? (
        <ReadyTable
          hiveId={hiveId}
          run={run}
          spec={spec}
          result={result}
          view={saved.view}
          onView={saved.update}
          filter={filter}
          query={query}
          shown={shown}
          onFilter={(id) => {
            setFilter(id);
            setShown(PAGE_SIZE);
          }}
          onQuery={(value) => {
            setQuery(value);
            setShown(PAGE_SIZE);
          }}
          onMore={() => setShown((count) => count + PAGE_SIZE)}
          openCell={openCell}
          onOpen={(rowKey, columnKey, opener) => setOpenCell({ rowKey, columnKey, opener })}
          onClose={closeCell}
          columnsOpen={columnsOpen}
          onColumns={setColumnsOpen}
          exportOpen={exportOpen}
          preparing={preparing}
          onExportOpen={setExportOpen}
          onDownload={async (format) => {
            setPreparing(format);
            try {
              const savedOk = await saved.flush();
              if (!savedOk) return;
              const link = document.createElement("a");
              link.href = `/api/v1/hives/${hiveId}/tables/runs/${run.id}/export?format=${format}`;
              link.hidden = true;
              document.body.appendChild(link);
              link.click();
              link.remove();
            } finally {
              setPreparing(null);
            }
          }}
          onBuilt={(tableRunId) => router.push(`/hives/${hiveId}/tables/${tableRunId}`)}
          leftOutRef={leftOutRef}
          documentsRef={documentsRef}
        />
      ) : (
        <Header hiveId={hiveId} title={title} meta={undefined} actions={null} />
      )}
      {isBuilding(run.status) ? (
        <div data-testid="table-building">
          <ProgressMeter
            received={run.progress.partsDone}
            total={run.progress.partsTotal}
            ariaLabel={`${run.progress.partsDone} of ${run.progress.partsTotal} parts read`}
          />
          <p className="m-0 mt-3 text-small text-ink-2">Reading documents: {run.progress.documentsDone} of {run.progress.documentsTotal}.</p>
          <p className="m-0 mt-1 text-small text-ink-3">You can leave this page. The table keeps building.</p>
          {stale ? <p className="m-0 mt-2 text-small text-ink-2">Still building. Refresh to check again.</p> : null}
        </div>
      ) : null}
      {run.status === "FAILED" ? (
        <div>
          <p className="m-0 text-small text-ink">{run.errorMessage || "The table did not finish."}</p>
          <Link className={`${WORKSPACE_SECONDARY} mt-2`} href={`/hives/${hiveId}/tables/new?from=${run.id}`}>Change and run again</Link>
        </div>
      ) : null}
      <Toast message={saved.toast} onDismiss={() => saved.setToast(null)} />
    </EvidenceViewerProvider>
  );
}

function ReadyTable({
  hiveId,
  run,
  spec,
  result,
  view,
  onView,
  filter,
  query,
  shown,
  onFilter,
  onQuery,
  onMore,
  openCell,
  onOpen,
  onClose,
  columnsOpen,
  onColumns,
  exportOpen,
  preparing,
  onExportOpen,
  onDownload,
  onBuilt,
  leftOutRef,
  documentsRef,
}: {
  hiveId: string;
  run: TableRunRecord;
  spec: TableSpec;
  result: ExtractedTable;
  view: TableView;
  onView: (view: TableView) => void;
  filter: FilterId;
  query: string;
  shown: number;
  onFilter: (id: FilterId) => void;
  onQuery: (value: string) => void;
  onMore: () => void;
  openCell: { rowKey: string; columnKey: string; opener: HTMLElement } | null;
  onOpen: (rowKey: string, columnKey: string, opener: HTMLElement) => void;
  onClose: () => void;
  columnsOpen: HTMLElement | null;
  onColumns: (opener: HTMLElement | null) => void;
  exportOpen: boolean;
  preparing: ExportFormat | null;
  onExportOpen: (open: boolean) => void;
  onDownload: (format: ExportFormat) => void;
  onBuilt: (tableRunId: string) => void;
  leftOutRef: RefObject<HTMLDetailsElement | null>;
  documentsRef: RefObject<HTMLDetailsElement | null>;
}) {
  const table = useMemo(() => applyTableView(spec, result, view, tableRowKeys(spec, result)), [spec, result, view]);
  const missingIds = useMemo(() => new Set(result.missing.filter((item) => spec.columns.some((column) => column.key === item.column)).map((item) => item.rowId)), [result.missing, spec.columns]);
  const visible = table.columns.filter((column) => column.visible);
  const needle = query.trim().toLowerCase();
  const filtered = table.rows.filter((row) => {
    if (filter === "pick" && !visible.some((column) => row.cells[column.key]?.status === "conflict")) return false;
    if (filter === "missing" && !missingIds.has(row.rowId)) return false;
    if (filter === "unreadable" && !visible.some((column) => row.cells[column.key]?.status === "unparsed")) return false;
    if (filter === "left" && row.included) return false;
    if (!needle) return true;
    const haystack = visible.map((column) => searchText(row, column, spec, view)).join(" ").toLowerCase();
    return haystack.includes(needle);
  });
  const numbers = new Map(table.rows.map((row, index) => [row.rowKey, index + 1]));
  const page: GridRow[] = filtered.slice(0, shown).map((row) => ({ row, number: numbers.get(row.rowKey) ?? 0 }));
  const described = describeTableSpec(spec);
  const filterRules = described.actions
    .map((action, index) => (action?.kind === "filter" ? { index: action.index, rule: described.rules[index] ?? "" } : null))
    .filter((item): item is { index: number; rule: string } => item !== null);
  const unread = result.documents.reduce((sum, document) => sum + document.pagesUnread.length, 0);
  const built = proseDate(run.finishedAt ?? run.updatedAt);
  const caseDate = spec.caseDate && run.caseDate ? ` · ${spec.caseDate.label} ${formatViewDate(run.caseDate, "MDY")}` : "";
  const open = openCell ? table.rows.find((row) => row.rowKey === openCell.rowKey) : undefined;
  const openColumn = openCell ? table.columns.find((column) => column.key === openCell.columnKey) : undefined;
  const openViewCell = open && openCell ? open.cells[openCell.columnKey] : undefined;

  function toggle(rowKey: string, ticked: boolean) {
    const excludedRows = ticked
      ? view.excludedRows.filter((key) => key !== rowKey)
      : view.excludedRows.includes(rowKey) ? view.excludedRows : [...view.excludedRows, rowKey];
    onView({ ...view, excludedRows });
  }

  function toggleShown(ticked: boolean) {
    const keys = new Set(filtered.map((row) => row.rowKey));
    const excludedRows = ticked
      ? view.excludedRows.filter((key) => !keys.has(key))
      : [...view.excludedRows, ...[...keys].filter((key) => !view.excludedRows.includes(key))];
    onView({ ...view, excludedRows });
  }

  function cycle(columnKey: string) {
    const current = view.sort?.column === columnKey ? view.sort.direction : null;
    const direction = current === null ? "asc" : current === "asc" ? "desc" : null;
    onView({ ...view, sort: direction ? { column: columnKey, direction } : null });
  }

  return (
    <div className="flex flex-col gap-4">
      <Header
        hiveId={hiveId}
        title={spec.title}
        meta={
          <p className="m-0 mt-1.5 text-small text-ink-2" data-testid="table-summary">
            {`${table.counts.included} of ${plural(table.counts.rows, "row", "rows")} in the export · ${plural(result.documents.length, "document", "documents")} · Built ${built}${caseDate}`}
            {table.counts.toPick > 0 ? (
              <button type="button" className="border-0 bg-transparent p-0 text-small text-honey-deep" onClick={() => onFilter("pick")}>
                {` · ${plural(table.counts.toPick, "value to pick", "values to pick")}`}
              </button>
            ) : null}
          </p>
        }
        actions={
          <>
            <Button variant="secondary" onClick={(event) => onColumns(event.currentTarget)}>
              <ColumnsIcon /> Columns
            </Button>
            <Link className={WORKSPACE_SECONDARY} href={`/hives/${hiveId}/tables/new?from=${run.id}`}>Change and run again</Link>
            <span className="relative">
              <Button onClick={() => onExportOpen(!exportOpen)}>
                Export <Chevron />
              </Button>
              {exportOpen ? (
                <ExportMenu
                  view={view}
                  counts={table.counts}
                  preparing={preparing}
                  onView={onView}
                  onDownload={(format) => void onDownload(format)}
                  onClose={() => onExportOpen(false)}
                  onShowToPick={() => {
                    onExportOpen(false);
                    onFilter("pick");
                  }}
                />
              ) : null}
            </span>
          </>
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented
          ariaLabel="Which rows"
          value={filter}
          onChange={onFilter}
          options={[
            { id: "all", label: `All ${table.counts.rows}` },
            { id: "pick", label: `To pick ${table.rows.filter((row) => visible.some((column) => row.cells[column.key]?.status === "conflict")).length}` },
            { id: "missing", label: `Missing ${table.counts.missing}` },
            { id: "unreadable", label: `Unreadable ${table.counts.unreadable}` },
            { id: "left", label: `Left out ${table.rows.filter((row) => !row.included).length}` },
          ]}
        />
        <input
          className="h-8 rounded-control border border-line bg-paper px-2 text-small text-ink"
          aria-label="Filter rows"
          placeholder="Filter rows"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
        />
      </div>
      <TableGrid
        spec={spec}
        view={view}
        table={table}
        rows={page}
        shownKeys={filtered.map((row) => row.rowKey)}
        onOpen={onOpen}
        onToggle={toggle}
        onToggleShown={toggleShown}
        onSort={cycle}
      />
      {filtered.length > shown ? <Button variant="secondary" onClick={onMore}>Show next 200</Button> : null}
      {filtered.length !== table.rows.length ? (
        <p className="m-0 text-small text-ink-2">{`Showing ${filtered.length} of ${plural(table.rows.length, "row", "rows")}. Export includes every ticked row.`}</p>
      ) : null}
      {spec.totals.length > 0 ? (
        <div className="text-small text-ink" data-testid="table-totals">
          {table.totals.map((total) => {
            const type = spec.columns.find((column) => column.key === spec.totals.find((item) => item.label === total.label)?.column)?.type ?? "number";
            const value = total.value == null ? "not available" : type === "money" ? formatMoneyForGrid(displayOf("money", total.value)) : displayOf(type, total.value);
            return (
              <p key={total.label} className="m-0 flex justify-end gap-6 tabular-nums">
                <span>{total.label}</span>
                <span>
                  {value}
                  {total.rowsSkipped > 0 ? ` ${skippedLine(total)}` : ""}
                </span>
              </p>
            );
          })}
        </div>
      ) : null}
      <Disclosure title="Rows left out by your rules" detailsRef={leftOutRef}>
        <ul className="m-0 list-disc ps-5 text-small text-ink-2">
          {filterRules.map((item) => (
            <li key={item.index}>{item.rule} {plural(result.stats.filteredOut[String(item.index)] ?? 0, "row", "rows")}.</li>
          ))}
        </ul>
      </Disclosure>
      <Disclosure title="Documents" defaultOpen={unread > 0} detailsRef={documentsRef}>
        <ul className="m-0 flex list-none flex-col gap-2 p-0 text-small text-ink-2">
          {result.documents.map((document) => (
            <li key={document.documentId}>
              <span className="font-semibold text-ink">{document.fileName}</span>
              {document.status === "no_rows" ? " No rows" : ` ${plural(document.rowsFound, "row", "rows")}`}
              {groupUnread(document.pagesUnread).map((line) => (
                <span key={line} className="mt-1 block">{line}</span>
              ))}
            </li>
          ))}
        </ul>
      </Disclosure>
      <Disclosure title="How this table was built">
        <ul className="m-0 list-disc ps-5 text-small text-ink-2">
          {described.rules.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </Disclosure>
      {open && openCell && openColumn && openViewCell ? (
        <CellSheet
          spec={spec}
          header={openColumn.header}
          rowNumber={numbers.get(open.rowKey) ?? 0}
          columnKey={openCell.columnKey}
          cell={openViewCell}
          rowFlags={open.flags}
          opener={openCell.opener}
          onClose={onClose}
          onPick={(display) => onView({
            ...view,
            picks: { ...view.picks, [open.rowKey]: { ...view.picks[open.rowKey], [openCell.columnKey]: display } },
          })}
          onUndo={() => {
            const nextRow = { ...view.picks[open.rowKey] };
            delete nextRow[openCell.columnKey];
            const picks = { ...view.picks };
            if (Object.keys(nextRow).length === 0) delete picks[open.rowKey];
            else picks[open.rowKey] = nextRow;
            onView({ ...view, picks });
          }}
        />
      ) : null}
      {columnsOpen ? (
        <ColumnsSheet
          spec={spec}
          view={view}
          hiveId={hiveId}
          caseDate={run.caseDate}
          fromTableRunId={run.id}
          opener={columnsOpen}
          onView={onView}
          onClose={() => onColumns(null)}
          onBuilt={onBuilt}
        />
      ) : null}
    </div>
  );
}

function Header({
  hiveId,
  title,
  meta,
  actions,
}: {
  hiveId: string;
  title: string;
  meta: ReactNode;
  actions: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <nav aria-label="Breadcrumb" className="mb-2 text-meta text-ink-3">
          <ol className="m-0 flex list-none flex-wrap items-center gap-1 p-0">
            <li><Link href={`/hives/${hiveId}/tables`} className="text-blue-deep no-underline hover:underline">Tables</Link></li>
            <li aria-hidden>›</li>
            <li className="text-ink">{title}</li>
          </ol>
        </nav>
        <h1 className="m-0 font-brand text-title-sm font-semibold text-ink min-[600px]:text-title">{title}</h1>
        {meta}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

function searchText(row: ViewTable["rows"][number], column: ViewTable["columns"][number], spec: TableSpec, view: TableView): string {
  const cell = row.cells[column.key];
  const required = spec.columns.find((item) => item.key === column.key)?.required === true;
  if (cell?.status === "conflict") return `${cell.candidates?.length ?? 0} values`;
  if (cell?.status === "unparsed") return cell.asWritten ?? "";
  if (required && (!cell || cell.status === "empty")) return "—";
  return formatCellForGrid(cell, column.type, view.dateFormat);
}

function skippedLine(total: ViewTable["totals"][number]): string {
  const reasons: string[] = [];
  if (total.skippedReasons.missing > 0) reasons.push(`${total.skippedReasons.missing} missing`);
  if (total.skippedReasons.unreadable > 0) reasons.push(`${total.skippedReasons.unreadable} unreadable`);
  if (total.skippedReasons.toPick > 0) reasons.push(`${total.skippedReasons.toPick} to pick`);
  const lead = plural(total.rowsSkipped, "row not counted", "rows not counted");
  return reasons.length > 0 ? `${lead}: ${reasons.join(", ")}` : lead;
}

function groupUnread(pages: readonly { page: number; reason: string }[]): string[] {
  const groups = new Map<string, number[]>();
  for (const item of pages) {
    const list = groups.get(item.reason) ?? [];
    list.push(item.page);
    groups.set(item.reason, list);
  }
  return [...groups.entries()].map(([reason, list]) => {
    const label = list.length === 1 ? `Page ${list[0]} could not be read` : `Pages ${list.join(", ")} could not be read`;
    return `${label}: ${unreadReason(reason)}.`;
  });
}

function readSpec(value: unknown): TableSpec | null {
  if (!value) return null;
  const validated = validateTableSpec(value);
  return validated.ok ? validated.value : null;
}

function isTable(value: unknown): value is ExtractedTable {
  return Boolean(value && typeof value === "object" && "rows" in value && "documents" in value);
}

function ColumnsIcon() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.4">
      <rect x="2" y="2" width="12" height="12" rx="1" />
      <path d="M6 2v12M10 2v12M2 6h12M2 10h12" />
    </svg>
  );
}

function Chevron() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
