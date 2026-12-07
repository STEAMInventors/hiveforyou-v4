"use client";

import { describeTableSpec, validateTableSpec, type ExtractedTable, type TableSpec } from "@hiveforyou/contracts";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

import { QUIET_LINK_CLASS } from "@/components/button-classes";
import { EvidenceViewerProvider } from "@/components/study/EvidenceViewer";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { HivePageHead } from "@/components/workspace/HivePageHead";
import { ProgressMeter } from "@/components/ui/ProgressMeter";
import { Segmented } from "@/components/ui/Segmented";

import { CellPanel, TableGrid, formatTotal } from "./TableGrid";
import { isBuilding, pageCountForResult, proseDate, readTableRun, unreadReason, type TableRunRecord } from "./table-run-model";

const FIFTEEN_MINUTES = 15 * 60 * 1000;

type FilterId = "all" | "disagree" | "missing" | "unparsed";

type TableRunViewProps = {
  hiveId: string;
  initialRun: unknown;
  initialResult: unknown;
  initialSpec: unknown;
};

export function TableRunView({ hiveId, initialRun, initialResult, initialSpec }: TableRunViewProps) {
  const seeded = readTableRun(initialRun);
  const [run, setRun] = useState<TableRunRecord | null>(seeded);
  const [result, setResult] = useState<ExtractedTable | null>(isTable(initialResult) ? initialResult : null);
  const [spec, setSpec] = useState<TableSpec | null>(readSpec(initialSpec));
  const [stale, setStale] = useState(false);
  const [filter, setFilter] = useState<FilterId>("all");
  const [shown, setShown] = useState(100);
  const [openCell, setOpenCell] = useState<{ rowId: string; columnKey: string } | null>(null);
  const leftOutRef = useRef<HTMLDetailsElement>(null);
  const documentsRef = useRef<HTMLDetailsElement>(null);
  const closeCell = useCallback(() => setOpenCell(null), []);
  const runId = run?.id ?? null;
  const building = Boolean(run && isBuilding(run.status));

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
        const body = (await response.json()) as { tableRun?: unknown; result?: unknown; spec?: unknown };
        if (stopped) return;
        const next = readTableRun(body.tableRun);
        if (next) setRun(next);
        if (isTable(body.result)) setResult(body.result);
        const nextSpec = readSpec(body.spec);
        if (nextSpec) setSpec(nextSpec);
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
  }, [hiveId, runId, building]);

  if (!run) return <p className="m-0 text-small text-ink-2">We could not find that table.</p>;
  const title = spec?.title || run.specTitle;
  const builtOn = proseDate(run.finishedAt ?? run.updatedAt);
  const counted = spec?.caseDate && run.caseDate ? ` · counted back from ${spec.caseDate.label.toLowerCase()} ${proseDate(run.caseDate)}` : "";
  const subtitle = run.status === "SUCCEEDED" ? `Built ${builtOn} from ${run.documentCount} documents${counted}` : undefined;
  const labels = new Map((result?.documents ?? []).map((document) => [document.documentId, document.fileName]));
  const pageCountFor = result ? pageCountForResult(result) : () => 1;

  return (
    <EvidenceViewerProvider hiveId={hiveId} labels={labels} pageCountFor={pageCountFor}>
      <HivePageHead title={title} subtitle={subtitle} breadcrumb={false} />
      <div className="flex flex-wrap gap-2">
        <Link className={QUIET_LINK_CLASS} href={`/hives/${hiveId}/tables/new?from=${run.id}`}>Change and run again</Link>
        <Link className={QUIET_LINK_CLASS} href={`/hives/${hiveId}/tables`}>Back to tables</Link>
      </div>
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
          <Link className={`${QUIET_LINK_CLASS} mt-2`} href={`/hives/${hiveId}/tables/new?from=${run.id}`}>Change and run again</Link>
        </div>
      ) : null}
      {run.status === "SUCCEEDED" && result && spec ? (
        <ReadyTable
          spec={spec}
          result={result}
          filter={filter}
          shown={shown}
          onFilter={setFilter}
          onMore={() => setShown((count) => count + 100)}
          openCell={openCell}
          onOpen={(rowId, columnKey) => setOpenCell({ rowId, columnKey })}
          onClose={closeCell}
          leftOutRef={leftOutRef}
          documentsRef={documentsRef}
        />
      ) : null}
    </EvidenceViewerProvider>
  );
}

function ReadyTable({
  spec,
  result,
  filter,
  shown,
  onFilter,
  onMore,
  openCell,
  onOpen,
  onClose,
  leftOutRef,
  documentsRef,
}: {
  spec: TableSpec;
  result: ExtractedTable;
  filter: FilterId;
  shown: number;
  onFilter: (id: FilterId) => void;
  onMore: () => void;
  openCell: { rowId: string; columnKey: string } | null;
  onOpen: (rowId: string, columnKey: string) => void;
  onClose: () => void;
  leftOutRef: RefObject<HTMLDetailsElement | null>;
  documentsRef: RefObject<HTMLDetailsElement | null>;
}) {
  const rows = result.rows.length;
  const withRows = result.documents.filter((document) => document.rowsFound > 0 || document.status === "rows").length;
  const conflicts = result.conflicts.length;
  const missing = result.missing.length;
  const leftOut = Object.values(result.stats.filteredOut).reduce((sum, count) => sum + count, 0);
  const unread = result.documents.reduce((sum, document) => sum + document.pagesUnread.length, 0);
  const unparsed = result.rows.reduce(
    (sum, row) => sum + Object.values(row.cells).filter((cell) => cell.status === "unparsed").length,
    0,
  );
  const filtered = result.rows.filter((row) => {
    if (filter === "disagree") return Object.values(row.cells).some((cell) => cell.status === "conflict");
    if (filter === "missing") return Object.entries(row.cells).some(([key, cell]) => cell.status === "empty" && spec.columns.find((column) => column.key === key)?.required);
    if (filter === "unparsed") return Object.values(row.cells).some((cell) => cell.status === "unparsed");
    return true;
  });
  const visible = filtered.slice(0, shown);
  const described = describeTableSpec(spec);
  const filterRules = described.actions
    .map((action, index) => (action?.kind === "filter" ? { index: action.index, rule: described.rules[index] ?? "" } : null))
    .filter((item): item is { index: number; rule: string } => item !== null);
  const anyUnread = unread > 0;

  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-small text-ink" data-testid="table-summary">
        {`${rows} rows from ${withRows} of ${result.documents.length} documents.`}
        {conflicts > 0 ? (
          <button type="button" className="border-0 bg-transparent p-0 text-small text-ink underline" onClick={() => onFilter("disagree")}>
            {` ${conflicts} values disagree.`}
          </button>
        ) : null}
        {missing > 0 ? (
          <button type="button" className="border-0 bg-transparent p-0 text-small text-ink underline" onClick={() => onFilter("missing")}>
            {` ${missing} required values are missing.`}
          </button>
        ) : null}
        {leftOut > 0 ? (
          <button type="button" className="border-0 bg-transparent p-0 text-small text-ink underline" onClick={() => openSection(leftOutRef)}>
            {` ${leftOut} rows were left out by your rules.`}
          </button>
        ) : null}
        {unread > 0 ? (
          <button type="button" className="border-0 bg-transparent p-0 text-small text-ink underline" onClick={() => openSection(documentsRef)}>
            {` ${unread} pages could not be read.`}
          </button>
        ) : null}
      </p>
      <Segmented
        ariaLabel="Filter rows"
        value={filter}
        onChange={onFilter}
        options={[
          { id: "all", label: "All" },
          { id: "disagree", label: `Disagree (${conflicts})` },
          { id: "missing", label: `Missing (${missing})` },
          { id: "unparsed", label: `Could not read (${unparsed})` },
        ]}
      />
      <TableGrid spec={spec} result={result} rows={visible} onOpen={onOpen} />
      {filtered.length > shown ? (
        <Button variant="secondary" onClick={onMore}>Show next 100</Button>
      ) : null}
      {result.totals.length > 0 ? (
        <div className="rounded-input border border-line bg-paper px-4 py-3 text-small text-ink">
          {result.totals.map((total) => {
            const type = spec.columns.find((column) => column.key === total.column)?.type ?? "number";
            return (
              <p key={total.label} className="m-0">
                {total.label}: {formatTotal(type, total.value)}
                {total.rowsSkipped > 0 ? ` (${total.rowsSkipped} rows not counted: their value is missing, unreadable or in dispute)` : ""}
              </p>
            );
          })}
        </div>
      ) : null}
      <Disclosure title="Rows left out by your rules" detailsRef={leftOutRef}>
        <ul className="m-0 list-disc ps-5 text-small text-ink-2">
          {filterRules.map((item) => (
            <li key={item.index}>{item.rule} {result.stats.filteredOut[String(item.index)] ?? 0} rows.</li>
          ))}
        </ul>
      </Disclosure>
      <Disclosure title="Documents" defaultOpen={anyUnread} detailsRef={documentsRef}>
        <ul className="m-0 flex list-none flex-col gap-2 p-0 text-small text-ink-2">
          {result.documents.map((document) => (
            <li key={document.documentId}>
              <span className="font-semibold text-ink">{document.fileName}</span>
              {document.status === "no_rows" ? " No rows" : ` ${document.rowsFound} rows`}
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
      {openCell ? (
        <CellPanel
          spec={spec}
          result={result}
          rowIndex={result.rows.findIndex((row) => row.rowId === openCell.rowId)}
          columnKey={openCell.columnKey}
          onClose={onClose}
        />
      ) : null}
    </div>
  );
}

function openSection(ref: RefObject<HTMLDetailsElement | null>) {
  if (!ref.current) return;
  ref.current.open = true;
  ref.current.scrollIntoView({ block: "nearest" });
}

function groupUnread(pages: readonly { page: number; reason: string }[]): string[] {
  const groups = new Map<string, number[]>();
  for (const item of pages) {
    const list = groups.get(item.reason) ?? [];
    list.push(item.page);
    groups.set(item.reason, list);
  }
  return [...groups.entries()].map(([reason, list]) => `Pages ${list.join(", ")} could not be read: ${unreadReason(reason)}.`);
}

function readSpec(value: unknown): TableSpec | null {
  if (!value) return null;
  const validated = validateTableSpec(value);
  return validated.ok ? validated.value : null;
}

function isTable(value: unknown): value is ExtractedTable {
  return Boolean(value && typeof value === "object" && "rows" in value && "documents" in value);
}
