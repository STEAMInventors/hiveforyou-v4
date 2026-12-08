import type {
  LegacyHomeReportAttribution,
  StudyRevisionFormat,
  TimelineReportAttribution,
} from "@hiveforyou/contracts";

import type { StudyLoadError } from "@/server/hives/hive-summary";

export type StudyAvailability =
  | { kind: "none" }
  | { kind: "older"; revisionNumber: number }
  | { kind: "load_error"; error: StudyLoadError }
  | { kind: "canonical" };

export function studyAvailability(input: {
  revision: { revisionNumber: number; format?: StudyRevisionFormat } | null;
  hasCanonicalView: boolean;
  studyLoadError: StudyLoadError | null;
}): StudyAvailability {
  if (!input.revision) return { kind: "none" };
  if (input.studyLoadError) return { kind: "load_error", error: input.studyLoadError };
  const format = input.revision.format;
  if (format !== "canonical-study-1" || !input.hasCanonicalView) {
    return { kind: "older", revisionNumber: input.revision.revisionNumber };
  }
  return { kind: "canonical" };
}

export const OLDER_STUDY_NOTICE =
  "This hive was read with an earlier version of HiveForYou. Rebuild the study to see what the documents show and what is still missing.";

const REPORT_DATE_FORMAT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function formatReportSavedDate(createdAt: string): string | null {
  const ms = Date.parse(createdAt);
  if (!Number.isFinite(ms)) return null;
  return REPORT_DATE_FORMAT.format(new Date(ms));
}

/** Shown above timeline rows pinned to a saved report on an older check. */
export function legacySavedReportTimelineNotice(
  _revisionNumber: number,
  report?: TimelineReportAttribution | null,
): string {
  const savedDate = report ? formatReportSavedDate(report.createdAt) : "";
  const title = report?.title.trim();
  if (!savedDate && !title) return "These dates come from a saved report.";
  const checked = savedDate ? `Checked ${savedDate}` : "These dates come from a saved report";
  return title ? `${checked}. These dates come from “${title}”.` : `${checked}. These dates come from a saved report.`;
}

export function legacySavedReportTimelineEmpty(_revisionNumber: number): string {
  return "No dated events in the saved report.";
}

/** Provenance line on Home when rendering source-backed findings from a saved legacy report. */
export function legacySavedReportHomeMeta(
  _revisionNumber: number,
  report?: LegacyHomeReportAttribution | null,
): string {
  const savedDate = report ? formatReportSavedDate(report.createdAt) : "";
  if (savedDate) return `Checked ${savedDate}. Details below come from a saved report. Every citation opens its page.`;
  return "Details below come from saved reports. Every citation opens its page.";
}

/**
 * Idle copy on Timeline when an older revision has no timeline rows (rebuild UI is separate for firm staff).
 */
export function timelineOlderStudyIdleLine(input: {
  staffView: boolean;
  viewerIsClient: boolean;
  staffDisplayName: string | null;
}): string {
  if (input.viewerIsClient) {
    const staffFirst = input.staffDisplayName?.trim()
      ? input.staffDisplayName.trim().split(/\s+/)[0]
      : null;
    return staffFirst
      ? `${staffFirst}'s team is still reviewing your documents.`
      : "Your documents are still being reviewed.";
  }
  if (input.staffView) return "";
  return "This hive has an accepted study from an earlier version of HiveForYou. Open Documents to rebuild when you want the updated study view.";
}
