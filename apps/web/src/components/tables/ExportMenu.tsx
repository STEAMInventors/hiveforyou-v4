"use client";

import type { TableView, ViewTable } from "@hiveforyou/contracts";
import { useEffect, useRef } from "react";

import { Segmented } from "@/components/ui/Segmented";
import { SheetHandle } from "@/components/workspace/SheetHandle";

import { plural } from "./plural";

type Format = "csv" | "sources" | "xlsx";

const ACTIONS: { id: Format; label: string; detail: string }[] = [
  { id: "csv", label: "CSV", detail: "The table with your headers, ready to import." },
  { id: "sources", label: "Sources (CSV)", detail: "Document, page and quote for every value." },
  { id: "xlsx", label: "Excel", detail: "The table, its sources and how it was built." },
];

export function ExportMenu({
  view,
  counts,
  preparing,
  onView,
  onDownload,
  onClose,
  onShowToPick,
}: {
  view: TableView;
  counts: ViewTable["counts"];
  preparing: Format | null;
  onView: (view: TableView) => void;
  onDownload: (format: Format) => void;
  onClose: () => void;
  onShowToPick: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = panelRef.current;
    if (!root) return;
    const focusable = () => [...root.querySelectorAll<HTMLElement>("button, input")].filter((item) => !item.hasAttribute("disabled"));
    focusable()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    root.addEventListener("keydown", onKey);
    return () => root.removeEventListener("keydown", onKey);
  }, [onClose]);

  const unpickedLeftOut = view.unpicked === "leave_out" ? counts.unpicked : 0;

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Export"
      data-testid="export-menu"
      className="absolute right-0 z-40 mt-2 w-[320px] max-w-[calc(100vw-2rem)] rounded-input border border-line-strong bg-paper p-3 shadow-pop max-[759px]:fixed max-[759px]:inset-x-0 max-[759px]:bottom-0 max-[759px]:right-0 max-[759px]:z-50 max-[759px]:mt-0 max-[759px]:max-h-[92dvh] max-[759px]:w-full max-[759px]:overflow-y-auto max-[759px]:rounded-t-[14px]"
    >
      <SheetHandle onClose={onClose} testId="export-sheet-handle" />
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {ACTIONS.map((action) => (
          <li key={action.id}>
            <button
              type="button"
              className="w-full border-0 bg-transparent p-1 text-left"
              disabled={preparing !== null}
              onClick={() => onDownload(action.id)}
            >
              <span className="block text-small font-semibold text-ink">{preparing === action.id ? "Preparing…" : action.label}</span>
              <span className="block text-meta text-ink-3">{action.detail}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-3 border-t border-line pt-3">
        <p className="m-0 mb-1 text-small text-ink">Dates</p>
        <Segmented
          ariaLabel="Dates"
          value={view.dateFormat}
          onChange={(dateFormat) => onView({ ...view, dateFormat })}
          options={[
            { id: "MDY", label: "MM/DD/YYYY" },
            { id: "ISO", label: "YYYY-MM-DD" },
          ]}
        />
        <fieldset className="mt-3 border-0 p-0">
          <legend className="text-small text-ink">Rows with a value not picked</legend>
          <label className="mt-1 flex items-center gap-2 text-small text-ink">
            <input
              type="radio"
              name="unpicked"
              checked={view.unpicked === "leave_out"}
              onChange={() => onView({ ...view, unpicked: "leave_out" })}
            />
            Leave the row out
          </label>
          <label className="mt-1 flex items-center gap-2 text-small text-ink">
            <input
              type="radio"
              name="unpicked"
              checked={view.unpicked === "blank"}
              onChange={() => onView({ ...view, unpicked: "blank" })}
            />
            Keep the row, leave the value blank
          </label>
        </fieldset>
      </div>
      <p className="m-0 mt-3 text-small text-ink" data-testid="export-status">
        {`Exports ${plural(counts.included, "row", "rows")}.`}
        {counts.unticked > 0 ? ` ${plural(counts.unticked, "unticked row left out", "unticked rows left out")}.` : ""}
        {unpickedLeftOut > 0 ? (
          <>
            {" "}
            <button
              type="button"
              className="border-0 bg-transparent p-0 text-small text-ink underline"
              onClick={onShowToPick}
            >
              {plural(unpickedLeftOut, "row left out until you pick a value", "rows left out until you pick a value")}
            </button>
            .
          </>
        ) : null}
      </p>
    </div>
  );
}
