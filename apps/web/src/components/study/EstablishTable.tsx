"use client";

import type { DocumentRequestObservation, StudyViewRow } from "@hiveforyou/contracts";

import { AsWrittenValue, ChangedValue, distinctValues } from "./ChangedValue";
import { checklistVerdictLabel } from "@hiveforyou/contracts";

import { spineRowState } from "./StateBar";
import { StatusBadge } from "./StatusBadge";

function AsWritten({ row }: { row: StudyViewRow }) {
  const before = row.values.filter((value) => value.relation === "supporting");
  const after = row.values.filter((value) => value.relation === "updating");
  if (row.status === "SUPERSEDED" && before.length > 0 && after.length > 0) {
    return <ChangedValue before={before} after={after} />;
  }
  const values = distinctValues(row.values);
  if (values.length === 0) return <span className="text-small text-ink-3">No value in the documents</span>;
  return (
    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
      {values.map((value) => (
        <li key={value.text}>
          <AsWrittenValue value={value} />
        </li>
      ))}
    </ul>
  );
}

export function EstablishTable({
  rows,
  compact,
  observations = [],
  statusMode = "spine",
}: {
  rows: readonly StudyViewRow[];
  compact: boolean;
  observations?: readonly DocumentRequestObservation[];
  statusMode?: "spine" | "checklist";
}) {
  const observationFor = (spineId: string) =>
    observations.filter((observation) => observation.relatedSpineIds.includes(spineId)).map((observation) => observation.text);
  const cell = `border-b border-line px-3 align-top first:pl-0 last:pr-0 ${compact ? "py-2.5" : "py-4"}`;
  const head = "border-b border-line px-3 pb-2 text-left text-caption font-semibold text-ink-3 first:pl-0 last:pr-0";
  const showStateColumn = statusMode === "spine" || statusMode === "checklist";
  const stateColumnLabel = statusMode === "checklist" ? "Status" : "State";
  return (
    <div className="max-w-full min-w-0 overflow-x-visible min-[760px]:overflow-x-auto" role="region" aria-label="What the documents show" tabIndex={0}>
      <table className="establish-table w-full border-collapse text-[15px] leading-[1.45]" data-testid="establish-table">
        <thead>
          <tr>
            {showStateColumn ? (
              <th scope="col" className={`${head} w-[120px]`}>
                {stateColumnLabel}
              </th>
            ) : null}
            <th scope="col" className={head}>
              What the documents say
            </th>
            <th scope="col" className={head}>
              As written
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const verdict = checklistVerdictLabel(row.status);
            const spineState = verdict ? null : spineRowState(row);
            const notes = observationFor(row.id);
            const issueLines = row.issues ?? [];
            return (
              <tr key={row.id} data-row-id={row.id}>
                {showStateColumn ? (
                  <td className={cell}>
                    {verdict ? (
                      <StatusBadge state="neutral" label={verdict} />
                    ) : spineState ? (
                      <StatusBadge state={spineState} />
                    ) : null}
                  </td>
                ) : null}
                <th scope="row" className={`${cell} text-left font-normal text-ink`}>
                  {row.label}
                  {row.missing && row.missing.length > 0 ? (
                    <span className="mt-1 flex items-start gap-2 text-small text-todo-fg">
                      <span aria-hidden className="mt-1 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-todo-bg">
                        <span className="h-1.5 w-1.5 rounded-full bg-todo-fg" />
                      </span>
                      <span>Missing: {row.missing.join("; ")}</span>
                    </span>
                  ) : null}
                  {issueLines.map((text) => (
                    <span key={text} className="mt-1 block text-small text-ink-2" data-spine-issue="true">
                      {text}
                    </span>
                  ))}
                  {notes.map((text) => (
                    <span key={text} className="mt-1 block text-small text-ink-2" data-observation="true">
                      {text}
                    </span>
                  ))}
                </th>
                <td className={cell}>
                  <AsWritten row={row} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
