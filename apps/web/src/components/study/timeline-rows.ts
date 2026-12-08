import type { StudyViewRow } from "@hiveforyou/contracts";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const longDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** "May 14, 2026" for an ISO date; null for anything else. */
export function formatDocumentDate(date: string | null | undefined): string | null {
  if (!date || !ISO_DATE.test(date)) return null;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? null : longDate.format(parsed);
}

/**
 * The earliest dated event after the newest document's own date: something the documents say is
 * still ahead. Null when no document is dated or nothing comes after it, so urgency is never invented.
 */
export function selectUpcoming(
  timelineRows: readonly StudyViewRow[],
  documentDates: readonly (string | null | undefined)[],
): StudyViewRow | null {
  const newest = documentDates.filter((date): date is string => !!date && ISO_DATE.test(date)).sort().at(-1);
  if (!newest) return null;
  let upcoming: StudyViewRow | null = null;
  for (const row of timelineRows) {
    if (!row.date || !ISO_DATE.test(row.date) || row.date <= newest) continue;
    if (!upcoming || row.date < upcoming.date!) upcoming = row;
  }
  return upcoming;
}

export function timelineDateText(row: StudyViewRow): string {
  return formatDocumentDate(row.date) ?? (row.asWritten?.trim() || "Undated");
}

export function rowChips(row: StudyViewRow) {
  return row.values.map((value) => ({
    sourceDocumentId: value.sourceRef.sourceDocumentId,
    pageNumber: value.sourceRef.pageNumber,
    quote: value.sourceRef.quote,
    factIds: [value.factId],
  }));
}
