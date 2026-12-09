"use client";

import type {
  AuditTrailEntry,
  CanonicalStudy,
  HiveBoardModel,
  StudyRevisionLine,
  StudyView,
  StudyViewRow,
  StudyViewSources,
} from "@hiveforyou/contracts";
import { useMemo, useState, type ReactNode } from "react";

import { EvidenceViewerProvider } from "@/components/study/EvidenceViewer";
import { buildHiveEvidenceViewerModel, type HiveWorkspaceDocument } from "@/components/study/hive-evidence-model";
import { EMPTY_OMNI_CATALOG, useRegisterOmniCatalog } from "@/components/ui/omni-catalog";
import { mergeOmniCatalog, omniDocumentsFromWorkspace, omniStatementsFromAudit } from "@/lib/omni-catalog-build";

import Link from "next/link";

import type { ChipRef } from "@/components/study/SourceChip";
import { Disclosure } from "@/components/ui/Disclosure";
import { Section } from "@/components/ui/Section";
import { ShowFewer, ShowMore } from "@/components/ui/ShowMore";
import { SourceRefs } from "@/components/ui/SourceRefs";
import { StatusDot } from "@/components/ui/StatusDot";
import { HiveSectionTitle } from "@/components/workspace/HiveSectionTitle";

const ROW_LIMIT = 6;

const revisionDateFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

function entryDetail(entry: AuditTrailEntry): string {
  return `${entry.method} ${entry.result}`.trim();
}

function toChipRefs(chips: AuditTrailEntry["chips"]): ChipRef[] {
  return chips.map((chip) => ({
    sourceDocumentId: chip.sourceDocumentId,
    pageNumber: chip.pageNumber,
    quote: chip.quote,
    factIds: "factIds" in chip && chip.factIds ? [...chip.factIds] : [],
  }));
}

function PaginatedSection({
  title,
  count,
  testId,
  children,
  itemCount,
  expanded,
  onExpand,
  onCollapse,
}: {
  title: string;
  count?: number;
  testId: string;
  children: ReactNode;
  itemCount: number;
  expanded: boolean;
  onExpand: () => void;
  onCollapse: () => void;
}) {
  return (
    <Section title={title} headingRight={count ?? itemCount} tone="mist">
      <div data-testid={testId}>{children}</div>
      {itemCount > ROW_LIMIT ? (
        expanded ? (
          <ShowFewer label="Show fewer" onClick={onCollapse} />
        ) : (
          <ShowMore label={`Show all ${itemCount}`} onClick={onExpand} />
        )
      ) : null}
    </Section>
  );
}

export function AuditTrailPageView({
  hiveId,
  entries,
  revisions,
  board,
  view = null,
  sources = null,
  canonicalStudy = null,
  workspaceDocuments,
  studyDocumentRows,
  documentPages,
  sourcesDocuments,
  actorFilter = null,
  personActivity = null,
}: {
  hiveId?: string;
  entries: readonly AuditTrailEntry[];
  revisions: readonly StudyRevisionLine[];
  board: HiveBoardModel;
  assistantName: string;
  view?: StudyView | null;
  sources?: StudyViewSources | null;
  canonicalStudy?: CanonicalStudy | null;
  workspaceDocuments?: readonly HiveWorkspaceDocument[];
  studyDocumentRows?: readonly StudyViewRow[];
  documentPages?: Readonly<Record<string, number>>;
  sourcesDocuments?: StudyViewSources["documents"];
  actorFilter?: { name: string; clearHref: string } | null;
  personActivity?: readonly { at: string; atLabel: string; actor: string; text: string }[] | null;
}) {
  const [checksExpanded, setChecksExpanded] = useState(false);
  const [activityExpanded, setActivityExpanded] = useState(false);

  const activityRows = personActivity ? [...personActivity] : [...board.activity].reverse();
  const evidence = useMemo(
    () =>
      hiveId
        ? buildHiveEvidenceViewerModel({
            view,
            sources,
            canonicalStudy,
            documentPages,
            workspaceDocuments,
          })
        : null,
    [canonicalStudy, documentPages, hiveId, sources, view, workspaceDocuments],
  );
  const omniCatalog = useMemo(
    () =>
      mergeOmniCatalog({
        suggestions: EMPTY_OMNI_CATALOG.suggestions,
        openItems: EMPTY_OMNI_CATALOG.openItems,
        documents: omniDocumentsFromWorkspace({
          workspaceDocuments,
          studyDocumentRows,
          documentPages,
          sourcesDocuments,
        }),
        statements: omniStatementsFromAudit(entries),
      }),
    [documentPages, entries, sourcesDocuments, studyDocumentRows, workspaceDocuments],
  );
  useRegisterOmniCatalog(omniCatalog);

  const visibleChecks = checksExpanded ? entries : entries.slice(0, ROW_LIMIT);
  const visibleActivity = activityExpanded ? activityRows : activityRows.slice(0, ROW_LIMIT);

  const content = (
    <div className="flex w-full flex-col" data-testid="audit-trail">
      <HiveSectionTitle
        section="audit"
        meta="How HiveForYou reached its findings: each check, its method and result."
      />
      {actorFilter ? (
        <p className="m-0 mt-2 text-[14px] text-ink-2" data-testid="audit-actor-filter">
          {`Showing ${actorFilter.name}'s activity · `}
          <Link href={actorFilter.clearHref} className="inline-flex min-h-11 items-center text-blue-deep no-underline hover:underline">
            Show everyone
          </Link>
        </p>
      ) : null}
      <div className="mt-6 flex flex-col gap-4 max-[759px]:mt-2">
      {entries.length === 0 ? (
        <p className="m-0 text-body text-ink-2" data-testid="audit-empty">
          Checks will appear here after a study is accepted.
        </p>
      ) : (
        <PaginatedSection
          title="Checks and methods"
          count={entries.length}
          testId="audit-checks"
          itemCount={entries.length}
          expanded={checksExpanded}
          onExpand={() => setChecksExpanded(true)}
          onCollapse={() => setChecksExpanded(false)}
        >
          {visibleChecks.map((entry) => (
            <div
              key={entry.id}
              className="flex flex-col gap-1 border-b border-line py-4 first:pt-0"
              data-testid="audit-check-row"
            >
              <div className="flex flex-wrap items-start gap-2.5">
                <StatusDot state="checked" label="Checked" />
                <div className="min-w-0 flex-1">
                  <p className="m-0 text-item font-semibold text-ink">{entry.title}</p>
                  <p className="m-0 mt-1 text-meta text-ink-2">{entryDetail(entry)}</p>
                  <SourceRefs refs={toChipRefs(entry.chips)} inert />
                </div>
              </div>
            </div>
          ))}
        </PaginatedSection>
      )}

      <div data-testid="audit-revisions">
        <Disclosure title={`Earlier checks (${revisions.length})`}>
          {revisions.length === 0 ? (
            <p className="m-0 pb-3 text-body text-ink-2">No study versions yet.</p>
          ) : (
            revisions.map((revision) => (
              <div key={revision.revisionNumber} className="border-b border-line py-3.5" data-testid="audit-revision-row">
                <p className="m-0 text-item font-semibold text-ink">
                  v{revision.revisionNumber} · {revisionDateFormat.format(new Date(revision.acceptedAt))}
                </p>
                <p className="m-0 mt-1 text-meta text-ink-2">{revision.summary}</p>
              </div>
            ))
          )}
        </Disclosure>
      </div>

      <PaginatedSection
        title="Activity"
        count={activityRows.length}
        testId="audit-activity"
        itemCount={activityRows.length}
        expanded={activityExpanded}
        onExpand={() => setActivityExpanded(true)}
        onCollapse={() => setActivityExpanded(false)}
      >
        {activityRows.length === 0 ? (
          <p className="m-0 text-body text-ink-2">Nothing yet.</p>
        ) : (
          <ul className="m-0 list-none p-0">
            {visibleActivity.map((event) => (
              <li
                key={`${event.at}-${event.text}`}
                className="flex flex-col gap-1 border-b border-line py-3 text-[15px] text-ink min-[760px]:grid min-[760px]:grid-cols-[120px_minmax(0,1fr)] min-[760px]:items-baseline min-[760px]:gap-3"
              >
                <span className="text-[13px] tabular-nums text-ink-3">{event.atLabel}</span>
                <p className="m-0 min-w-0">
                  <span className="font-medium text-ink">{event.actor}</span> {event.text}
                </p>
              </li>
            ))}
          </ul>
        )}
      </PaginatedSection>
      </div>
    </div>
  );

  if (!hiveId || !evidence) return content;
  return (
    <EvidenceViewerProvider
      hiveId={hiveId}
      labels={evidence.labels}
      chipLabels={evidence.chipLabels}
      pageCountFor={evidence.pageCountFor}
      citationContexts={evidence.citationContexts}
      view={view}
      sources={sources}
      canonicalStudy={canonicalStudy}
    >
      {content}
    </EvidenceViewerProvider>
  );
}