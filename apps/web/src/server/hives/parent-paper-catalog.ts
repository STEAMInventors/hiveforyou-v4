import type { CanonicalStudy } from "@hiveforyou/contracts";

import {
  documentsFromPackSource,
  overlayParentPapers,
  type ParentPackDocument,
} from "@/lib/parent-overview";
import { loadApprovedEdition, loadNewestApprovedEdition } from "@/server/workflow/domain-pack-selection";

function studyNote(questionOrder: readonly string[] | undefined, prefix: string): string | null {
  const note = questionOrder?.find((item) => item.startsWith(prefix));
  if (!note) return null;
  const value = note.slice(prefix.length).trim();
  return value === "" ? null : value;
}

export type ParentPaperCatalog = {
  rows: ParentPackDocument[];
  /** Edition named on the study. */
  studyEdition: string | null;
  /** Newest edition that supplied a missing mode, priority, why, or holder. Null when nothing was copied. */
  suppliedEdition: string | null;
};

/**
 * Mode, priority, why, and holder for the parent Overview.
 * When the study's edition left those out, they come from the newest published edition of the same pack.
 */
export function loadParentPaperCatalog(
  study: Pick<CanonicalStudy, "questionOrder" | "packRef"> | null,
  cwd?: string,
): ParentPaperCatalog {
  const packId = studyNote(study?.questionOrder, "pack-id:") ?? study?.packRef?.id ?? null;
  const studyEdition = studyNote(study?.questionOrder, "pack-version:");
  if (!packId) return { rows: [], studyEdition, suppliedEdition: null };
  const current = studyEdition ? loadApprovedEdition(packId, studyEdition, cwd) : null;
  const newest = loadNewestApprovedEdition(packId, cwd);
  const studyRows = documentsFromPackSource(current?.source ?? null);
  if (studyRows.length === 0) return { rows: [], studyEdition, suppliedEdition: null };
  const newestEdition = newest?.source.identity?.version ?? null;
  const overlay = overlayParentPapers(
    studyRows,
    newest && newestEdition ? { edition: newestEdition, rows: documentsFromPackSource(newest.source) } : null,
  );
  return { rows: overlay.rows, studyEdition, suppliedEdition: overlay.suppliedEdition };
}
