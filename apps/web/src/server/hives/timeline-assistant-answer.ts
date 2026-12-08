import type { StudyViewRow } from "@hiveforyou/contracts";

import { formatDocumentDate, rowChips, timelineDateText } from "@/components/study/timeline-rows";

export const TIMELINE_REPLY_LIMIT = 8;

export const TIMELINE_STILL_READING =
  "The documents are still being read. The timeline will be ready when they are.";

export const TIMELINE_NO_DATED_EVENTS = "There are no dated events in the documents yet.";

export type TimelineAnswerAudience = "parent" | "pro";

export type TimelineAnswerSourceRef = {
  sourceDocumentId: string;
  pageNumber: number;
  factId: string;
  studyRevisionId?: string;
};

export function timelineAnswerAudience(input: {
  authorRole: string;
  firmId: string | null;
}): TimelineAnswerAudience {
  if (input.authorRole === "client" || input.firmId == null) return "parent";
  return "pro";
}

function eventText(row: StudyViewRow): string {
  return (row.statement ?? "").trim().replace(/\s+/g, " ");
}

/** Dated rows in the Timeline page's order, newest first. */
export function datedEventsNewestFirst(rows: readonly StudyViewRow[]): StudyViewRow[] {
  return rows
    .filter((row) => formatDocumentDate(row.date) != null && eventText(row) !== "")
    .sort((left, right) => (left.date ?? "").localeCompare(right.date ?? ""))
    .reverse();
}

function chipsFor(row: StudyViewRow, studyRevisionId: string | null): TimelineAnswerSourceRef[] {
  const refs: TimelineAnswerSourceRef[] = [];
  for (const chip of rowChips(row)) {
    if (!chip.sourceDocumentId || chip.pageNumber < 1) continue;
    const factId = chip.factIds?.find((id) => id.trim() !== "") ?? "";
    refs.push({
      sourceDocumentId: chip.sourceDocumentId,
      pageNumber: chip.pageNumber,
      factId,
      ...(studyRevisionId ? { studyRevisionId } : {}),
    });
  }
  return refs;
}

function lead(count: number, audience: TimelineAnswerAudience): string {
  if (audience === "parent") {
    return `Here are the ${count} most recent dated events in your papers.`;
  }
  return `The ${count} most recent dated events.`;
}

function dateLabel(row: StudyViewRow, audience: TimelineAnswerAudience): string {
  if (audience === "parent") return formatDocumentDate(row.date) ?? timelineDateText(row);
  return timelineDateText(row);
}

/**
 * Reply text and chips from the same rows and chip mapping the Timeline page shows.
 * No study matches the page's empty timeline before a revision exists.
 */
export function buildTimelineAssistantAnswer(input: {
  rows: readonly StudyViewRow[];
  audience: TimelineAnswerAudience;
  hasStudy: boolean;
  studyRevisionId: string | null;
}): { body: string; sourceRefs: TimelineAnswerSourceRef[] } {
  if (!input.hasStudy) {
    return { body: TIMELINE_STILL_READING, sourceRefs: [] };
  }
  const dated = datedEventsNewestFirst(input.rows);
  if (dated.length === 0) {
    return { body: TIMELINE_NO_DATED_EVENTS, sourceRefs: [] };
  }
  const shown = dated.slice(0, TIMELINE_REPLY_LIMIT);
  const lines = [lead(shown.length, input.audience)];
  const sourceRefs: TimelineAnswerSourceRef[] = [];
  for (const row of shown) {
    lines.push(`${dateLabel(row, input.audience)} — ${eventText(row)}`);
    sourceRefs.push(...chipsFor(row, input.studyRevisionId));
  }
  const remaining = dated.length - shown.length;
  if (remaining > 0) lines.push(`And ${remaining} more on the Timeline.`);
  return { body: lines.join("\n"), sourceRefs };
}
