import type { DocumentExclusionReason, StudyPreparationEligibility } from "@hiveforyou/contracts";

export type ReadingRowState = "read" | "reading" | "failed" | "waiting";

export type ReadingStatusLabel = "Read" | "Reading…" | "Could not read" | "Pages unreadable" | "Waiting";

export type ReadingDocument = {
  fileName: string;
  state: ReadingRowState;
  status: ReadingStatusLabel;
};

export type ReadingProgressModel = {
  done: number;
  total: number;
  /** True only while a read is actually running. Callers poll on this, not on the model being present. */
  active: boolean;
  documents: ReadingDocument[];
};

const STATUS_BY_REASON: Record<DocumentExclusionReason, { state: ReadingRowState; status: ReadingStatusLabel }> = {
  READ_ACTIVE: { state: "reading", status: "Reading…" },
  READ_FAILED: { state: "failed", status: "Could not read" },
  UNREADABLE: { state: "failed", status: "Pages unreadable" },
  NOT_READ: { state: "waiting", status: "Waiting" },
};

function readIsActive(eligibility: StudyPreparationEligibility): boolean {
  return (
    eligibility.activeReadCount > 0 ||
    eligibility.excluded.some((item) => item.reason === "READ_ACTIVE")
  );
}

/**
 * Papers still being read, from the preparation payload the page already loaded.
 * Null when nothing is actively reading, including when a read has failed or not started.
 */
export function readingProgressFromEligibility(
  eligibility: StudyPreparationEligibility | null | undefined,
): ReadingProgressModel | null {
  if (!eligibility || !readIsActive(eligibility)) return null;
  const documents: ReadingDocument[] = [
    ...eligibility.documents.map((document) => ({
      fileName: document.fileName,
      state: "read" as const,
      status: "Read" as const,
    })),
    ...eligibility.excluded.map((document) => {
      const mapped = STATUS_BY_REASON[document.reason] ?? { state: "waiting" as const, status: "Waiting" as const };
      return { fileName: document.fileName, state: mapped.state, status: mapped.status };
    }),
  ];
  if (documents.length === 0) return null;
  const done = documents.filter((document) => document.state === "read").length;
  return {
    done,
    total: documents.length,
    active: true,
    documents,
  };
}
