import type { ExcludedDocument, StudyPreparationEligibility } from "@hiveforyou/contracts";
import { describe, expect, it } from "vitest";

import { readingProgressFromEligibility } from "./reading-progress-model";

function eligibility(input: {
  documents?: { fileName: string }[];
  excluded?: ExcludedDocument[];
  activeReadCount?: number;
}): StudyPreparationEligibility {
  return {
    documents: (input.documents ?? []).map((document, index) => ({
      sourceDocumentId: `doc-${index}`,
      fileName: document.fileName,
      mimeType: "application/pdf",
      sha256: "abc",
      readId: `read-${index}`,
      readStatus: "SUCCEEDED",
      readFingerprint: "fp",
      pageSetDigest: "ps",
      totalPhysicalPages: 1,
      verifiedPageCount: 1,
      missingPageNumbers: [],
      emptyPageNumbers: [],
      createdAt: "2026-01-01T00:00:00.000Z",
    })),
    excluded: input.excluded ?? [],
    coverageComplete: false,
    activeReadCount: input.activeReadCount ?? 0,
    coverageDigest: "digest",
    gaps: [],
  };
}

describe("readingProgressFromEligibility", () => {
  it("returns null and does not poll when the only read failed", () => {
    const progress = readingProgressFromEligibility(
      eligibility({
        activeReadCount: 0,
        excluded: [{ sourceDocumentId: "a", fileName: "bill.pdf", reason: "READ_FAILED" }],
      }),
    );
    expect(progress).toBeNull();
  });

  it("shows progress and marks polling on when one read is active and another failed", () => {
    const progress = readingProgressFromEligibility(
      eligibility({
        activeReadCount: 1,
        excluded: [
          { sourceDocumentId: "a", fileName: "live.pdf", reason: "READ_ACTIVE" },
          { sourceDocumentId: "b", fileName: "bill.pdf", reason: "READ_FAILED" },
        ],
      }),
    );
    expect(progress).not.toBeNull();
    expect(progress?.active).toBe(true);
    expect(progress?.documents.find((row) => row.fileName === "bill.pdf")).toMatchObject({
      state: "failed",
      status: "Could not read",
    });
    expect(progress?.documents.find((row) => row.fileName === "live.pdf")?.status).toBe("Reading…");
  });

  it("lists every counted document, including unreadable ones, so rows equal total", () => {
    const progress = readingProgressFromEligibility(
      eligibility({
        activeReadCount: 1,
        documents: [{ fileName: "done.pdf" }, { fileName: "also.pdf" }],
        excluded: [
          { sourceDocumentId: "a", fileName: "live.pdf", reason: "READ_ACTIVE" },
          { sourceDocumentId: "b", fileName: "wait.pdf", reason: "NOT_READ" },
          { sourceDocumentId: "c", fileName: "blur.pdf", reason: "UNREADABLE" },
          { sourceDocumentId: "d", fileName: "bad.pdf", reason: "READ_FAILED" },
        ],
      }),
    );
    expect(progress?.total).toBe(6);
    expect(progress?.documents).toHaveLength(progress?.total ?? 0);
    expect(progress?.documents.map((row) => row.status)).toEqual([
      "Read",
      "Read",
      "Reading…",
      "Waiting",
      "Pages unreadable",
      "Could not read",
    ]);
  });
});
