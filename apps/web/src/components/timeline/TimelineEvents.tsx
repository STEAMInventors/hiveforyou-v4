"use client";

import type { StudyViewRow } from "@hiveforyou/contracts";

import { formatDocumentDate, rowChips } from "@/components/study/Timeline";
import { SourceRefs } from "@/components/ui/SourceRefs";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isoDay(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function TimelineEvents({ rows, now = new Date() }: { rows: readonly StudyViewRow[]; now?: Date }) {
  const today = isoDay(now);
  const sorted = [...rows].sort((left, right) => (left.date ?? "9999").localeCompare(right.date ?? "9999"));
  let seenFuture = false;
  let lastYear = "";

  return (
    <div className="relative" data-testid="timeline-events-list">
      <div aria-hidden className="absolute bottom-2 left-[5px] top-2 w-[2px] bg-line" />
      <ol className="m-0 list-none p-0">
        {sorted.map((row) => {
          const dated = Boolean(row.date && ISO_DATE.test(row.date));
          const future = dated && (row.date as string) > today;
          const year = dated ? (row.date as string).slice(0, 4) : "";
          const yearBreak = year !== "" && year !== lastYear;
          if (year) lastYear = year;
          const showToday = !seenFuture && future;
          if (future) seenFuture = true;
          return (
            <li key={row.id}>
              {yearBreak ? (
                <p className="m-0 py-2 pl-6 text-[13px] font-semibold text-ink-3" data-testid="timeline-year">
                  {year}
                </p>
              ) : null}
              {showToday ? (
                <p id="today" className="m-0 py-2 pl-6 text-[13px] font-semibold text-ink" data-testid="timeline-today">
                  Today
                </p>
              ) : null}
              <div className="relative grid grid-cols-[120px_minmax(0,1fr)] gap-3 py-3 pl-6" data-testid="timeline-event">
                <span aria-hidden className="absolute left-[1px] top-4 h-2.5 w-2.5 rounded-full border-2 border-paper bg-ink" />
                <span className="text-[13px] tabular-nums text-ink-2">
                  {formatDocumentDate(row.date) ?? row.asWritten?.trim() ?? "Undated"}
                </span>
                <div className="min-w-0">
                  <p className="m-0 text-[15px] text-ink">
                    {row.statement}
                    {future ? (
                      <span className="ml-2 inline-flex items-center rounded-full bg-honey-wash px-2 py-0.5 text-[12px] font-semibold text-honey-deep">
                        Ahead
                      </span>
                    ) : null}
                  </p>
                  <SourceRefs refs={rowChips(row)} />
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
