import type { DocumentsLibraryRow, SourceDocument } from "@hiveforyou/contracts";

import { paperChipName } from "@/components/study/document-labels";
import type { StudyDocumentMeta } from "@/components/study/study-summary";

import type { DocumentsLibraryReadMetrics } from "./documents-library-metrics";

export type LibrarySortKey = "document" | "kind" | "covers" | "added";

export type LibraryEntry = {
  sourceDocumentId: string;
  /** Display name. The file name when the page has no shorter label. */
  name: string;
  fileName: string;
  /** Issuer or account is not on the payload the page loads. A duplicate note is the only second line. */
  detail: string | null;
  kind: string;
  covers: string;
  pages: number | null;
  addedAt: string;
  addedLabel: string;
  status: string;
  attention: boolean;
  row: DocumentsLibraryRow;
};

const ADDED = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function kindFromMime(mimeType: string): string {
  if (mimeType === "application/pdf") return "PDF";
  if (mimeType.startsWith("image/")) return "Image";
  if (mimeType.includes("word") || mimeType.includes("officedocument")) return "Word";
  return "File";
}

export function libraryStatus(row: DocumentsLibraryRow, unreadablePages: number): { status: string; attention: boolean } {
  if (row.readState === "reading") return { status: "Reading…", attention: false };
  if (row.readState === "failed") return { status: "Could not read", attention: true };
  if (row.readState === "unreadable" || row.readState === "partial" || unreadablePages > 0) {
    const pages = unreadablePages > 0 ? unreadablePages : 1;
    return {
      status: `${pages} ${pages === 1 ? "page" : "pages"} unreadable`,
      attention: true,
    };
  }
  return { status: "Read", attention: false };
}

export function addedLabel(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return "";
  return ADDED.format(new Date(parsed));
}

export function buildLibraryEntries(input: {
  documents: readonly SourceDocument[];
  rows: readonly DocumentsLibraryRow[];
  documentMeta: Readonly<Record<string, StudyDocumentMeta>>;
  metrics: DocumentsLibraryReadMetrics;
}): LibraryEntry[] {
  const byId = new Map(input.rows.map((row) => [row.sourceDocumentId.toLowerCase(), row]));
  return input.documents.flatMap((document) => {
    const row = byId.get(document.sourceDocumentId.toLowerCase());
    if (!row) return [];
    const meta = input.documentMeta[document.sourceDocumentId.toLowerCase()];
    const name = paperChipName({
      shortDisplayName: meta?.label,
      typeInPlainWords: meta?.typeInPlainWords,
      fileName: document.fileName,
    });
    const kind = row.typeLine?.trim() || meta?.typeInPlainWords?.trim() || kindFromMime(document.mimeType);
    const unread = input.metrics.unreadablePageCounts[document.sourceDocumentId] ?? 0;
    const status = libraryStatus(row, unread);
    const detail =
      row.readState === "duplicate" && row.duplicateOfFileName ? `Same as ${row.duplicateOfFileName}` : null;
    return [
      {
        sourceDocumentId: document.sourceDocumentId,
        name,
        fileName: document.fileName,
        detail,
        kind,
        covers: row.periodLabel,
        pages: row.pageCount,
        addedAt: document.createdAt,
        addedLabel: addedLabel(document.createdAt),
        status: status.status,
        attention: status.attention,
        row,
      },
    ];
  });
}

export function libraryKinds(entries: readonly LibraryEntry[]): { kind: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const entry of entries) counts.set(entry.kind, (counts.get(entry.kind) ?? 0) + 1);
  return [...counts.entries()]
    .map(([kind, count]) => ({ kind, count }))
    .sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind));
}

export type LibraryFilter = { kind: "all" } | { kind: "attention" } | { kind: "type"; type: string };

export function filterLibraryEntries(
  entries: readonly LibraryEntry[],
  filter: LibraryFilter,
  query: string,
): LibraryEntry[] {
  const needle = query.trim().toLowerCase();
  return entries.filter((entry) => {
    if (filter.kind === "attention" && !entry.attention) return false;
    if (filter.kind === "type" && entry.kind !== filter.type) return false;
    if (!needle) return true;
    const haystack = [entry.name, entry.fileName, entry.detail ?? "", entry.kind, entry.covers, entry.status, entry.addedLabel]
      .join(" ")
      .toLowerCase();
    return haystack.includes(needle);
  });
}

export function sortLibraryEntries(
  entries: readonly LibraryEntry[],
  key: LibrarySortKey,
  direction: "asc" | "desc",
): LibraryEntry[] {
  const sorted = [...entries];
  const factor = direction === "asc" ? 1 : -1;
  sorted.sort((a, b) => {
    const left =
      key === "document" ? a.name : key === "kind" ? a.kind : key === "covers" ? a.covers : a.addedAt;
    const right =
      key === "document" ? b.name : key === "kind" ? b.kind : key === "covers" ? b.covers : b.addedAt;
    return left.localeCompare(right) * factor;
  });
  return sorted;
}
