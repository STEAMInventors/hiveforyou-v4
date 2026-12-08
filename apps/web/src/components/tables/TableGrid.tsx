"use client";

import {
  formatCellForGrid,
  type ColumnType,
  type TableSpec,
  type TableView,
  type ViewCell,
  type ViewRow,
  type ViewTable,
} from "@hiveforyou/contracts";
import { useEffect, useRef, useState } from "react";

import { LeafCheck } from "@/components/ui/status-marks";

export type GridRow = { row: ViewRow; number: number };

type TableGridProps = {
  spec: TableSpec;
  view: TableView;
  table: ViewTable;
  rows: readonly GridRow[];
  shownKeys: readonly string[];
  onOpen: (rowKey: string, columnKey: string, opener: HTMLElement) => void;
  onToggle: (rowKey: string, ticked: boolean) => void;
  onToggleShown: (ticked: boolean) => void;
  onSort: (columnKey: string) => void;
};

export function TableGrid({ spec, view, table, rows, shownKeys, onOpen, onToggle, onToggleShown, onSort }: TableGridProps) {
  const headerRef = useRef<HTMLInputElement>(null);
  const shown = new Set(shownKeys);
  const shownRows = table.rows.filter((row) => shown.has(row.rowKey));
  const tickedCount = shownRows.filter((row) => !view.excludedRows.includes(row.rowKey)).length;
  const allTicked = shownRows.length > 0 && tickedCount === shownRows.length;
  const someTicked = tickedCount > 0 && !allTicked;
  const changeKey = spec.columns.find((column) => column.compute?.op === "change_from_previous_version")?.key ?? null;
  const firstVisible = table.columns.find((column) => column.visible)?.key ?? null;
  const [rowSheet, setRowSheet] = useState<{ row: ViewRow; number: number } | null>(null);
  useEffect(() => {
    if (headerRef.current) headerRef.current.indeterminate = someTicked;
  }, [someTicked]);

  return (
    <div className="max-w-col-wide overflow-x-auto" data-testid="table-grid">
      <table className="w-max min-w-full border-collapse text-small tabular-nums">
        <thead>
          <tr className="h-8 max-[759px]:min-h-11">
            <th scope="col" className="sticky left-0 top-0 z-30 w-8 border-[0.5px] border-line bg-mist p-0 max-[759px]:w-[44px]">
              <label className="flex h-8 w-8 items-center justify-center max-[759px]:h-[44px] max-[759px]:w-[44px]">
                <input
                  ref={headerRef}
                  type="checkbox"
                  aria-label="Include all shown rows"
                  checked={allTicked}
                  onChange={() => onToggleShown(!allTicked)}
                />
              </label>
            </th>
            <th scope="col" className="sticky left-8 top-0 z-30 w-10 border-[0.5px] border-line bg-mist p-[6px] text-left text-meta font-medium text-ink-3 max-[759px]:left-[44px] max-[759px]:min-w-[44px]">#</th>
            {table.columns.filter((column) => column.visible).map((column) => {
              const sorting = view.sort?.column === column.key ? view.sort.direction : null;
              const ariaSort = sorting === "asc" ? "ascending" : sorting === "desc" ? "descending" : "none";
              return (
                <th key={column.key} scope="col" aria-sort={ariaSort} className={`sticky top-0 z-20 border-[0.5px] border-line bg-mist p-[6px] text-left font-semibold text-ink ${column.key === firstVisible ? "max-[759px]:left-[88px] max-[759px]:z-30" : ""}`}>
                  <button type="button" className="inline-flex items-center border-0 bg-transparent p-0 text-left text-small font-semibold text-ink max-[759px]:min-h-11" onClick={() => onSort(column.key)}>
                    {column.header}
                    {sorting === "asc" ? <span aria-hidden> ↑</span> : null}
                    {sorting === "desc" ? <span aria-hidden> ↓</span> : null}
                  </button>
                  {column.source === "computed" ? <span className="mt-0.5 block text-meta font-normal text-ink-3">worked out</span> : null}
                  {column.source === "document" ? <span className="mt-0.5 block text-meta font-normal text-ink-3">from the document</span> : null}
                  {column.source === "followup" ? <span className="mt-0.5 block text-meta font-normal text-ink-3">blank for you</span> : null}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ row, number }) => {
            const removed = row.flags.includes("removed_in_version");
            const ticked = !view.excludedRows.includes(row.rowKey);
            return (
              <tr key={row.rowKey} className={`h-8 max-[759px]:min-h-11 ${ticked && !removed ? "text-ink" : "text-ink-3"}`}>
                <th scope="row" className="sticky left-0 z-10 w-8 border-[0.5px] border-line bg-paper p-0 max-[759px]:w-[44px]">
                  <label className="flex h-8 w-8 items-center justify-center max-[759px]:h-[44px] max-[759px]:w-[44px]">
                    <input
                      type="checkbox"
                      aria-label={`Include row ${number} in the export`}
                      checked={ticked}
                      onChange={() => onToggle(row.rowKey, !ticked)}
                    />
                  </label>
                </th>
                <td className="sticky left-8 z-10 border-[0.5px] border-line bg-paper p-[6px] text-meta text-ink-3 max-[759px]:left-[44px] max-[759px]:min-w-[44px]">
                  <button
                    type="button"
                    data-testid={`table-row-number-${number}`}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center border-0 bg-transparent p-0 text-meta text-ink-3"
                    onClick={() => setRowSheet({ row, number })}
                  >
                    {number}
                  </button>
                </td>
                {table.columns.filter((column) => column.visible).map((column) => {
                  if (removed && column.key === changeKey) {
                    return <td key={column.key} className="border-[0.5px] border-line p-[6px]">Removed</td>;
                  }
                  const specColumn = spec.columns.find((item) => item.key === column.key);
                  return (
                    <td key={column.key} className={`relative border-[0.5px] border-line bg-paper p-[6px] ${column.key === firstVisible ? "max-[759px]:sticky max-[759px]:left-[88px] max-[759px]:z-10" : ""} ${alignClass(column.type)} ${view.wrap ? "whitespace-normal" : "max-w-[220px]"}`}>
                      <CellButton
                        cell={row.cells[column.key]}
                        type={column.type}
                        required={specColumn?.required === true}
                        dateFormat={view.dateFormat}
                        wrap={view.wrap}
                        onOpen={(opener) => onOpen(row.rowKey, column.key, opener)}
                      />
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      {rowSheet ? (
        <TableRowSheet
          row={rowSheet.row}
          number={rowSheet.number}
          columns={table.columns.filter((column) => column.visible)}
          dateFormat={view.dateFormat}
          onClose={() => setRowSheet(null)}
        />
      ) : null}
    </div>
  );
}

function TableRowSheet({
  row,
  number,
  columns,
  dateFormat,
  onClose,
}: {
  row: ViewRow;
  number: number;
  columns: ViewTable["columns"];
  dateFormat: TableView["dateFormat"];
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end" data-testid="table-row-sheet">
      <button type="button" className="absolute inset-0 border-0 bg-ink/30" aria-label="Close" onClick={onClose} />
      <div role="dialog" aria-label={`Row ${number}`} className="relative max-h-[92dvh] w-full overflow-y-auto rounded-t-[14px] border border-line-strong bg-paper p-4 shadow-pop">
        <h2 className="m-0 font-brand text-[20px] font-semibold text-ink">Row {number}</h2>
        <dl className="m-0 mt-2">
          {columns.map((column) => {
            const cell = row.cells[column.key];
            const source = cell && "sources" in cell ? cell.sources[0] : undefined;
            return (
              <div key={column.key} className="border-t border-line py-3">
                <dt className="text-[13px] text-ink-3">{column.header}</dt>
                <dd className="m-0 mt-1 text-[15px] text-ink">{formatCellForGrid(cell, column.type, dateFormat) || "—"}</dd>
                {source?.quote ? (
                  <p className="m-0 mt-1 text-[13px] text-ink-3">
                    p.{source.page} · {source.quote}
                  </p>
                ) : null}
              </div>
            );
          })}
        </dl>
      </div>
    </div>
  );
}

function alignClass(type: ColumnType): string {
  if (type === "money" || type === "number" || type === "percent" || type === "integer") return "text-right";
  return "text-left";
}

function CellButton({
  cell,
  type,
  required,
  dateFormat,
  wrap,
  onOpen,
}: {
  cell: ViewCell | undefined;
  type: ColumnType;
  required: boolean;
  dateFormat: TableView["dateFormat"];
  wrap: boolean;
  onOpen: (opener: HTMLElement) => void;
}) {
  const missing = required && (!cell || cell.status === "empty");
  const conflict = cell?.status === "conflict";
  const unreadable = cell?.status === "unparsed";
  const picked = cell?.status === "picked";
  const text = conflict
    ? `${cell?.candidates?.length ?? 0} values`
    : missing
      ? "—"
      : unreadable
        ? (cell?.asWritten ?? "")
        : formatCellForGrid(cell, type, dateFormat);
  const marked = Boolean(conflict || missing || unreadable || picked);
  if (!marked && text === "") return null;
  const tone = conflict ? "text-honey-deep" : "";
  return (
    <button
      type="button"
      className={`relative block w-full border-0 bg-transparent p-0 text-left text-small tabular-nums max-[759px]:min-h-11 max-[759px]:py-2 ${tone} ${wrap ? "whitespace-normal" : "truncate"} ${unreadable ? "italic" : ""}`}
      title={wrap ? undefined : text}
      onClick={(event) => onOpen(event.currentTarget)}
    >
      {conflict ? <Corner tone="border-t-honey" label="To pick" /> : null}
      {missing ? <Corner tone="border-t-coral" label="Missing" /> : null}
      {unreadable ? <Corner tone="border-t-ink-3" label="Unreadable" /> : null}
      {picked ? (
        <>
          <span className="me-1 inline-flex align-middle"><LeafCheck /></span>
          <span className="sr-only">You picked this value</span>
        </>
      ) : null}
      {text}
    </button>
  );
}

function Corner({ tone, label }: { tone: string; label: string }) {
  return (
    <>
      <span className={`pointer-events-none absolute right-0 top-0 h-0 w-0 border-l-[7px] border-t-[7px] border-l-transparent ${tone}`} aria-hidden />
      <span className="sr-only">{label}</span>
    </>
  );
}
