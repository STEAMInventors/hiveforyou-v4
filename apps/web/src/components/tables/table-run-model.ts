import { formatTableDates, type ExtractedTable } from "@hiveforyou/contracts";

import { plural } from "./plural";

export type TableRunRecord = {
  id: string;
  specTitle: string;
  status: string;
  caseDate: string | null;
  documentCount: number;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
  errorMessage: string | null;
  progress: { documentsTotal: number; documentsDone: number; partsTotal: number; partsDone: number };
  rowCount: number | null;
  conflictCount: number | null;
  missingCount: number | null;
};

export function readTableRun(value: unknown): TableRunRecord | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || typeof record.status !== "string") return null;
  const progress = record.progress;
  const counts = progress && typeof progress === "object" ? (progress as Record<string, unknown>) : {};
  return {
    id: record.id,
    specTitle: typeof record.specTitle === "string" ? record.specTitle : "Table",
    status: record.status,
    caseDate: typeof record.caseDate === "string" ? record.caseDate : null,
    documentCount: numberOr(record.documentCount, 0),
    createdAt: typeof record.createdAt === "string" ? record.createdAt : "",
    updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : "",
    finishedAt: typeof record.finishedAt === "string" ? record.finishedAt : null,
    errorMessage: typeof record.errorMessage === "string" ? record.errorMessage : null,
    progress: {
      documentsTotal: numberOr(counts.documentsTotal, 0),
      documentsDone: numberOr(counts.documentsDone, 0),
      partsTotal: numberOr(counts.partsTotal, 0),
      partsDone: numberOr(counts.partsDone, 0),
    },
    rowCount: optionalCount(record.rowCount),
    conflictCount: optionalCount(record.conflictCount),
    missingCount: optionalCount(record.missingCount),
  };
}

export function statusWords(status: string): string {
  if (status === "QUEUED" || status === "RUNNING") return "Building";
  if (status === "SUCCEEDED") return "Ready";
  if (status === "FAILED") return "Did not finish";
  return status;
}

export function isBuilding(status: string): boolean {
  return status === "QUEUED" || status === "RUNNING";
}

export function formatRunWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function proseDate(iso: string | null): string {
  if (!iso) return "";
  return formatTableDates(iso.slice(0, 10));
}

export function runMeta(run: TableRunRecord): string {
  const parts = [statusWords(run.status)];
  if (run.rowCount != null) parts.push(plural(run.rowCount, "row", "rows"));
  if (run.conflictCount != null) parts.push(plural(run.conflictCount, "conflict", "conflicts"));
  if (run.missingCount != null) parts.push(`${run.missingCount} missing`);
  const when = formatRunWhen(run.createdAt);
  if (when) parts.push(when);
  return parts.join(" · ");
}

const UNREAD_REASON: Record<string, string> = {
  too_dense: "too much on the page to read in one pass",
  timeout: "reading took too long",
  model_unavailable: "reading was not available",
  unreadable_answer: "the reading could not be used",
  missing: "no text for this page",
};

export function unreadReason(reason: string): string {
  return UNREAD_REASON[reason] ?? "could not be read";
}

export function pageCountForResult(result: ExtractedTable): (sourceDocumentId: string) => number {
  const counts = new Map<string, number>();
  for (const document of result.documents) {
    const pages = [...document.pagesRead, ...document.pagesUnread.map((item) => item.page)];
    const max = pages.reduce((highest, page) => Math.max(highest, page), 1);
    counts.set(document.documentId.toLowerCase(), max);
  }
  return (sourceDocumentId: string) => counts.get(sourceDocumentId.toLowerCase()) ?? 1;
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function optionalCount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
