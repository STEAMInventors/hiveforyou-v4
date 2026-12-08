"use client";

import { defaultTableView, validateTableSpec, type TableSpec, type TableView } from "@hiveforyou/contracts";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { SheetHandle } from "@/components/workspace/SheetHandle";

import { TYPE_LABEL } from "./table-editor";

export function ColumnsSheet({
  spec,
  view,
  hiveId,
  caseDate,
  fromTableRunId,
  opener,
  onView,
  onClose,
  onBuilt,
}: {
  spec: TableSpec;
  view: TableView;
  hiveId: string;
  caseDate: string | null;
  fromTableRunId: string;
  opener: HTMLElement | null;
  onView: (view: TableView) => void;
  onClose: () => void;
  onBuilt: (tableRunId: string) => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [request, setRequest] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<TableSpec | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const [rebuilding, setRebuilding] = useState(false);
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

  function move(from: number, to: number) {
    if (to < 0 || to >= view.columns.length || from === to) return;
    const columns = [...view.columns];
    const [item] = columns.splice(from, 1);
    if (!item) return;
    columns.splice(to, 0, item);
    onView({ ...view, columns });
  }

  function headerFor(key: string, header: string) {
    onView({
      ...view,
      columns: view.columns.map((column) => (column.key === key ? { ...column, header } : column)),
    });
  }

  async function addColumn() {
    const text = request.trim();
    if (!text || adding) return;
    setAdding(true);
    setError(null);
    setDraft(null);
    try {
      const response = await fetch(`/api/v1/hives/${hiveId}/tables/drafts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          request: `Add one column: ${text}. Change nothing else.`,
          currentSpec: spec,
          requestId: crypto.randomUUID(),
        }),
      });
      const body = (await response.json()) as { spec?: unknown; error?: string; errors?: string[] };
      if (!response.ok || !body.spec) {
        setError(readError(body) ?? "We could not turn that into a table. Try saying what one row is and which columns you need.");
        return;
      }
      const validated = validateTableSpec(body.spec);
      if (!validated.ok) {
        setError(validated.errors.join(" "));
        return;
      }
      const known = new Set(spec.columns.map((column) => column.key));
      setDraft(validated.value);
      setAdded(validated.value.columns.filter((column) => !known.has(column.key)).map((column) => column.header));
    } catch {
      setError("Drafting is not available right now. Please try again.");
    } finally {
      setAdding(false);
    }
  }

  async function rebuild() {
    if (!draft || rebuilding) return;
    setRebuilding(true);
    setError(null);
    try {
      const response = await fetch(`/api/v1/hives/${hiveId}/tables/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          spec: draft,
          caseDate,
          requestId: crypto.randomUUID(),
          fromTableRunId,
        }),
      });
      const body = (await response.json()) as { tableRun?: { id?: string }; error?: string };
      if (response.status === 202 && body.tableRun?.id) {
        onBuilt(body.tableRun.id);
        return;
      }
      setError(typeof body.error === "string" ? body.error : "Could not start the table. Please try again.");
    } catch {
      setError("Could not start the table. Please try again.");
    } finally {
      setRebuilding(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Columns" data-testid="columns-panel">
      <button type="button" className="absolute inset-0 border-0 bg-ink/30" aria-label="Close" onClick={onClose} />
      <div className="absolute inset-y-0 right-0 flex w-[400px] max-w-full flex-col overflow-y-auto border-l border-line-strong bg-paper p-5 shadow-pop max-[759px]:inset-x-0 max-[759px]:top-auto max-[759px]:h-auto max-[759px]:max-h-[92dvh] max-[759px]:rounded-t-[14px] max-[759px]:border max-[759px]:border-line-strong">
        <SheetHandle onClose={onClose} />
        <div className="flex items-start justify-between gap-3">
          <h2 className="m-0 text-section font-semibold text-ink">Columns</h2>
          <button ref={closeRef} type="button" className="inline-flex h-10 w-10 items-center justify-center border-0 bg-transparent text-ink-2 max-[759px]:h-11 max-[759px]:w-11" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {view.columns.map((column, index) => {
            const specColumn = spec.columns.find((item) => item.key === column.key);
            return (
              <li key={column.key} data-column-index={index} className="flex flex-wrap items-center gap-2">
                <DragHandle index={index} onMove={move} />
                <button type="button" aria-label={`Move ${column.header} up`} disabled={index === 0} onClick={() => move(index, index - 1)}>↑</button>
                <button type="button" aria-label={`Move ${column.header} down`} disabled={index === view.columns.length - 1} onClick={() => move(index, index + 1)}>↓</button>
                <label className="flex items-center gap-1 text-small text-ink">
                  <input
                    type="checkbox"
                    aria-label={`Show ${column.header}`}
                    checked={column.visible}
                    onChange={() => onView({
                      ...view,
                      columns: view.columns.map((item) => (item.key === column.key ? { ...item, visible: !item.visible } : item)),
                    })}
                  />
                  Show
                </label>
                <HeaderField
                  header={column.header}
                  specHeader={specColumn?.header ?? column.header}
                  onCommit={(header) => headerFor(column.key, header)}
                />
                <span className="text-meta text-ink-3">{kindLine(specColumn)}</span>
              </li>
            );
          })}
        </ul>
        <label className="flex items-center gap-2 text-small text-ink">
          <input type="checkbox" checked={view.wrap} onChange={() => onView({ ...view, wrap: !view.wrap })} />
          Wrap long text
        </label>
        <Button
          variant="quiet"
          onClick={() => onView({ ...view, columns: defaultTableView(spec).columns })}
        >
          Reset
        </Button>
        <div className="border-t border-line pt-3">
          <label className="flex flex-col gap-1 text-small text-ink">
            Add a column
            <input
              className="rounded-control border border-line px-2 py-1"
              value={request}
              placeholder="Describe the column, for example: evaluator's name"
              onChange={(event) => setRequest(event.target.value)}
            />
          </label>
          <div className="mt-2">
            <Button variant="secondary" disabled={adding || request.trim() === ""} onClick={() => void addColumn()}>
              {adding ? "Adding…" : "Add"}
            </Button>
          </div>
          {error ? <p className="m-0 mt-2 text-small text-coral">{error}</p> : null}
          {draft ? (
            <div className="mt-3">
              {added.length > 0 ? <p className="m-0 text-small text-ink">{added.join(", ")}</p> : null}
              <p className="m-0 mt-1 text-small text-ink-2">Rebuilding reads the documents again. It can take a few minutes.</p>
              <div className="mt-2">
                <Button disabled={rebuilding} onClick={() => void rebuild()}>Rebuild with this column</Button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function HeaderField({ header, specHeader, onCommit }: { header: string; specHeader: string; onCommit: (header: string) => void }) {
  const [text, setText] = useState(header);
  useEffect(() => setText(header), [header]);
  return (
    <input
      className="min-w-0 flex-1 rounded-control border border-line px-2 py-1 text-small text-ink"
      aria-label={`Header for ${specHeader}`}
      value={text}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        const trimmed = next.trim();
        if (trimmed) onCommit(trimmed.slice(0, 80));
      }}
      onBlur={() => {
        const trimmed = text.trim();
        onCommit(trimmed ? trimmed.slice(0, 80) : specHeader);
        if (!trimmed) setText(specHeader);
      }}
    />
  );
}

function DragHandle({ index, onMove }: { index: number; onMove: (from: number, to: number) => void }) {
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  return (
    <button
      type="button"
      aria-label="Drag to reorder"
      className="cursor-grab border-0 bg-transparent px-1 text-ink-3"
      onPointerDown={(event) => {
        const handle = event.currentTarget;
        handle.setPointerCapture(event.pointerId);
        let current = index;
        const move = (ev: PointerEvent) => {
          const hit = document.elementFromPoint(ev.clientX, ev.clientY);
          const row = hit?.closest("[data-column-index]");
          const to = Number(row?.getAttribute("data-column-index"));
          if (!Number.isInteger(to) || to === current) return;
          onMoveRef.current(current, to);
          current = to;
        };
        const up = () => {
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("pointerup", up);
        };
        handle.addEventListener("pointermove", move);
        handle.addEventListener("pointerup", up);
      }}
    >
      ⋮⋮
    </button>
  );
}

function kindLine(column: TableSpec["columns"][number] | undefined): string {
  if (!column) return "";
  const type = TYPE_LABEL[column.type];
  if (column.source === "computed") return `Worked out · ${type}`;
  if (column.source === "document") return `From the document · ${type}`;
  if (column.source === "followup") return `Blank for you · ${type}`;
  return `Read · ${type}`;
}

function readError(body: { error?: string; errors?: string[] }): string | null {
  if (typeof body.error === "string" && body.error) return body.error;
  if (Array.isArray(body.errors) && body.errors.length > 0) return body.errors.join(" ");
  return null;
}
