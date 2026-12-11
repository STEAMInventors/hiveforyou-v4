import { selectPublishedDomainPack, type PublishedEditionCandidate } from "@hiveforyou/contracts";

import { homeDomainTitleForPack } from "@/content/front-page";
import type { ParentPackDocument } from "@/lib/parent-overview";

export type UsualPaper = {
  id: string;
  label: string;
  why: string;
};

export type PersonalHiveStarter = {
  /** Short label in "Looks like a <label> question." */
  label: string;
  papers: readonly UsualPaper[];
};

/** Best published pack with at least one hint hit on the request text alone. Display only. */
export function matchPublishedPack(
  editions: readonly PublishedEditionCandidate[],
  intentText: string,
): PublishedEditionCandidate | null {
  const trimmed = intentText.trim();
  if (!trimmed) return null;
  const selected = selectPublishedDomainPack(editions, { intentText: trimmed, documents: [] }, 1);
  return selected.status === "selected" ? selected.edition : null;
}

/** Customer papers: a document the pack asks the person for, plain label and why. */
export function usualPapers(rows: readonly ParentPackDocument[]): UsualPaper[] {
  return rows
    .filter((row) => row.mode === "ask" || row.mode === "ifYouHaveIt")
    .slice()
    .sort((left, right) => (left.priority ?? 9) - (right.priority ?? 9) || left.packOrder - right.packOrder)
    .map((row) => ({
      id: row.id ?? row.document,
      label: row.plainLabel?.trim() || row.document,
      why: row.why?.trim() || "",
    }));
}

export function personalHiveStarterFromMatch(input: {
  packId: string;
  packTitle: string;
  papers: readonly ParentPackDocument[];
}): PersonalHiveStarter {
  return {
    label: homeDomainTitleForPack(input.packId) ?? input.packTitle,
    papers: usualPapers(input.papers),
  };
}
