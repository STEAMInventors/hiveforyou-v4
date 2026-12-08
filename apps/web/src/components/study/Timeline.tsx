"use client";

import type { StudyViewRow } from "@hiveforyou/contracts";

import { SourceChips } from "./SourceChip";
import { rowChips, timelineDateText } from "./timeline-rows";

export { formatDocumentDate, rowChips, selectUpcoming, timelineDateText } from "./timeline-rows";

export function Timeline({ rows, upcomingId }: { rows: readonly StudyViewRow[]; upcomingId: string | null }) {
  return (
    <ol className="relative m-0 flex list-none flex-col gap-5 p-0" data-testid="timeline">
      <span aria-hidden className="absolute bottom-2 left-[5px] top-2 w-[2px] bg-line" />
      {rows.map((row) => {
        const upcoming = row.id === upcomingId;
        return (
          <li key={row.id} className="relative flex gap-4 pl-0" data-row-id={row.id} data-upcoming={upcoming || undefined}>
            <span
              aria-hidden
              className={`relative mt-[5px] h-3 w-3 shrink-0 rounded-pill border-2 ${
                upcoming ? "border-blue bg-blue" : "border-ink-3 bg-paper"
              }`}
            />
            <div className="flex min-w-0 flex-col gap-1">
              <p className="m-0 font-brand text-[15px] font-semibold text-ink">
                {timelineDateText(row)}
                {upcoming ? <span className="sr-only"> (upcoming)</span> : null}
              </p>
              <p className="m-0 max-w-prose text-body text-ink">
                {row.statement} <SourceChips refs={rowChips(row)} />
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
