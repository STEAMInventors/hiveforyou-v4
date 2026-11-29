import { domainPackToLegacyPack, type CanonicalStudy, type Pack } from "@hiveforyou/contracts";
import { emitStructuredEvent } from "@/server/observability/logger";
import { loadApprovedEdition } from "@/server/workflow/domain-pack-selection";
import {
  loadPackById,
  loadPackEntries,
  packArchiveFileName,
  resolvePacksRoot,
} from "./pack-loader-core";

export type { PackIndexEntry, PackIndexLoadResult } from "./pack-loader-core";
export { loadPackById, loadPackEntries, packArchiveFileName, resolvePacksRoot };

export type PinnedPackMissingLog = {
  correlationId?: string;
  hiveId?: string;
  processingRunId?: string;
  packId: string;
  packVersion: number | string;
  stage?: string;
};

/** WARN when a study pins a pack version that cannot be resolved (never fall back to another version). */
export function logPinnedPackNotFound(input: PinnedPackMissingLog): void {
  if (!input.correlationId) return;
  emitStructuredEvent({
    eventName: "pipeline.pack.pinned_version_missing",
    severity: "WARN",
    timestamp: new Date().toISOString(),
    component: "pipeline",
    operation: "pack_load",
    stage: input.stage ?? "WRITE",
    correlationId: input.correlationId,
    ...(input.processingRunId ? { processingRunId: input.processingRunId } : {}),
    ...(input.hiveId ? { hiveId: input.hiveId } : {}),
    diagnosticReason: "pack_pinned_version_not_found",
    diagnosticField: `${input.packId}@${input.packVersion}`,
  });
}

function studyNote(questionOrder: readonly string[] | undefined, prefix: string): string | null {
  const note = questionOrder?.find((item) => item.startsWith(prefix));
  if (!note) return null;
  const value = note.slice(prefix.length).trim();
  return value === "" ? null : value;
}

/**
 * Pack used to write a study. A Read-Study note pair loads the published domain edition.
 * Otherwise the numeric packRef loads the markdown pack. A missing reference stays null
 * and is not logged.
 */
export function resolveStudyWritePack(
  study: Pick<CanonicalStudy, "questionOrder" | "packRef">,
  options?: {
    cwd?: string;
    correlationId?: string;
    hiveId?: string;
    processingRunId?: string;
    stage?: string;
  },
): Pack | null {
  const packId = studyNote(study.questionOrder, "pack-id:");
  const packVersion = studyNote(study.questionOrder, "pack-version:");
  if (packId && packVersion) {
    const loaded = loadApprovedEdition(packId, packVersion, options?.cwd);
    if (!loaded) {
      logPinnedPackNotFound({
        correlationId: options?.correlationId,
        hiveId: options?.hiveId,
        processingRunId: options?.processingRunId,
        packId,
        packVersion,
        stage: options?.stage,
      });
      return null;
    }
    return domainPackToLegacyPack(loaded.source);
  }
  if (study.packRef) {
    const pack = loadPackById(study.packRef.id, study.packRef.version, options?.cwd);
    if (!pack) {
      logPinnedPackNotFound({
        correlationId: options?.correlationId,
        hiveId: options?.hiveId,
        processingRunId: options?.processingRunId,
        packId: study.packRef.id,
        packVersion: study.packRef.version,
        stage: options?.stage,
      });
    }
    return pack;
  }
  return null;
}
