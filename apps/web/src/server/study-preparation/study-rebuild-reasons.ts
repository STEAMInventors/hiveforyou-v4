import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  PUBLISHED_DOMAIN_PACK_CATALOG_SCHEMA,
  compareEditionVersions,
  studyDocumentChangeCount,
  studyRebuildReasonLine,
  studyRebuildReasons,
  type StudyRebuildDocument,
  type StudyRebuildReason,
} from "@hiveforyou/contracts";

import { resolvePacksRoot } from "@/server/pipeline/pack-loader-core";
import { sha256Digest, loadPromptCatalog } from "@/server/study-preparation/prompt-catalog";

type QueryResult = { data: unknown; error: { message?: string } | null };

type AfterSelect = {
  eq: (column: string, value: string) => AfterSelect;
  order: (column: string, options?: { ascending: boolean }) => AfterSelect;
  limit: (count: number) => PromiseLike<QueryResult>;
};

export type StudyRebuildReadClient = {
  schema: (name: string) => { from: (table: string) => { select: (columns: string) => AfterSelect } };
};

export type StudyRebuildAssessment = {
  readonly hasAcceptedStudy: boolean;
  readonly reasons: readonly StudyRebuildReason[];
  readonly documentChangeCount: number;
  readonly line: string;
};

function sha256Text(text: string): string {
  return `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`;
}

function rows(data: unknown): Record<string, unknown>[] {
  return Array.isArray(data) ? data.filter((row): row is Record<string, unknown> => !!row && typeof row === "object") : [];
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function snapshotDocuments(snapshot: unknown): StudyRebuildDocument[] {
  if (!snapshot || typeof snapshot !== "object") return [];
  const documents = (snapshot as { documents?: unknown }).documents;
  if (!Array.isArray(documents)) return [];
  return documents.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as { sourceDocumentId?: unknown; sha256?: unknown };
    const id = text(record.sourceDocumentId);
    if (!id) return [];
    return [{ id, sha256: text(record.sha256) }];
  });
}

function intentDigest(intentRows: readonly Record<string, unknown>[]): string {
  const ordered = [...intentRows].sort((left, right) => {
    const created = text(left.created_at).localeCompare(text(right.created_at));
    return created !== 0 ? created : text(left.id).localeCompare(text(right.id));
  });
  const body = ordered.map((row) => `${text(row.id)}:${sha256Text(text(row.intent_text))}`).join("\n");
  return sha256Text(body);
}

/** Study note recorded on an accepted read. Bump when the writer engine changes. */
export const STUDY_ENGINE_MARKER = "study-engine:read-study/8";

/**
 * Digest compared with the revision's prompt digest. Includes the writer prompt so an existing
 * study shows ENGINE_UPDATED after the writer engine changes.
 */
export function currentStudyEngineDigest(): string {
  const catalog = loadPromptCatalog();
  return sha256Digest(`${catalog.readStudyCase.digest}:${catalog.readStudyReader.digest}:${catalog.writeV7.digest}`);
}

function nestedText(value: unknown, pathParts: readonly string[]): string {
  let current: unknown = value;
  for (const part of pathParts) {
    if (!current || typeof current !== "object") return "";
    current = (current as Record<string, unknown>)[part];
  }
  return text(current);
}

/** Pack a study was built with. Edition notes win; otherwise the study's packRef. */
export type StudyRebuildPackRef = {
  readonly id: string;
  readonly version: string | number;
};

function versionText(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return text(value);
}

function questionNote(questionOrder: unknown, prefix: string): string {
  if (!Array.isArray(questionOrder)) return "";
  for (const item of questionOrder) {
    if (typeof item !== "string" || !item.startsWith(prefix)) continue;
    const value = item.slice(prefix.length).trim();
    if (value) return value;
  }
  return "";
}

/**
 * Pack identity for a rebuild check. A read-study stores the edition on the canonical
 * study (`pack-id` / `pack-version` notes). `packRef.version` on that study is the
 * legacy integer, so the notes are used when both are present.
 */
export function canonicalStudyPackRef(study: unknown): StudyRebuildPackRef | null {
  if (!study || typeof study !== "object") return null;
  const record = study as { packRef?: unknown; questionOrder?: unknown };
  const notedId = questionNote(record.questionOrder, "pack-id:");
  const notedVersion = questionNote(record.questionOrder, "pack-version:");
  if (notedId && notedVersion) return { id: notedId, version: notedVersion };
  const packRef = record.packRef;
  if (!packRef || typeof packRef !== "object") return null;
  const id = text((packRef as { id?: unknown }).id);
  const version = versionText((packRef as { version?: unknown }).version);
  if (!id || !version) return null;
  return { id, version };
}

function packIdentity(revision: Record<string, unknown>, packRef?: StudyRebuildPackRef | null): { id: string; version: string } {
  const id =
    text(packRef?.id) ||
    nestedText(revision.verification, ["counts", "domainPackId"]) ||
    nestedText(revision.investigation, ["packRef", "id"]);
  const version =
    versionText(packRef?.version) ||
    nestedText(revision.verification, ["counts", "domainPackVersion"]) ||
    nestedText(revision.investigation, ["packRef", "version"]);
  return { id, version };
}

function newestPublishedVersion(packId: string): string | null {
  if (!packId) return null;
  const root = resolvePacksRoot();
  if (!root) return null;
  const file = path.join(root, "published", "domain-pack-catalog.json");
  if (!existsSync(file)) return null;
  const parsed = JSON.parse(readFileSync(file, "utf8")) as { schema?: string; editions?: unknown };
  if (parsed.schema !== PUBLISHED_DOMAIN_PACK_CATALOG_SCHEMA || !Array.isArray(parsed.editions)) return null;
  let newest = "";
  for (const entry of parsed.editions) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as { packId?: unknown; version?: unknown; publication?: unknown; approval?: unknown };
    if (text(row.packId) !== packId || text(row.publication) !== "PUBLISHED" || text(row.approval) !== "APPROVED") continue;
    const version = text(row.version);
    if (version && (newest === "" || compareEditionVersions(version, newest) > 0)) newest = version;
  }
  return newest || null;
}

/**
 * Reasons a rebuild can name from columns and snapshots that already exist.
 * A failed read leaves that reason out. pages left out of a reading are not stored on the revision.
 */
export function loadStudyRebuildAssessmentFrom(
  client: unknown,
  hiveId: string,
  packRef?: StudyRebuildPackRef | null,
): Promise<StudyRebuildAssessment | null> {
  return loadStudyRebuildAssessment(client as StudyRebuildReadClient, hiveId, packRef).catch(() => null);
}

export async function loadStudyRebuildAssessment(
  client: StudyRebuildReadClient,
  hiveId: string,
  packRef?: StudyRebuildPackRef | null,
): Promise<StudyRebuildAssessment> {
  const hive = client.schema("hive");
  const [revisionResult, documentResult, intentResult, runResult] = await Promise.all([
    hive
      .from("study_revisions")
      .select("prompt_digest,intent_snapshot_digest,processing_run_id,created_at,verification,investigation")
      .eq("hive_id", hiveId)
      .order("revision_number", { ascending: false })
      .limit(1),
    hive.from("source_documents").select("id,sha256,deleted_at").eq("case_id", hiveId).limit(500),
    hive.from("intent_requests").select("id,intent_text,created_at").eq("hive_id", hiveId).limit(200),
    hive.from("processing_runs").select("id,status,created_at").eq("hive_id", hiveId).order("created_at", { ascending: false }).limit(1),
  ]);
  const revision = rows(revisionResult.data)[0];
  if (!revision) {
    return { hasAcceptedStudy: false, reasons: ["NO_STUDY"], documentChangeCount: 0, line: "" };
  }
  const runId = text(revision.processing_run_id);
  let frozenDocuments: StudyRebuildDocument[] | null = null;
  if (runId) {
    const snapshot = await hive.from("processing_runs").select("id,source_snapshot").eq("id", runId).limit(1);
    const run = rows(snapshot.data)[0];
    frozenDocuments = run ? snapshotDocuments(run.source_snapshot) : null;
  }
  const liveDocuments = rows(documentResult.data).flatMap((row) => {
    if (row.deleted_at) return [];
    const id = text(row.id);
    if (!id) return [];
    return [{ id, sha256: text(row.sha256) }];
  });
  const latest = rows(runResult.data)[0];
  const latestFailed = text(latest?.status) === "FAILED" && text(latest?.id) !== "" && text(latest?.id) !== runId;
  const pack = packIdentity(revision, packRef);
  const newest = newestPublishedVersion(pack.id);
  const documentChangeCount =
    frozenDocuments != null ? studyDocumentChangeCount(frozenDocuments, liveDocuments) : 0;
  const reasons = studyRebuildReasons({
    hasAcceptedStudy: true,
    latestAttemptFailed: latestFailed,
    revision: {
      promptDigest: text(revision.prompt_digest),
      intentSnapshotDigest: text(revision.intent_snapshot_digest),
      packVersion: pack.version,
      documents: frozenDocuments,
    },
    current: {
      promptDigest: currentStudyEngineDigest(),
      intentSnapshotDigest: intentResult.error ? null : intentDigest(rows(intentResult.data)),
      newestPackVersion: newest,
      documents: documentResult.error ? null : liveDocuments,
    },
  });
  return {
    hasAcceptedStudy: true,
    reasons,
    documentChangeCount,
    line: studyRebuildReasonLine(reasons, documentChangeCount),
  };
}
