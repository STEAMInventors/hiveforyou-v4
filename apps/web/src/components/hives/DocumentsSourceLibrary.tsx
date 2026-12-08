"use client";

import {
  buildDocumentsLibraryRows,
  type SourceDocument,
  type StudyView,
} from "@hiveforyou/contracts";
import { useMemo, useState, type ReactNode } from "react";

import { useEvidenceViewer } from "@/components/study/EvidenceViewer";
import type { StudyDocumentMeta } from "@/components/study/study-summary";
import { LeafCheck, WarningIcon } from "@/components/ui/status-marks";
import { useHiveChat } from "@/lib/hive-chat-context";
import { useDensity } from "@/components/workspace/use-density";
import type { UiAudience } from "@/lib/ui-words";

import type { DocumentsLibraryReadMetrics } from "./documents-library-metrics";
import {
  buildLibraryEntries,
  filterLibraryEntries,
  libraryKinds,
  sortLibraryEntries,
  type LibraryFilter,
  type LibrarySortKey,
} from "./documents-library-view";

type DocumentsSourceLibraryProps = {
  documents: readonly SourceDocument[];
  documentMeta: Readonly<Record<string, StudyDocumentMeta>>;
  studyView: StudyView | null;
  metrics: DocumentsLibraryReadMetrics;
  readingInProgress: boolean;
  audience?: UiAudience;
  onAddClearerCopy?: () => void;
  toolbar?: ReactNode;
};

const CHIP =
  "inline-flex min-h-11 shrink-0 items-center rounded-full border px-3 text-[13px] font-medium";

function LibraryStatus({ status }: { status: string }) {
  if (status === "Could not read") {
    return (
      <span className="inline-flex items-center gap-1 rounded-pill bg-error-bg px-2 py-0.5 text-[13px] font-semibold text-error-fg">
        <WarningIcon />
        {status}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[13px] text-ink-2">
      {status === "Read" ? <LeafCheck /> : null}
      {status}
    </span>
  );
}

function chipClass(on: boolean): string {
  return `${CHIP} ${on ? "border-blue-deep bg-blue-wash text-blue-deep" : "border-line bg-paper text-ink"}`;
}

export function DocumentsSourceLibrary({
  documents,
  documentMeta,
  studyView,
  metrics,
  readingInProgress,
  audience = "pro",
  onAddClearerCopy,
  toolbar,
}: DocumentsSourceLibraryProps) {
  const evidence = useEvidenceViewer();
  const density = useDensity();
  const chat = useHiveChat();
  const [filter, setFilter] = useState<LibraryFilter>({ kind: "all" });
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<LibrarySortKey>("added");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [kindsOpen, setKindsOpen] = useState(false);

  const rows = useMemo(
    () =>
      buildDocumentsLibraryRows({
        documents,
        documentMeta,
        studyView,
        pageCounts: metrics.pageCounts,
        verifiedPages: metrics.verifiedPages,
        unreadableFirstPage: metrics.unreadableFirstPage,
        readingInProgress,
      }),
    [documents, documentMeta, studyView, metrics, readingInProgress],
  );

  const entries = useMemo(
    () => buildLibraryEntries({ documents, rows, documentMeta, metrics }),
    [documents, rows, documentMeta, metrics],
  );
  const kinds = useMemo(() => libraryKinds(entries), [entries]);
  const visibleKinds = kindsOpen ? kinds : kinds.slice(0, 5);
  const attentionCount = entries.filter((entry) => entry.attention).length;
  const shown = useMemo(
    () => sortLibraryEntries(filterLibraryEntries(entries, filter, query), sortKey, sortDirection),
    [entries, filter, query, sortKey, sortDirection],
  );

  const toggleSort = (key: LibrarySortKey) => {
    if (sortKey === key) {
      setSortDirection((direction) => (direction === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(key);
    setSortDirection(key === "added" ? "desc" : "asc");
  };

  const openRow = (sourceDocumentId: string, trigger: HTMLElement) => {
    evidence.open(
      { sourceDocumentId, pageNumber: 1, quote: "", factIds: [] },
      trigger,
    );
  };

  const askClearer = (name: string) => {
    chat?.openMessages({ prefill: name });
  };

  if (documents.length === 0) return null;

  const statusAction = (entry: (typeof shown)[number]) => {
    if (!entry.attention) return null;
    if (audience === "pro") {
      return (
        <button
          type="button"
          className="inline-flex min-h-11 items-center text-[13px] font-semibold text-blue-deep hover:underline"
          onClick={(event) => {
            event.stopPropagation();
            askClearer(entry.name);
          }}
        >
          Ask for a clearer copy
        </button>
      );
    }
    return (
      <button
        type="button"
        className="inline-flex min-h-11 items-center text-[13px] font-semibold text-blue-deep hover:underline"
        onClick={(event) => {
          event.stopPropagation();
          onAddClearerCopy?.();
        }}
      >
        Add a clearer copy
      </button>
    );
  };

  const header = (key: LibrarySortKey, label: string, align: "left" | "right" = "left") => (
    <th scope="col" className={`pb-2 pr-3 ${align === "right" ? "text-right" : "text-left"}`}>
      <button
        type="button"
        className="inline-flex min-h-11 items-center text-meta font-semibold text-ink-3"
        aria-sort={sortKey === key ? (sortDirection === "asc" ? "ascending" : "descending") : "none"}
        onClick={() => toggleSort(key)}
      >
        {label}
      </button>
    </th>
  );

  return (
    <div className="w-full min-w-0" data-testid="documents-library">
      {toolbar ? <div className="mb-3 flex flex-wrap items-center gap-2">{toolbar}</div> : null}
      <div className="mb-3 flex min-w-0 flex-col gap-2 min-[760px]:flex-row min-[760px]:flex-wrap min-[760px]:items-center">
        <div className="relative min-w-0 max-[759px]:w-full min-[760px]:contents">
          <div
            className="flex items-center gap-2 max-[759px]:flex-nowrap max-[759px]:overflow-x-auto max-[759px]:pr-8 max-[759px]:[scrollbar-width:none] min-[760px]:contents [&::-webkit-scrollbar]:hidden"
            data-testid="document-kind-chips"
          >
            <button type="button" className={chipClass(filter.kind === "all")} onClick={() => setFilter({ kind: "all" })}>
              All {entries.length}
            </button>
            <button
              type="button"
              className={chipClass(filter.kind === "attention")}
              onClick={() => setFilter({ kind: "attention" })}
            >
              Needs attention {attentionCount}
            </button>
            {visibleKinds.map((item) => (
              <button
                key={item.kind}
                type="button"
                className={chipClass(filter.kind === "type" && filter.type === item.kind)}
                onClick={() => setFilter({ kind: "type", type: item.kind })}
              >
                {item.kind} {item.count}
              </button>
            ))}
            {kinds.length > 5 ? (
              <button type="button" className={chipClass(false)} onClick={() => setKindsOpen((open) => !open)}>
                {kindsOpen ? "Fewer" : "More"}
              </button>
            ) : null}
          </div>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-paper min-[760px]:hidden"
          />
        </div>
        <label className="w-full text-[13px] text-ink-3 min-[760px]:ml-auto min-[760px]:w-auto min-[760px]:min-w-[12rem] min-[760px]:max-w-xs min-[760px]:flex-1">
          <span className="sr-only">Filter documents</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter"
            aria-label="Filter documents"
            className="h-11 w-full rounded-button border border-line-strong bg-paper px-3 text-[15px] text-ink"
          />
        </label>
      </div>

      <div className="w-full min-w-0 min-[760px]:overflow-x-auto" role="region" aria-label="Documents">
        <table className="w-full border-collapse max-[759px]:hidden" data-testid="source-library-table">
          <thead>
            <tr className="border-b border-line">
              {header("document", "Document")}
              {header("kind", "Kind")}
              {header("covers", "Covers")}
              <th scope="col" className="pb-2 pr-3 text-right text-meta font-semibold text-ink-3">
                Pages
              </th>
              {header("added", "Added")}
              <th scope="col" className="pb-2 text-left text-meta font-semibold text-ink-3">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((entry) => (
              <tr
                key={entry.sourceDocumentId}
                className={`cursor-pointer border-b border-line hover:bg-hover ${density.rowClass}`}
                data-testid="source-library-row"
                onClick={(event) => openRow(entry.sourceDocumentId, event.currentTarget)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    openRow(entry.sourceDocumentId, event.currentTarget);
                  }
                }}
                tabIndex={0}
              >
                <th scope="row" className="py-3 pr-3 text-left">
                  <p className="m-0 text-[15px] font-semibold text-ink">{entry.name}</p>
                  {entry.detail ? <p className="m-0 text-[13px] text-ink-3">{entry.detail}</p> : null}
                </th>
                <td className="py-3 pr-3 text-[15px] text-ink-2">{entry.kind}</td>
                <td className="py-3 pr-3 whitespace-nowrap text-[15px] text-ink-2">{entry.covers}</td>
                <td className="py-3 pr-3 text-right text-[15px] tabular-nums text-ink-2">{entry.pages ?? "—"}</td>
                <td className="py-3 pr-3 whitespace-nowrap text-[15px] tabular-nums text-ink-2">{entry.addedLabel}</td>
                <td className="py-3">
                  <div className="flex flex-col items-start">
                    <LibraryStatus status={entry.status} />
                    {statusAction(entry)}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="min-[760px]:hidden">
          {shown.map((entry) => (
            <div
              key={entry.sourceDocumentId}
              role="button"
              tabIndex={0}
              className="flex min-h-11 w-full flex-col items-start gap-1 border-b border-line py-3 text-left"
              data-testid="source-library-row-mobile"
              onClick={(event) => openRow(entry.sourceDocumentId, event.currentTarget)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  openRow(entry.sourceDocumentId, event.currentTarget);
                }
              }}
            >
              <span className="text-[15px] font-semibold text-ink">{entry.name}</span>
              {entry.detail ? <span className="text-[13px] text-ink-3">{entry.detail}</span> : null}
              <span className="text-[13px] text-ink-3">
                {entry.kind} · {entry.covers}
                {entry.pages != null ? ` · ${entry.pages} pages` : ""} · {entry.addedLabel}
              </span>
              <LibraryStatus status={entry.status} />
              {statusAction(entry)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Builds coverage subtitle lines for the evidence viewer header when inspecting from the library. */
export function libraryEvidenceCoverageLines(
  documents: readonly SourceDocument[],
  metrics: DocumentsLibraryReadMetrics,
): ReadonlyMap<string, string> {
  const lines = new Map<string, string>();
  for (const document of documents) {
    const line = metrics.coverageLineFor(document.sourceDocumentId);
    if (line) lines.set(document.sourceDocumentId, line);
    if (line) lines.set(document.sourceDocumentId.toLowerCase(), line);
  }
  return lines;
}
