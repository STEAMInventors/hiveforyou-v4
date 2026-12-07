import type { GetStudyPreparationResponse, UploadQuota } from "@hiveforyou/contracts";

export const GALLERY_UPLOAD_QUOTA: UploadQuota = {
  limit: 40,
  used: 9,
  remaining: 31,
  periodStart: "2026-12-01T00:00:00.000Z",
  periodEnd: "2027-01-01T00:00:00.000Z",
};

/** Settled preparation so a gallery page does not call the signed-in study route. */
export function galleryIdlePreparation(): GetStudyPreparationResponse {
  return {
    processingRun: null,
    preview: null,
    previewSummary: null,
    staleness: null,
    eligibility: {
      documents: [],
      excluded: [],
      coverageComplete: true,
      activeReadCount: 0,
      coverageDigest: "gallery",
      gaps: [],
    },
    studyRevision: null,
    reportRuns: [],
  };
}
