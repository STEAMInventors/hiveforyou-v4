"use client";

import { describeTableSpec, validateTableSpec, type ColumnType, type TableSpec } from "@hiveforyou/contracts";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { Toast } from "@/components/ui/Toast";

import {
  EDITABLE_KINDS,
  KIND_LABEL,
  TYPE_LABEL,
  addColumn,
  columnRule,
  dropColumn,
  dropRule,
  mapSpecErrors,
  moveColumn,
  parseOptions,
  patchColumn,
  setColumnSource,
  setColumnType,
} from "./table-editor";
import { plural } from "./plural";

const FIELD =
  "h-9 w-full min-w-0 rounded-control border border-line bg-paper px-2 text-small text-ink outline-none focus:border-blue";

type TableSpecEditorProps = {
  hiveId: string;
  spec: TableSpec;
  notes: readonly string[];
  caseDate: string;
  onCaseDate: (value: string) => void;
  onSpec: (spec: TableSpec, hand: boolean) => void;
  onNotes: (notes: string[]) => void;
  onStartOver: () => void;
  onBuilt: (tableRunId: string) => void;
  fromTableRunId?: string | null;
};

export function TableSpecEditor({
  hiveId,
  spec,
  notes,
  caseDate,
  onCaseDate,
  onSpec,
  onNotes,
  onStartOver,
  onBuilt,
  fromTableRunId = null,
}: TableSpecEditorProps) {
  const [errors, setErrors] = useState<string[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [change, setChange] = useState("");
  const [changing, setChanging] = useState(false);
  const [changeError, setChangeError] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  const [buildError, setBuildError] = useState<string | null>(null);
  const described = useMemo(() => describeTableSpec(spec), [spec]);
  const caseError = spec.caseDate?.required && caseDate.trim() === "" ? `This table needs the ${spec.caseDate.label}.` : null;

  useEffect(() => {
    const id = window.setTimeout(() => {
      const result = validateTableSpec(spec);
      setErrors(result.ok ? [] : mapSpecErrors(result.errors, spec));
    }, 200);
    return () => window.clearTimeout(id);
  }, [spec]);

  const blocked = errors.length > 0 || caseError !== null || building || changing;

  async function askChange() {
    const request = change.trim();
    if (!request || changing) return;
    setChanging(true);
    setChangeError(null);
    try {
      const response = await fetch(`/api/v1/hives/${hiveId}/tables/drafts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request, currentSpec: spec, requestId: crypto.randomUUID() }),
      });
      const body = (await response.json()) as { spec?: unknown; notes?: unknown; error?: string; errors?: string[] };
      if (!response.ok || !body.spec) {
        setChangeError(messageOf(body) ?? "We could not change the table. Please try again.");
        return;
      }
      const validated = validateTableSpec(body.spec);
      if (!validated.ok) {
        setChangeError("We could not change the table. Please try again.");
        return;
      }
      onSpec(validated.value, false);
      onNotes(Array.isArray(body.notes) ? body.notes.filter((note): note is string => typeof note === "string") : []);
      setChange("");
    } catch {
      setChangeError("We could not change the table. Please try again.");
    } finally {
      setChanging(false);
    }
  }

  async function build() {
    if (blocked) return;
    setBuilding(true);
    setBuildError(null);
    try {
      const response = await fetch(`/api/v1/hives/${hiveId}/tables/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          spec,
          caseDate: caseDate.trim() === "" ? null : caseDate,
          requestId: crypto.randomUUID(),
          ...(fromTableRunId ? { fromTableRunId } : {}),
        }),
      });
      const body = (await response.json()) as { tableRun?: { id?: string }; error?: string; errors?: string[] };
      if (response.status === 202 && body.tableRun?.id) {
        onBuilt(body.tableRun.id);
        return;
      }
      if (response.status === 400 && Array.isArray(body.errors)) {
        setErrors(mapSpecErrors(body.errors, spec));
        return;
      }
      setBuildError(typeof body.error === "string" ? body.error : "Could not start the table. Please try again.");
    } catch {
      setBuildError("Could not start the table. Please try again.");
    } finally {
      setBuilding(false);
    }
  }

  function removeColumn(key: string, header: string) {
    const removed = dropColumn(spec, key);
    if ("error" in removed) {
      setToast(removed.error);
      return;
    }
    onSpec(removed.spec, true);
    if (removed.removedRules > 0) setToast(`Also removed ${plural(removed.removedRules, "rule", "rules")} that used ${header}.`);
  }

  return (
    <div className="flex flex-col gap-4" data-testid="table-spec-editor">
      {notes.length > 0 ? (
        <div className="rounded-input border border-line bg-paper px-4 py-3 text-small text-ink-2">
          <p className="m-0 font-semibold text-ink">What Hive assumed:</p>
          <ul className="m-0 mt-1 list-disc ps-5">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <label className="flex flex-col gap-1 text-small font-semibold text-ink">
        Title
        <input className={FIELD} value={spec.title} onChange={(event) => onSpec({ ...spec, title: event.target.value }, true)} />
      </label>
      <label className="flex flex-col gap-1 text-small font-semibold text-ink">
        Each row is
        <input className={FIELD} value={spec.rowIs} onChange={(event) => onSpec({ ...spec, rowIs: event.target.value }, true)} />
      </label>

      <Disclosure title="Reading instructions">
        <textarea
          className={`${FIELD} min-h-24 py-2`}
          value={spec.instructions}
          onChange={(event) => onSpec({ ...spec, instructions: event.target.value }, true)}
        />
      </Disclosure>

      {spec.caseDate ? (
        <label className="flex flex-col gap-1 text-small font-semibold text-ink">
          {spec.caseDate.label}
          <input
            type="date"
            required={spec.caseDate.required}
            className={FIELD}
            value={caseDate}
            onChange={(event) => onCaseDate(event.target.value)}
          />
          <span className="font-normal text-ink-3">Rules that count back from this date use it.</span>
        </label>
      ) : null}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-small">
          <thead>
            <tr className="text-left text-meta text-ink-3">
              <th scope="col" className="py-2 pe-2 font-medium">Header</th>
              <th scope="col" className="py-2 pe-2 font-medium">What it holds</th>
              <th scope="col" className="py-2 pe-2 font-medium">Kind</th>
              <th scope="col" className="py-2 pe-2 font-medium">Type</th>
              <th scope="col" className="py-2 pe-2 font-medium">Required</th>
              <th scope="col" className="py-2 font-medium"><span className="sr-only">Order and remove</span></th>
            </tr>
          </thead>
          <tbody>
            {spec.columns.map((column, index) => {
              const locked = column.source === "computed" || column.source === "document";
              const rule = columnRule(spec, column.key);
              return (
                <tr key={column.key} className="border-t border-line align-top">
                  <td className="py-2 pe-2">
                    <input
                      aria-label={`Header for ${column.header}`}
                      className={FIELD}
                      value={column.header}
                      onChange={(event) => onSpec(patchColumn(spec, column.key, { header: event.target.value }), true)}
                    />
                  </td>
                  <td className="py-2 pe-2">
                    <input
                      aria-label={`What ${column.header} holds`}
                      className={FIELD}
                      value={column.description}
                      onChange={(event) => onSpec(patchColumn(spec, column.key, { description: event.target.value }), true)}
                    />
                    {column.type === "option" ? (
                      <label className="mt-1 flex flex-col gap-1 text-meta text-ink-3">
                        Options
                        <input
                          className={FIELD}
                          value={(column.options ?? []).join(", ")}
                          onChange={(event) => onSpec(patchColumn(spec, column.key, { options: parseOptions(event.target.value) }), true)}
                        />
                      </label>
                    ) : null}
                    {rule ? <p className="m-0 mt-1 text-meta text-ink-3">{rule}</p> : null}
                  </td>
                  <td className="py-2 pe-2">
                    {locked ? (
                      <span>{KIND_LABEL[column.source]}</span>
                    ) : (
                      <select
                        aria-label={`Kind for ${column.header}`}
                        className={FIELD}
                        value={column.source}
                        onChange={(event) => onSpec(setColumnSource(spec, column.key, event.target.value as typeof column.source), true)}
                      >
                        {EDITABLE_KINDS.map((kind) => (
                          <option key={kind} value={kind}>{KIND_LABEL[kind]}</option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td className="py-2 pe-2">
                    {locked ? (
                      <span>{TYPE_LABEL[column.type]}</span>
                    ) : (
                      <select
                        aria-label={`Type for ${column.header}`}
                        className={FIELD}
                        value={column.type}
                        onChange={(event) => onSpec(setColumnType(spec, column.key, event.target.value as ColumnType), true)}
                      >
                        {(column.source === "classify" ? (["option", "yesno"] as const) : (Object.keys(TYPE_LABEL) as ColumnType[])).map((type) => (
                          <option key={type} value={type}>{TYPE_LABEL[type]}</option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td className="py-2 pe-2">
                    {column.source === "read" || column.source === "classify" ? (
                      <input
                        type="checkbox"
                        aria-label={`Required ${column.header}`}
                        checked={column.required}
                        onChange={(event) => onSpec(patchColumn(spec, column.key, { required: event.target.checked }), true)}
                      />
                    ) : null}
                  </td>
                  <td className="py-2">
                    <div className="flex items-center gap-1">
                      <Button variant="quiet" size="small" aria-label={`Move ${column.header} up`} disabled={index === 0} onClick={() => onSpec(moveColumn(spec, index, -1), true)}>↑</Button>
                      <Button variant="quiet" size="small" aria-label={`Move ${column.header} down`} disabled={index === spec.columns.length - 1} onClick={() => onSpec(moveColumn(spec, index, 1), true)}>↓</Button>
                      <Button variant="quiet" size="small" aria-label={`Remove ${column.header}`} onClick={() => removeColumn(column.key, column.header)}>×</Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Button variant="secondary" onClick={() => onSpec(addColumn(spec), true)}>Add a column</Button>

      <ul className="m-0 flex list-none flex-col gap-1 p-0 text-small text-ink-2">
        {described.rules.map((rule, index) => {
          const action = described.actions[index] ?? null;
          return (
            <li key={`${rule}-${index}`} className="flex items-start gap-2">
              <span className="min-w-0 flex-1">{rule}</span>
              {action ? (
                <Button
                  variant="quiet"
                  size="small"
                  aria-label={`Remove rule ${rule}`}
                  onClick={() => {
                    const dropped = dropRule(spec, action);
                    if (dropped.error) setToast(dropped.error);
                    else onSpec(dropped.spec, true);
                  }}
                >
                  ×
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-1 text-small font-semibold text-ink">
          Ask for a change
          <textarea
            className={`${FIELD} min-h-9 py-2`}
            rows={1}
            maxLength={600}
            value={change}
            onChange={(event) => setChange(event.target.value)}
            onInput={(event) => {
              const element = event.currentTarget;
              element.style.height = "auto";
              element.style.height = `${element.scrollHeight}px`;
            }}
          />
        </label>
        {changeError ? <p className="m-0 text-small text-coral">{changeError}</p> : null}
        <Button variant="secondary" disabled={changing || change.trim() === ""} onClick={() => void askChange()}>
          Change it
        </Button>
      </div>

      <JsonBox spec={spec} onApply={(next) => onSpec(next, true)} />

      {caseError || errors.length > 0 ? (
        <div className="text-small text-coral" data-testid="spec-errors">
          <p className="m-0 font-semibold">Fix these before building:</p>
          <ul className="m-0 mt-1 list-disc ps-5">
            {caseError ? <li>{caseError}</li> : null}
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {buildError ? <p className="m-0 text-small text-coral">{buildError}</p> : null}

      <div className="flex items-center gap-2">
        <Button disabled={blocked} onClick={() => void build()}>Build table</Button>
        <Button variant="quiet" onClick={onStartOver}>Start over</Button>
      </div>
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

function JsonBox({ spec, onApply }: { spec: TableSpec; onApply: (spec: TableSpec) => void }) {
  const [text, setText] = useState(() => JSON.stringify(spec, null, 2));
  const [errors, setErrors] = useState<string[]>([]);
  useEffect(() => {
    setText(JSON.stringify(spec, null, 2));
    setErrors([]);
  }, [spec]);
  return (
    <Disclosure title="Edit as JSON">
      <textarea className={`${FIELD} min-h-40 py-2 font-mono text-meta`} value={text} onChange={(event) => setText(event.target.value)} />
      {errors.length > 0 ? (
        <ul className="m-0 mt-2 list-disc ps-5 text-small text-coral">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      ) : null}
      <div className="mt-2">
        <Button
          variant="secondary"
          onClick={() => {
            try {
              const parsed = JSON.parse(text) as unknown;
              const validated = validateTableSpec(parsed);
              if (!validated.ok) {
                setErrors(validated.errors);
                return;
              }
              setErrors([]);
              onApply(validated.value);
            } catch {
              setErrors(["That is not valid JSON."]);
            }
          }}
        >
          Apply
        </Button>
      </div>
    </Disclosure>
  );
}

function messageOf(body: { error?: string; errors?: string[] }): string | null {
  if (typeof body.error === "string" && body.error) return body.error;
  if (Array.isArray(body.errors) && body.errors.length > 0) return body.errors.join(" ");
  return null;
}
