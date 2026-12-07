export type ParentOverviewSummary = {
  /** Papers are still being read. */
  reading: boolean;
  documentsDone: number;
  documentsTotal: number;
  /** Papers already in the hive. Zero and not reading is the empty state. */
  paperCount: number;
  missing: number;
  toReview: number;
  stillToCome: number;
};

export type ParentOverviewPrimary = "missing" | "review" | "report";

export const PARENT_OVERVIEW_ACTIONS = {
  missing: "See what's missing",
  review: "See what needs your eye",
  report: "Read the report",
} as const;

function countClause(count: number, one: string, many: (n: number) => string): string | null {
  if (count === 1) return ` ${one}`;
  if (count > 1) return ` ${many(count)}`;
  return null;
}

/**
 * One sentence for the parent Overview. Null when there are no papers and nothing is being read
 * (that screen uses the empty state).
 */
export function parentOverviewSentence(summary: ParentOverviewSummary): string | null {
  if (summary.reading) {
    return `We're reading your papers. ${summary.documentsDone} of ${summary.documentsTotal} are done.`;
  }
  if (summary.paperCount <= 0) return null;
  const missing = countClause(
    summary.missing,
    "One thing is missing.",
    (n) => `${n} things are missing.`,
  );
  const review = countClause(
    summary.toReview,
    "One thing needs your eye.",
    (n) => `${n} things need your eye.`,
  );
  const later = countClause(
    summary.stillToCome,
    "One paper is still to come.",
    (n) => `${n} papers are still to come.`,
  );
  const quiet = !missing && !review && !later ? " Nothing is missing." : "";
  return `Your papers are read.${missing ?? ""}${review ?? ""}${later ?? ""}${quiet}`;
}

export function parentOverviewPrimary(summary: ParentOverviewSummary): ParentOverviewPrimary {
  if (summary.missing > 0) return "missing";
  if (summary.toReview > 0) return "review";
  return "report";
}
