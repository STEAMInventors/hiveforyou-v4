import { compareEditionVersions } from "../pipeline/published-domain-pack";

/**
 * Why an accepted study can be rebuilt. Only reasons the caller can fill from
 * data already stored. A missing field is left out — it is not treated as a change.
 */
export const STUDY_REBUILD_REASONS = [
  "DOCUMENTS_CHANGED",
  "REQUEST_CHANGED",
  "PACK_UPDATED",
  "ENGINE_UPDATED",
  "NO_STUDY",
  "LAST_FAILED",
] as const;

export type StudyRebuildReason = (typeof STUDY_REBUILD_REASONS)[number];

export type StudyRebuildDocument = {
  readonly id: string;
  readonly sha256: string;
};

export type StudyRebuildReasonsInput = {
  readonly hasAcceptedStudy: boolean;
  /** Latest attempt failed and nothing newer was accepted. */
  readonly latestAttemptFailed?: boolean;
  readonly revision?: {
    readonly promptDigest?: string | null;
    readonly intentSnapshotDigest?: string | null;
    readonly packVersion?: string | null;
    readonly documents?: readonly StudyRebuildDocument[] | null;
  } | null;
  readonly current?: {
    readonly promptDigest?: string | null;
    readonly intentSnapshotDigest?: string | null;
    readonly newestPackVersion?: string | null;
    readonly documents?: readonly StudyRebuildDocument[] | null;
  } | null;
};

function digest(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

/** Added, removed, or replaced documents. A blank digest on either side is not a comparison. */
export function studyDocumentChangeCount(
  before: readonly StudyRebuildDocument[],
  after: readonly StudyRebuildDocument[],
): number {
  const previous = new Map(before.map((document) => [document.id.toLowerCase(), digest(document.sha256)]));
  const live = new Map(after.map((document) => [document.id.toLowerCase(), digest(document.sha256)]));
  let count = 0;
  for (const [id, sha] of previous) {
    if (!live.has(id) || (sha !== "" && live.get(id) !== "" && live.get(id) !== sha)) count += 1;
    else if (sha !== "" && (live.get(id) ?? "") === "") count += 0;
  }
  for (const id of live.keys()) {
    if (!previous.has(id)) count += 1;
  }
  return count;
}

export function studyRebuildReasons(input: StudyRebuildReasonsInput): StudyRebuildReason[] {
  if (!input.hasAcceptedStudy) return ["NO_STUDY"];
  const reasons: StudyRebuildReason[] = [];
  const revision = input.revision;
  const current = input.current;
  if (revision?.documents && current?.documents) {
    if (studyDocumentChangeCount(revision.documents, current.documents) > 0) reasons.push("DOCUMENTS_CHANGED");
  }
  const frozenIntent = digest(revision?.intentSnapshotDigest);
  const liveIntent = digest(current?.intentSnapshotDigest);
  if (frozenIntent !== "" && liveIntent !== "" && frozenIntent !== liveIntent) reasons.push("REQUEST_CHANGED");
  const frozenPack = (revision?.packVersion ?? "").trim();
  const newestPack = (current?.newestPackVersion ?? "").trim();
  if (frozenPack !== "" && newestPack !== "" && compareEditionVersions(newestPack, frozenPack) > 0) {
    reasons.push("PACK_UPDATED");
  }
  const frozenPrompt = digest(revision?.promptDigest);
  const livePrompt = digest(current?.promptDigest);
  if (frozenPrompt !== "" && livePrompt !== "" && frozenPrompt !== livePrompt) reasons.push("ENGINE_UPDATED");
  if (input.latestAttemptFailed) reasons.push("LAST_FAILED");
  return reasons;
}

/** One plain line for the Study header. Empty reasons say the study is current. */
export function studyRebuildReasonLine(
  reasons: readonly StudyRebuildReason[],
  documentChangeCount = 0,
): string {
  if (reasons.includes("NO_STUDY")) return "";
  if (reasons.includes("DOCUMENTS_CHANGED")) {
    const count = documentChangeCount > 0 ? documentChangeCount : 1;
    return `${count} document${count === 1 ? "" : "s"} changed since this study`;
  }
  if (reasons.includes("PACK_UPDATED")) return "A newer version of the review guide is available";
  if (reasons.includes("ENGINE_UPDATED")) return "HiveForYou's reading has improved since this study";
  if (reasons.includes("REQUEST_CHANGED")) return "The request changed since this study";
  if (reasons.includes("LAST_FAILED")) return "The last reading did not finish";
  return "This study is up to date with your documents.";
}
