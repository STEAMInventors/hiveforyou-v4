"use client";

import {
  describeTableSpec,
  formatSpecNumber,
  type ColumnType,
  type ExtractedCell,
  type ExtractedTable,
  type TableSpec,
} from "@hiveforyou/contracts";
import { useEffect, useRef } from "react";

import { SourceRef } from "@/components/ui/SourceRef";
import { TYPE_LABEL } from "./table-editor";

type TableGridProps = {
  spec: TableSpec;
  result: ExtractedTable;
  rows: ExtractedTable["rows"];
  onOpen: (rowId: string, columnKey: string, opener: HTMLElement) => void;
};

export function TableGrid({ spec, result, rows, onOpen }: TableGridProps) {
  const changeKey = spec.columns.find((column) => column.compute?.op === "change_from_previous_version")?.key ?? null;
  return (
    <div className="max-w-col-wide overflow-x-auto rounded-input border border-line bg-paper" data-testid="table-grid">
      <table className="w-max min-w-full border-collapse text-small">
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 top-0 z-20 bg-paper px-2 py-2 text-left text-meta font-medium text-ink-3">#</th>
            {spec.columns.map((column) => (
              <th key={column.key} scope="col" className="sticky top-0 z-10 bg-paper px-2 py-2 text-left font-semibold text-ink">
                {column.header}
                {column.source === "computed" ? <span className="mt-0.5 block text-meta font-normal text-ink-3">worked out</span> : null}
                {column.source === "document" ? <span className="mt-0.5 block text-meta font-normal text-ink-3">from the document</span> : null}
                {column.source === "followup" ? <span className="mt-0.5 block text-meta font-normal text-ink-3">blank for you</span> : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const removed = row.flags.includes("removed_in_version");
            return (
              <tr key={row.rowId} className={removed ? "text-ink-3" : undefined}>
                <th scope="row" className="sticky left-0 z-10 bg-paper px-2 py-1.5 text-left text-meta font-medium text-ink-3">{result.rows.findIndex((item) => item.rowId === row.rowId) + 1}</th>
                {spec.columns.map((column) => {
                  const cell = row.cells[column.key];
                  const resultColumn = result.columns.find((item) => item.key === column.key);
                  const type = resultColumn?.type ?? column.type;
                  if (removed && column.key === changeKey) {
                    return <td key={column.key} className="px-2 py-1.5">Removed</td>;
                  }
                  return (
                    <td key={column.key} className="max-w-[220px] px-2 py-1.5">
                      <CellView
                        cell={cell}
                        type={type}
                        required={column.required}
                        onOpen={(opener) => onOpen(row.rowId, column.key, opener)}
                      />
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CellView({
  cell,
  type,
  required,
  onOpen,
}: {
  cell: ExtractedCell | undefined;
  type: ColumnType;
  required: boolean;
  onOpen: (opener: HTMLElement) => void;
}) {
  if (!cell || (cell.status === "empty" && !required)) return null;
  const numeric = type === "money" || type === "number" || type === "percent";
  const align = numeric ? "text-right" : "text-left";
  if (cell.status === "empty" && required) {
    return <span className="inline-block rounded-[4px] bg-missing-bg px-1.5 py-0.5 text-missing-fg">Missing</span>;
  }
  if (cell.status === "unparsed") {
    return (
      <span className="inline-flex max-w-full items-center gap-1 italic" title={`Hive could not read this as a ${TYPE_LABEL[type].toLowerCase()}.`}>
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-coral" aria-hidden />
        <span className="truncate">{cell.asWritten || cell.display}</span>
      </span>
    );
  }
  if (cell.status === "followup") {
    return <span className="inline-block min-w-6 border-b border-dashed border-ink-3" />;
  }
  const label = cell.status === "conflict" ? `${cell.candidates?.length ?? 0} values` : cell.display;
  const wash = cell.status === "conflict" ? "rounded-[4px] bg-changed-bg px-1.5 py-0.5 text-changed-fg" : "";
  return (
    <button
      type="button"
      className={`block max-w-full truncate border-0 bg-transparent p-0 text-small ${align} ${wash}`}
      title={cell.status === "conflict" ? label : cell.display}
      onClick={(event) => onOpen(event.currentTarget)}
    >
      {label}
    </button>
  );
}

export function CellPanel({
  spec,
  result,
  rowIndex,
  columnKey,
  onClose,
}: {
  spec: TableSpec;
  result: ExtractedTable;
  rowIndex: number;
  columnKey: string;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const row = result.rows[rowIndex];
  const column = spec.columns.find((item) => item.key === columnKey);
  const cell = row?.cells[columnKey];
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (!row || !column || !cell) return null;
  const header = (key: string) => spec.columns.find((item) => item.key === key)?.header ?? key;
  const rule = describeTableSpec(spec).rules.find((item) => item.startsWith(`${column.header} is worked out:`)) ?? null;
  const inputs = column.compute ? inputKeys(column.compute).map((key) => ({ header: header(key), display: row.cells[key]?.display ?? "" })) : [];
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={column.header} data-testid="cell-panel">
      <button type="button" className="absolute inset-0 border-0 bg-ink/30" aria-label="Close" onClick={onClose} />
      <div className="absolute inset-y-0 right-0 flex w-[400px] max-w-full flex-col gap-3 overflow-y-auto bg-paper p-5 shadow-pop max-[759px]:inset-x-0 max-[759px]:top-auto max-[759px]:h-[70vh]">
        <div className="flex items-start justify-between gap-3">
          <h2 className="m-0 text-section font-semibold text-ink">{column.header}</h2>
          <button ref={closeRef} type="button" className="border-0 bg-transparent text-ink-2" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <p className="m-0 text-title-sm font-semibold text-ink">{cell.status === "conflict" ? `${cell.candidates?.length ?? 0} values` : cell.display}</p>
        {cell.asWritten && cell.asWritten !== cell.display ? <p className="m-0 text-small text-ink-2">As written: “{cell.asWritten}”</p> : null}
        {cell.sources.map((source, index) => (
          <Quote key={`${source.documentId}-${source.page}-${index}`} fileName={source.fileName} documentId={source.documentId} page={source.page} quote={source.quote} />
        ))}
        {cell.status === "conflict" && cell.candidates && cell.candidates.length > 0 ? (
          <div>
            <p className="m-0 text-small font-semibold text-ink">The documents disagree:</p>
            {cell.candidates.map((candidate, index) => (
              <div key={index} className="mt-2">
                <p className="m-0 text-small text-ink">{candidate.display}</p>
                {candidate.sources.map((source, sourceIndex) => (
                  <Quote key={`${source.documentId}-${sourceIndex}`} fileName={source.fileName} documentId={source.documentId} page={source.page} quote={source.quote} />
                ))}
              </div>
            ))}
          </div>
        ) : null}
        {cell.history && cell.history.length > 0 ? (
          <div>
            <p className="m-0 text-small font-semibold text-ink">Also found:</p>
            {cell.history.map((item, index) => (
              <div key={index} className="mt-2">
                <p className="m-0 text-small text-ink">{item.display}</p>
                {item.sources.map((source, sourceIndex) => (
                  <Quote key={`${source.documentId}-${sourceIndex}`} fileName={source.fileName} documentId={source.documentId} page={source.page} quote={source.quote} />
                ))}
              </div>
            ))}
          </div>
        ) : null}
        {column.source === "computed" && rule ? (
          <div className="text-small text-ink-2">
            <p className="m-0">{rule}</p>
            {inputs.map((input) => (
              <p key={input.header} className="m-0 mt-1">{input.header}: {input.display}</p>
            ))}
          </div>
        ) : null}
        {flagLines(cell.flags, row.flags, column.key, header).map((line) => (
          <p key={line} className="m-0 text-small text-ink-2">{line}</p>
        ))}
      </div>
    </div>
  );
}

function Quote({ fileName, documentId, page, quote }: { fileName: string; documentId: string; page: number; quote: string }) {
  return (
    <div className="mt-2">
      {quote ? <p className="m-0 font-quote text-small text-ink">“{quote}”</p> : null}
      <SourceRef chip={{ sourceDocumentId: documentId, pageNumber: page, quote, shortLabel: fileName }} />
    </div>
  );
}

function inputKeys(compute: NonNullable<TableSpec["columns"][number]["compute"]>): string[] {
  if (compute.op === "per_period") return [compute.amount, compute.per];
  if (compute.op === "in_window") return [compute.date];
  if (compute.op === "at_least" || compute.op === "is_one_of") return [compute.column];
  if (compute.op === "days_between") return compute.to === "caseDate" ? [compute.from] : [compute.from, compute.to];
  return [];
}

function flagLines(flags: readonly string[], rowFlags: readonly string[], columnKey: string, header: (key: string) => string): string[] {
  const lines: string[] = [];
  for (const flag of [...flags, ...rowFlags]) {
    if (flag === "year_from_document") lines.push("The year was taken from the document's own dates.");
    else if (flag === "cannot_convert_period") lines.push("Hive does not convert a per-day value.");
    else if (flag.startsWith("filter_value_missing:")) {
      const key = flag.slice("filter_value_missing:".length);
      if (key !== columnKey) continue;
      const name = header(key);
      lines.push(`This row has no ${name}, so the rule on ${name} could not be checked.`);
    } else if (flag.startsWith("input_conflict:") || flag.startsWith("input_empty:") || flag.startsWith("input_unparsed:")) {
      const split = flag.indexOf(":");
      const kind = flag.slice(0, split);
      const key = flag.slice(split + 1);
      const word = kind === "input_conflict" ? "in dispute" : kind === "input_empty" ? "empty" : "unreadable";
      lines.push(`${header(columnKey)} could not be worked out because ${header(key)} is ${word}.`);
    }
  }
  return lines;
}

export function formatTotal(type: ColumnType, value: number | null): string {
  if (value == null) return "not available";
  return formatSpecNumber(type, value);
}
