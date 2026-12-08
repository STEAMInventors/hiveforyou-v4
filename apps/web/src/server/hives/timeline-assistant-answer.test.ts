import type { StudyViewRow, StudyViewValue } from "@hiveforyou/contracts";
import { describe, expect, it } from "vitest";

import { formatDocumentDate, rowChips, timelineDateText } from "@/components/study/timeline-rows";

import {
  buildTimelineAssistantAnswer,
  TIMELINE_NO_DATED_EVENTS,
  TIMELINE_STILL_READING,
} from "./timeline-assistant-answer";

const DOC = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const DOC_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const REVISION = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function value(factId: string, sourceDocumentId: string, pageNumber: number): StudyViewValue {
  return {
    factId,
    valueAsWritten: "Paper",
    sourceRef: { sourceDocumentId, pageNumber, quote: "" },
  };
}

function eventRow(month: number, extraChip = false): StudyViewRow {
  const date = `2026-${String(month).padStart(2, "0")}-15`;
  return {
    id: `event-${month}`,
    date,
    statement: `Event ${month}`,
    values: [value(`fact-${month}`, DOC, month), ...(extraChip ? [value(`fact-${month}-b`, DOC_B, month + 20)] : [])],
  };
}

describe("buildTimelineAssistantAnswer", () => {
  const rows = Array.from({ length: 12 }, (_, index) => eventRow(index + 1, index + 1 === 12));

  it("lists the newest 8 dated events and their chips", () => {
    const answer = buildTimelineAssistantAnswer({
      rows,
      audience: "parent",
      hasStudy: true,
      studyRevisionId: REVISION,
    });
    const shown = [...rows].reverse().slice(0, 8);
    const lines = answer.body.split("\n");
    expect(lines[0]).toBe("Here are the 8 most recent dated events in your papers.");
    expect(lines.at(-1)).toBe("And 4 more on the Timeline.");
    expect(lines.slice(1, -1)).toEqual(shown.map((row) => `${formatDocumentDate(row.date)} — ${row.statement}`));
    expect(answer.sourceRefs).toEqual(
      shown.flatMap((row) =>
        rowChips(row).map((chip) => ({
          sourceDocumentId: chip.sourceDocumentId,
          pageNumber: chip.pageNumber,
          factId: chip.factIds?.[0],
          studyRevisionId: REVISION,
        })),
      ),
    );
    expect(answer.sourceRefs.some((ref) => ref.factId === "fact-4")).toBe(false);
    expect(answer.sourceRefs.filter((ref) => ref.factId.startsWith("fact-12"))).toHaveLength(2);
  });

  it("uses the parent date format and leaves the timeline date format for a professional", () => {
    const row = eventRow(5);
    const parent = buildTimelineAssistantAnswer({
      rows: [row],
      audience: "parent",
      hasStudy: true,
      studyRevisionId: null,
    });
    const pro = buildTimelineAssistantAnswer({
      rows: [row],
      audience: "pro",
      hasStudy: true,
      studyRevisionId: null,
    });
    expect(parent.body.split("\n")[0]).toBe("Here are the 1 most recent dated events in your papers.");
    expect(parent.body.split("\n")[1]).toBe(`${formatDocumentDate(row.date)} — Event 5`);
    expect(formatDocumentDate(row.date)).toBe("May 15, 2026");
    expect(pro.body.split("\n")[0]).toBe("The 1 most recent dated events.");
    expect(pro.body.split("\n")[1]).toBe(`${timelineDateText(row)} — Event 5`);
  });

  it("uses the fixed sentences when there is no study or no dated event", () => {
    expect(
      buildTimelineAssistantAnswer({ rows: [], audience: "parent", hasStudy: false, studyRevisionId: null }),
    ).toEqual({ body: TIMELINE_STILL_READING, sourceRefs: [] });
    expect(
      buildTimelineAssistantAnswer({
        rows: [{ id: "undated", date: null, statement: "No day", values: [value("fact-x", DOC, 1)] }],
        audience: "pro",
        hasStudy: true,
        studyRevisionId: REVISION,
      }),
    ).toEqual({ body: TIMELINE_NO_DATED_EVENTS, sourceRefs: [] });
    expect(
      buildTimelineAssistantAnswer({ rows, audience: "pro", hasStudy: false, studyRevisionId: null }).body,
    ).toBe(TIMELINE_STILL_READING);
  });
});
