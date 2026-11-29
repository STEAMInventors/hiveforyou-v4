"use client";

import type {
  CanonicalStudy,
  CoverageGap,
  GetStudyPreparationResponse,
  StudyRebuildReason,
  StudyRevisionFormat,
  StudyView as StudyViewData,
  StudyViewReferencedDocument,
  StudyViewSources,
} from "@hiveforyou/contracts";
import { isActiveProcessingRunStatus, studyRebuildReasonLine } from "@hiveforyou/contracts";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import { SECONDARY_BUTTON_CLASS } from "@/components/button-classes";
import { AnalyzeModal } from "@/components/hives/AnalyzeModal";
import { DOCUMENT_READ_POLL_INTERVAL_MS } from "@/components/hives/document-read-progress";
import { preparationCopy } from "@/components/hives/study-preparation-progress";
import { useStudyPreparation } from "@/components/hives/useStudyPreparation";

import { HiveMissingDocumentsChrome } from "./HiveMissingDocumentsChrome";
import type { StudyWorkspaceSurface } from "./study-surface";
import { StudyView } from "./StudyView";

type StudyTabPanelProps = {
  hiveId: string;
  revisionFormat: StudyRevisionFormat;
  view: StudyViewData;
  sources: StudyViewSources | null;
  revisionNumber: number;
  coverageGaps?: readonly CoverageGap[];
  documentPages?: Readonly<Record<string, number>>;
  initialPreparation?: GetStudyPreparationResponse;
  canonicalStudy?: CanonicalStudy | null;
  referencedDocuments?: readonly StudyViewReferencedDocument[];
  workspaceSurface?: StudyWorkspaceSurface;
  /** Authenticated Hive owner. Kept for the page; rebuild no longer branches on it. */
  viewerIsOwner?: boolean;
  /** Reasons already stored on the accepted revision and the hive's current documents. */
  rebuildReasons?: readonly StudyRebuildReason[];
  documentChangeCount?: number;
};

/**
 * Study tab: canonical study layout with Rebuild study beside the revision line and durable
 * preparation progress in the same modal as Documents.
 */
export function StudyTabPanel({
  hiveId,
  revisionFormat,
  view,
  sources,
  revisionNumber,
  coverageGaps,
  documentPages,
  initialPreparation,
  canonicalStudy = null,
  referencedDocuments = [],
  workspaceSurface,
  rebuildReasons = [],
  documentChangeCount = 0,
}: StudyTabPanelProps) {
  const router = useRouter();
  const analysis = useStudyPreparation(hiveId, { initialPreparation });
  const lastRefreshedRevision = useRef<number | null>(null);

  const acceptedStudyRevisionId = analysis.state?.studyRevision?.id ?? null;
  const acceptedStudyRevisionAcceptedAt = analysis.state?.studyRevision?.createdAt ?? null;
  const hasAcceptedStudy = revisionNumber > 0;
  const reasonLine = studyRebuildReasonLine(rebuildReasons, documentChangeCount);
  const showRebuild = hasAcceptedStudy && rebuildReasons.length > 0 && !analysis.starting && !analysis.active;
  const progressLine = analysis.starting || analysis.active ? preparationCopy(analysis.run, analysis.state?.studyRevision).title : "";

  useEffect(() => {
    const run = analysis.run;
    const runActive = !!run && isActiveProcessingRunStatus(run.status);
    if (!runActive) return;
    const timer = setInterval(() => router.refresh(), DOCUMENT_READ_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [analysis.run, router]);

  useEffect(() => {
    const revision = analysis.state?.studyRevision;
    if (
      analysis.run?.preparationMode === "REBUILD" &&
      analysis.run.status === "SUCCEEDED" &&
      revision &&
      revision.processingRunId === analysis.run.id &&
      lastRefreshedRevision.current !== revision.revisionNumber
    ) {
      lastRefreshedRevision.current = revision.revisionNumber;
      router.refresh();
    }
  }, [analysis.run, analysis.state?.studyRevision, router]);

  const revisionActions = hasAcceptedStudy ? (
    <div className="flex min-w-[12rem] flex-col items-stretch gap-1.5 sm:items-end">
      {progressLine ? (
        <p className="m-0 max-w-xs text-caption text-ink-3 sm:text-end" data-testid="study-tab-rebuild-progress">
          {progressLine}
        </p>
      ) : showRebuild ? (
        <button
          type="button"
          className={SECONDARY_BUTTON_CLASS}
          data-testid="study-tab-rebuild-button"
          aria-describedby="study-tab-rebuild-hint"
          onClick={(event) => {
            analysis.returnFocusRef.current = event.currentTarget;
            analysis.rebuild();
          }}
        >
          Rebuild study
        </button>
      ) : null}
      <p id="study-tab-rebuild-hint" className="m-0 max-w-xs text-caption text-ink-3 sm:text-end" data-testid="study-tab-rebuild-line">
        {progressLine ? null : reasonLine}
      </p>
    </div>
  ) : null;

  return (
    <>
      <HiveMissingDocumentsChrome
        hiveId={hiveId}
        canonicalStudy={canonicalStudy}
        referencedDocuments={referencedDocuments}
        acceptedStudyRevisionId={acceptedStudyRevisionId}
        acceptedStudyRevisionAcceptedAt={acceptedStudyRevisionAcceptedAt}
        fetchDocuments
      />
      <StudyView
        hiveId={hiveId}
        revisionFormat={revisionFormat}
        view={view}
        sources={sources}
        revisionNumber={revisionNumber}
        coverageGaps={coverageGaps}
        documentPages={documentPages}
        revisionActions={revisionActions}
        workspaceSurface={workspaceSurface}
      />
      <AnalyzeModal
        hiveId={hiveId}
        mode={analysis.modalMode}
        action={analysis.action}
        run={analysis.run}
        studyRevision={analysis.state?.studyRevision ?? null}
        reportRuns={analysis.reportRuns}
        eligibility={analysis.state?.eligibility ?? null}
        pollState={analysis.pollState}
        starting={analysis.starting}
        startError={analysis.startError}
        returnFocusRef={analysis.returnFocusRef}
        onClose={analysis.closeModal}
        onConfirm={analysis.confirmCoverage}
        onAcknowledge={() => void analysis.acknowledge()}
        onRetry={analysis.retry}
      />
    </>
  );
}
