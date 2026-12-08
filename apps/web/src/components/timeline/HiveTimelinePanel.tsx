"use client";

import type {
  CanonicalStudy,
  GetStudyPreparationResponse,
  StudyView,
  StudyViewRow,
  StudyViewSources,
  TimelineReportAttribution,
} from "@hiveforyou/contracts";

import type { HiveWorkspaceDocument } from "@/components/study/hive-evidence-model";
import { useMemo } from "react";

import { TabEmptyState } from "@/components/tab-empty-state";

import Link from "next/link";

import { WORKSPACE_SECONDARY } from "@/components/button-classes";
import { CanonicalStudyNotice } from "@/components/hives/CanonicalStudyNotice";
import { HiveStudyRebuildAction } from "@/components/hives/HiveStudyRebuildAction";
import { EvidenceViewerProvider } from "@/components/study/EvidenceViewer";
import { buildHiveEvidenceViewerModel } from "@/components/study/hive-evidence-model";
import { EMPTY_OMNI_CATALOG, useRegisterOmniCatalog } from "@/components/ui/omni-catalog";
import { SectionAskButton } from "@/components/hives/AskDrawer";
import { HiveSectionTitle } from "@/components/workspace/HiveSectionTitle";
import { hiveTablesPath } from "@/lib/hive-routes";
import { TimelineEvents } from "@/components/timeline/TimelineEvents";
import { WorkspaceLoadError } from "@/components/workspace/WorkspaceLoadError";
import type { StudyAvailability } from "@/lib/hives/study-availability";
import {
  legacySavedReportTimelineEmpty,
  legacySavedReportTimelineNotice,
  timelineOlderStudyIdleLine,
} from "@/lib/hives/study-availability";
import {
  mergeOmniCatalog,
  omniDocumentsFromWorkspace,
  omniStatementsFromTimeline,
} from "@/lib/omni-catalog-build";
import type { StudyLoadError } from "@/server/hives/hive-summary";

export type HiveTimelinePanelProps = {
  hiveId: string;
  staffDisplayName: string | null;
  staffView: boolean;
  viewerIsClient: boolean;
  studyAvailability: StudyAvailability | null;
  studyLoadError: StudyLoadError | null;
  timeline: readonly StudyViewRow[];
  timelineReport?: TimelineReportAttribution | null;
  view: StudyView | null;
  sources: StudyViewSources | null;
  canonicalStudy: CanonicalStudy | null;
  documentPages?: Readonly<Record<string, number>>;
  workspaceDocuments?: readonly HiveWorkspaceDocument[];
  initialPreparation?: GetStudyPreparationResponse;
};

function HiveTimelineBody({
  hiveId,
  staffDisplayName,
  staffView,
  viewerIsClient,
  studyAvailability,
  studyLoadError,
  timeline,
  timelineReport,
  initialPreparation,
}: Pick<
  HiveTimelinePanelProps,
  | "hiveId"
  | "staffDisplayName"
  | "staffView"
  | "viewerIsClient"
  | "studyAvailability"
  | "studyLoadError"
  | "timeline"
  | "timelineReport"
  | "initialPreparation"
>) {
  const olderStudy = studyAvailability?.kind === "older";
  const canonical = studyAvailability?.kind === "canonical";
  const noStudy = studyAvailability?.kind === "none";

  const loadError =
    studyLoadError ??
    (studyAvailability?.kind === "load_error" ? studyAvailability.error : null);
  if (loadError) {
    return (
      <div data-testid="timeline-study-error">
        <WorkspaceLoadError message={loadError.message} correlationId={loadError.correlationId} retryable={loadError.retryable} />
      </div>
    );
  }

  if (noStudy) {
    return (
      <div data-testid="timeline-no-study">
        <TabEmptyState kind="timeline" />
      </div>
    );
  }

  if (olderStudy) {
    const revisionNumber = studyAvailability.revisionNumber;
    const staffRebuild = staffView && !viewerIsClient ? (
      <div className="mb-4 flex flex-col items-start gap-3">
        <CanonicalStudyNotice />
        <HiveStudyRebuildAction hiveId={hiveId} initialPreparation={initialPreparation} focusDocuments />
      </div>
    ) : null;
    const idleLine = timelineOlderStudyIdleLine({ staffView, viewerIsClient, staffDisplayName });

    if (timeline.length > 0) {
      return (
        <div data-testid="timeline-legacy-events">
          <p
            className="m-0 mb-4 text-meta text-ink-3"
            data-testid="timeline-legacy-notice"
            data-report-id={timelineReport?.reportId}
            data-historical={timelineReport?.fromHistory ? "true" : undefined}
          >
            {legacySavedReportTimelineNotice(revisionNumber, timelineReport)}
          </p>
          {staffRebuild}
          {!staffView && !viewerIsClient && idleLine ? (
            <p className="m-0 mb-4 text-[15px] text-ink-2" data-testid="timeline-older-own-hive">
              {idleLine}
            </p>
          ) : null}
          <p className="m-0 mb-4 text-meta text-ink-3">Each row opens its source page from the saved report.</p>
          <TimelineEvents rows={timeline} />
        </div>
      );
    }

    return (
      <div data-testid="timeline-older-study">
        {staffRebuild}
        {viewerIsClient && idleLine ? (
          <p className="m-0 mb-3 text-[15px] text-ink-2" data-testid="timeline-older-client">
            {idleLine}
          </p>
        ) : null}
        {!staffView && !viewerIsClient && idleLine ? (
          <p className="m-0 mb-3 text-[15px] text-ink-2" data-testid="timeline-older-own-hive">
            {idleLine}
          </p>
        ) : null}
        <p className="m-0 py-3.5 text-body text-ink-2" data-testid="timeline-empty">
          {legacySavedReportTimelineEmpty(revisionNumber)}
        </p>
      </div>
    );
  }

  if (!canonical) return null;

  if (timeline.length === 0) {
    return (
      <div data-testid="timeline-empty">
        <TabEmptyState kind="timeline" />
      </div>
    );
  }

  return (
    <div data-testid="timeline-events">
      <TimelineEvents rows={timeline} />
    </div>
  );
}

export function HiveTimelinePanel(props: HiveTimelinePanelProps) {
  const evidence = useMemo(
    () =>
      buildHiveEvidenceViewerModel({
        view: props.view,
        sources: props.sources,
        canonicalStudy: props.canonicalStudy,
        documentPages: props.documentPages,
        projectedTimeline: props.view ? undefined : props.timeline,
        workspaceDocuments: props.workspaceDocuments,
      }),
    [props.view, props.sources, props.canonicalStudy, props.documentPages, props.timeline, props.workspaceDocuments],
  );
  const studyDocumentRows = useMemo(
    () => props.view?.blocks.find((block) => block.name === "documents")?.rows ?? [],
    [props.view],
  );
  const omniCatalog = useMemo(
    () =>
      mergeOmniCatalog({
        suggestions: EMPTY_OMNI_CATALOG.suggestions,
        openItems: EMPTY_OMNI_CATALOG.openItems,
        documents: omniDocumentsFromWorkspace({
          workspaceDocuments: props.workspaceDocuments,
          studyDocumentRows,
          documentPages: props.documentPages,
          sourcesDocuments: props.sources?.documents,
        }),
        statements: omniStatementsFromTimeline(props.timeline),
      }),
    [props.documentPages, props.sources?.documents, props.timeline, props.workspaceDocuments, studyDocumentRows],
  );
  useRegisterOmniCatalog(omniCatalog);

  const body = (
    <div className="mt-6">
      <HiveTimelineBody
        hiveId={props.hiveId}
        staffDisplayName={props.staffDisplayName}
        staffView={props.staffView}
        viewerIsClient={props.viewerIsClient}
        studyAvailability={props.studyAvailability}
        studyLoadError={props.studyLoadError}
        timeline={props.timeline}
        timelineReport={props.timelineReport}
        initialPreparation={props.initialPreparation}
      />
    </div>
  );

  return (
    <div className="w-full max-w-col-read pb-24" data-testid="hive-timeline-panel">
      <HiveSectionTitle
        section="timeline"
        meta="Dated events from the documents. Each row opens its source page."
        action={
          <>
            {props.staffView && !props.viewerIsClient ? (
              <Link
                href={`${hiveTablesPath(props.hiveId)}/new?describe=${encodeURIComponent("One row per dated event: date, event, what happened, document")}`}
                className={WORKSPACE_SECONDARY}
                data-testid="timeline-export-table"
              >
                Export as a table
              </Link>
            ) : null}
            <SectionAskButton />
          </>
        }
      />
      {evidence ? (
        <EvidenceViewerProvider
          hiveId={props.hiveId}
          labels={evidence.labels}
          chipLabels={evidence.chipLabels}
          pageCountFor={evidence.pageCountFor}
          citationContexts={evidence.citationContexts}
        >
          {body}
        </EvidenceViewerProvider>
      ) : (
        body
      )}
    </div>
  );
}