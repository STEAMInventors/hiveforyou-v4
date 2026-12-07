import type { StudyPreparationEligibility } from "@hiveforyou/contracts";

export type ReadingDocument = {
  fileName: string;
  state: "read" | "reading";
};

export type ReadingProgressModel = {
  done: number;
  total: number;
  documents: ReadingDocument[];
};

/** Papers still being read, from the preparation payload the page already loaded. */
export function readingProgressFromEligibility(
  eligibility: StudyPreparationEligibility | null | undefined,
): ReadingProgressModel | null {
  if (!eligibility) return null;
  const unread = eligibility.excluded.filter(
    (item) => item.reason === "NOT_READ" || item.reason === "READ_FAILED" || item.reason === "READ_ACTIVE",
  );
  if (eligibility.activeReadCount <= 0 && unread.length === 0) return null;
  const done = eligibility.documents.length;
  const total = done + eligibility.excluded.length;
  if (total <= 0) return null;
  return {
    done,
    total,
    documents: [
      ...eligibility.documents.map((document) => ({ fileName: document.fileName, state: "read" as const })),
      ...unread.map((document) => ({ fileName: document.fileName, state: "reading" as const })),
    ],
  };
}
