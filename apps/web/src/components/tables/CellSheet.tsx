"use client";

import { describeTableSpec, type TableSpec, type ViewCell } from "@hiveforyou/contracts";
import { useEffect, useRef } from "react";

import { SourceRef } from "@/components/ui/SourceRef";
import { SheetHandle } from "@/components/workspace/SheetHandle";

import { TYPE_LABEL } from "./table-editor";

export function CellSheet({
  spec,
  header,
  rowNumber,
  columnKey,
  cell,
  rowFlags,
  opener,
  onClose,
  onPick,
  onUndo,
}: {
  spec: TableSpec;
  header: string;
  rowNumber: number;
  columnKey: string;
  cell: ViewCell;
  rowFlags: readonly string[];
  opener: HTMLElement | null;
  onClose: () => void;
  onPick: (display: string) => void;
  onUndo: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const column = spec.columns.find((item) => item.key === columnKey);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      opener?.focus();
    };
  }, [onClose, opener]);
  if (!column) return null;
  const rule = describeTableSpec(spec).rules.find((item) => item.startsWith(`${column.header} is worked out:`)) ?? null;
  const nameOf = (key: string) => spec.columns.find((item) => item.key === key)?.header ?? key;
  const inputs = column.compute ? inputKeys(column.compute).map((key) => ({ header: nameOf(key), display: "" })) : [];
  const pickedDisplay = cell.status === "picked" ? cell.display : null;
  const candidates = cell.candidates ?? [];
  const picked = pickedDisplay ? candidates.find((candidate) => candidate.display === pickedDisplay) : undefined;
  const others = picked ? candidates.filter((candidate) => candidate !== picked) : candidates;
  const typeName = TYPE_LABEL[column.type].toLowerCase();

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={`${header} · row ${rowNumber}`} data-testid="cell-panel">
      <button type="button" className="absolute inset-0 border-0 bg-ink/30" aria-label="Close" onClick={onClose} />
      <div className="absolute inset-y-0 right-0 flex w-[400px] max-w-full flex-col overflow-y-auto border-l border-line-strong bg-paper p-5 shadow-pop max-[759px]:inset-x-0 max-[759px]:top-auto max-[759px]:h-auto max-[759px]:max-h-[92dvh] max-[759px]:rounded-t-[14px] max-[759px]:border max-[759px]:border-line-strong">
        <SheetHandle onClose={onClose} />
        <div className="flex items-start justify-between gap-3">
          <h2 className="m-0 text-section font-semibold text-ink">{header} · row {rowNumber}</h2>
          <button ref={closeRef} type="button" className="inline-flex h-10 w-10 items-center justify-center border-0 bg-transparent text-ink-2 max-[759px]:h-11 max-[759px]:w-11" aria-label="Close" onClick={onClose}>×</button>
        </div>
        {cell.status === "unparsed" ? (
          <p className="m-0 text-small text-ink">Hive could not read this as a {typeName}. As written: “{cell.asWritten ?? ""}”</p>
        ) : (
          <p className="m-0 text-title-sm font-semibold text-ink">{cell.status === "conflict" ? `${candidates.length} values` : cell.display}</p>
        )}
        {cell.status !== "unparsed" && cell.asWritten && cell.asWritten !== cell.display ? <p className="m-0 text-small text-ink-2">As written: “{cell.asWritten}”</p> : null}
        {cell.status !== "conflict" ? cell.sources.map((source, index) => (
          <Quote key={`${source.documentId}-${source.page}-${index}`} fileName={source.fileName} documentId={source.documentId} page={source.page} quote={source.quote} />
        )) : null}
        {cell.status === "conflict" || cell.status === "picked" ? (
          <div>
            <p className="m-0 text-small font-semibold text-ink">
              {cell.status === "conflict" ? "The documents disagree. Pick the value to export." : "Picked"}
            </p>
            {picked ? (
              <div className="mt-2">
                <p className="m-0 text-small text-ink">{picked.display}</p>
                <button type="button" className="mt-1 border-0 bg-transparent p-0 text-small text-blue-deep" onClick={onUndo}>Picked · Undo</button>
                {picked.sources.map((source, index) => (
                  <Quote key={`${source.documentId}-${index}`} fileName={source.fileName} documentId={source.documentId} page={source.page} quote={source.quote} />
                ))}
              </div>
            ) : null}
            {others.length > 0 ? <p className="m-0 mt-3 text-small font-semibold text-ink">{picked ? "Other values found" : ""}</p> : null}
            {others.map((candidate, index) => (
              <div key={index} className="mt-2">
                <p className="m-0 text-small text-ink">{candidate.display}</p>
                {cell.status === "conflict" ? (
                  <button type="button" className="mt-1 border-0 bg-transparent p-0 text-small text-blue-deep" onClick={() => onPick(candidate.display)}>Use this</button>
                ) : null}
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
              <p key={input.header} className="m-0 mt-1">{input.header}</p>
            ))}
          </div>
        ) : null}
        {flagLines(cell.flags, rowFlags, column.key, nameOf).map((line) => (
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
