"use client";

import {
  buildDocumentsLibraryRows,
  type CanonicalStudy,
  type CoverageGap,
  formatStudyRevisionAcceptanceDetail,
  type FindingsOpenItem,
  type FindingsTopic,
  type GetStudyPreparationResponse,
  type HiveBoardChecklistItem,
  type SourceDocument,
  type StudyView,
  type StudyViewReferencedDocument,
  type StudyViewSources,
  type UploadQuota,
} from "@hiveforyou/contracts";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { QUIET_LINK_CLASS, SECONDARY_BUTTON_CLASS, WORKSPACE_PRIMARY, WORKSPACE_SECONDARY } from "@/components/button-classes";
import { buildHiveEvidenceViewerModel } from "@/components/study/hive-evidence-model";
import { EvidenceViewerProvider } from "@/components/study/EvidenceViewer";
import { shortDocumentLabels, shortTypeChipLabels } from "@/components/study/SourceChip";
import { TabEmptyState } from "@/components/tab-empty-state";
import { ReadingProgress } from "@/components/hives/reading-progress";
import { readingProgressFromEligibility } from "@/components/hives/reading-progress-model";
import { Button } from "@/components/ui/Button";
import { WarningIcon } from "@/components/ui/status-marks";
import { EMPTY_OMNI_CATALOG, useRegisterOmniCatalog } from "@/components/ui/omni-catalog";
import { HiveSectionTitle } from "@/components/workspace/HiveSectionTitle";
import { SectionPrimary } from "@/components/workspace/phone-primary";
import { useUiAudience } from "@/components/workspace/workspace-context";
import { hiveReportsPath, hiveStudyPath } from "@/lib/hive-routes";
import { studyAvailability } from "@/lib/hives/study-availability";
import {
  mergeOmniCatalog,
  omniDocumentsFromLibraryRows,
  omniOpenItemsFromChecklist,
} from "@/lib/omni-catalog-build";
import { HiveClientError } from "@/lib/hives-client";
import { fetchSourceDocuments, fetchUploadQuota } from "@/lib/source-documents-client";

import {
  DocumentsSourceLibrary,
  libraryEvidenceCoverageLines,
} from "./DocumentsSourceLibrary";
import { buildDocumentsLibraryReadMetrics } from "./documents-library-metrics";
import { DocumentsStillToCome } from "./DocumentsStillToCome";
import { AnalyzeModal } from "./AnalyzeModal";
import { CanonicalStudyNotice } from "./CanonicalStudyNotice";
import { analyzeHint, rebuildHint } from "./study-preparation-progress";
import { AddFilesButton } from "./SourceFilePicker";
import { SelectedFileList } from "./SourceFilePicker";
import {
  MAX_FILES_PER_BATCH,
  toSelectedSourceFiles,
  uploadSelectedSourceFiles,
  type SelectedSourceFile,
} from "./source-file-upload";
import { useStudyPreparation } from "./useStudyPreparation";

type LoadError = { message: string; correlationId: string | null };

type DocumentsPanelProps = {
  hiveId: string;
  initialDocuments: SourceDocument[];
  initialError?: LoadError | null;
  onNavigateToReports?: () => void;
  documentMeta?: Readonly<Record<string, import("@/components/study/study-summary").StudyDocumentMeta>>;
  studyView?: StudyView | null;
  sources?: StudyViewSources | null;
  canonicalStudy?: CanonicalStudy | null;
  referencedDocuments?: readonly StudyViewReferencedDocument[];
  coverageGaps?: readonly CoverageGap[];
  checklist?: readonly HiveBoardChecklistItem[];
  openItems?: readonly FindingsOpenItem[];
  topics?: readonly FindingsTopic[];
  initialPreparation?: GetStudyPreparationResponse;
  /** Owner and staff see the legacy-study notice. Clients keep the documents page sentence. */
  showLegacyRebuild?: boolean;
  /** Authenticated Hive owner. Kept so the page can still pass it. */
  viewerIsOwner?: boolean;
  /** Plain line when the accepted study can be rebuilt. */
  rebuildReasonLine?: string;
  /** Fixture view. Skips quota and preparation requests so a gallery page needs no session. */
  offline?: boolean;
  initialQuota?: UploadQuota | null;
  /** First name for "Remind <name>". The page does not load a separate uploader name. */
  clientFirstName?: string | null;
};

function toLoadError(error: unknown, fallback: string): LoadError {
  return error instanceof HiveClientError
    ? { message: error.message, correlationId: error.correlationId || null }
    : { message: fallback, correlationId: null };
}

export function DocumentsPanel({
  hiveId,
  initialDocuments,
  initialError = null,
  onNavigateToReports,
  documentMeta = {},
  studyView = null,
  sources = null,
  canonicalStudy = null,
  referencedDocuments: _referencedDocuments = [],
  coverageGaps = [],
  checklist = [],
  openItems = [],
  topics = [],
  initialPreparation,
  showLegacyRebuild = false,
  rebuildReasonLine = "",
  offline = false,
  initialQuota = null,
  clientFirstName = null,
}: DocumentsPanelProps) {
  const audience = useUiAudience();
  const router = useRouter();
  const [documents, setDocuments] = useState(initialDocuments);
  const [loadError, setLoadError] = useState<LoadError | null>(initialError);
  const [quota, setQuota] = useState<UploadQuota | null>(initialQuota);
  const [batch, setBatch] = useState<SelectedSourceFile[]>([]);
  const [busy, setBusy] = useState(false);

  const navigateToReports = useCallback(() => {
    if (onNavigateToReports) {
      onNavigateToReports();
      return;
    }
    router.push(hiveReportsPath(hiveId));
  }, [hiveId, onNavigateToReports, router]);

  const refresh = useCallback(async () => {
    try {
      const [list, quotaResponse] = await Promise.all([fetchSourceDocuments(hiveId), fetchUploadQuota()]);
      setDocuments(list.sourceDocuments);
      setQuota(quotaResponse.quota);
      setLoadError(null);
    } catch (error) {
      setLoadError(toLoadError(error, "Could not load your documents."));
    }
  }, [hiveId]);

  useEffect(() => {
    if (offline) return;
    void fetchUploadQuota()
      .then((response) => setQuota(response.quota))
      .catch(() => setQuota(null));
  }, [offline]);

  const analysis = useStudyPreparation(hiveId, { onReportsReady: navigateToReports, initialPreparation, skipFetch: offline });
  const refreshAnalysis = analysis.refresh;
  const analysisStatus = analysis.run?.status ?? null;
  useEffect(() => {
    if (offline) return;
    if (analysisStatus) void refresh();
  }, [analysisStatus, offline, refresh]);
  const toRead = analysis.toRead.length;
  const analyzeDisabled = !analysis.availability?.canAnalyze || analysis.starting || busy;
  const acceptedRebuild =
    analysis.run?.preparationMode === "REBUILD" &&
    analysis.run.status === "SUCCEEDED" &&
    analysis.state?.studyRevision?.processingRunId === analysis.run.id
      ? analysis.state.studyRevision
      : null;
  const showRebuild = analysis.state?.studyRevision != null && !analysis.active;
  const olderStudy =
    showLegacyRebuild &&
    studyAvailability({
      revision: analysis.state?.studyRevision ?? null,
      hasCanonicalView: studyView != null && analysis.state?.studyRevision?.format === "canonical-study-1",
      studyLoadError: null,
    }).kind === "older";
  const eligibilityDocuments = analysis.state?.eligibility.documents ?? [];
  const readMetrics = useMemo(
    () => buildDocumentsLibraryReadMetrics(eligibilityDocuments, coverageGaps),
    [eligibilityDocuments, coverageGaps],
  );
  const libraryRows = useMemo(
    () =>
      buildDocumentsLibraryRows({
        documents,
        documentMeta,
        studyView,
        pageCounts: readMetrics.pageCounts,
        verifiedPages: readMetrics.verifiedPages,
        unreadableFirstPage: readMetrics.unreadableFirstPage,
        readingInProgress: analysis.active,
      }),
    [analysis.active, documentMeta, documents, readMetrics, studyView],
  );
  const evidenceModel = useMemo(
    () =>
      buildHiveEvidenceViewerModel({
        view: studyView,
        sources,
        canonicalStudy,
        coverageGaps,
        documentPages: readMetrics.pageCounts,
      }),
    [studyView, sources, canonicalStudy, coverageGaps, readMetrics.pageCounts],
  );

  const pageCountFor = useCallback(
    (id: string) => readMetrics.pageCounts[id] ?? readMetrics.pageCounts[id.toLowerCase()],
    [readMetrics.pageCounts],
  );
  const omniCatalog = useMemo(
    () =>
      mergeOmniCatalog({
        statements: EMPTY_OMNI_CATALOG.statements,
        suggestions: EMPTY_OMNI_CATALOG.suggestions,
        documents: omniDocumentsFromLibraryRows(libraryRows),
        openItems: omniOpenItemsFromChecklist(checklist),
      }),
    [checklist, libraryRows],
  );
  useRegisterOmniCatalog(omniCatalog);

  const chipModel = useMemo(() => {
    const labelled = documents.map((document) => ({
      sourceDocumentId: document.sourceDocumentId,
      typeInPlainWords: documentMeta[document.sourceDocumentId.toLowerCase()]?.typeInPlainWords ?? null,
      date: documentMeta[document.sourceDocumentId.toLowerCase()]?.date ?? null,
    }));
    return {
      labels: evidenceModel?.labels ?? shortDocumentLabels(labelled),
      chipLabels: evidenceModel?.chipLabels ?? shortTypeChipLabels(labelled),
      coverageLines: libraryEvidenceCoverageLines(documents, readMetrics),
    };
  }, [documents, documentMeta, evidenceModel, readMetrics]);

  const addFiles = async (picked: File[]) => {
    const selected = toSelectedSourceFiles(picked).slice(0, MAX_FILES_PER_BATCH);
    setBatch(selected);
    setBusy(true);
    try {
      await uploadSelectedSourceFiles(hiveId, selected, (key, patch) =>
        setBatch((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item))),
      );
      await refresh();
      void refreshAnalysis();
    } finally {
      setBusy(false);
    }
  };

  const remaining = quota?.remaining ?? null;
  const addDisabled = busy || remaining === 0;
  const quotaText =
    remaining === null
      ? "PDF, PNG, JPG or DOCX, up to 25 MB each."
      : remaining === 0
        ? "You've used this month's free uploads. Your allowance resets on the 1st (UTC)."
        : `PDF, PNG, JPG or DOCX, up to 25 MB each. ${remaining} of ${quota?.limit} free uploads left this month.`;

  const acceptedRevisionId = analysis.state?.studyRevision?.id ?? null;
  const reading = readingProgressFromEligibility(analysis.state?.eligibility);
  const unreadPageCount = (analysis.run?.coverageGaps ?? []).reduce((sum, gap) => sum + gap.pageNumbers.length, 0);
  const addLabel = audience === "pro" ? "Add documents" : "Add papers";

  const showAnalyze = documents.length > 0 && !analysis.active && !analyzeDisabled;
  const progressControl =
    documents.length > 0 && analysis.active && analysis.awaiting ? (
      <button
        type="button"
        className={SECONDARY_BUTTON_CLASS}
        onClick={(event) => {
          analysis.returnFocusRef.current = event.currentTarget;
          analysis.openModal();
        }}
      >
        {`Pages we could not read (${unreadPageCount})`}
      </button>
    ) : documents.length > 0 && analysis.active ? (
      <button
        type="button"
        className="block max-w-xl text-left"
        data-testid="analysis-progress"
        onClick={(event) => {
          analysis.returnFocusRef.current = event.currentTarget;
          analysis.openModal();
        }}
      >
        {reading ? <ReadingProgress {...reading} /> : <span className="text-[13px] text-ink-2">Reading your documents</span>}
      </button>
    ) : null;
  const rebuildControl = showRebuild ? (
    <span className="flex flex-col items-start gap-1">
      <Link href={hiveStudyPath(hiveId)} className={QUIET_LINK_CLASS} data-testid="documents-open-study">
        Open study
      </Link>
      {rebuildReasonLine ? <span className="text-caption text-ink-3">{rebuildReasonLine}</span> : null}
    </span>
  ) : null;
  const analyzeToolbar = progressControl || rebuildControl ? (
    <>
      {progressControl}
      {rebuildControl}
    </>
  ) : null;

  const openAddPicker = () => {
    const button = document.querySelector<HTMLButtonElement>('[data-documents-add="1"]');
    button?.click();
  };

  const panelBody = (
    <section aria-labelledby="documents-title" className="flex w-full min-w-0 flex-col gap-6">
      <HiveSectionTitle
        section="documents"
        titleId="documents-title"
        action={
          <>
            {showAnalyze ? (
              <button
                type="button"
                className={WORKSPACE_SECONDARY}
                data-testid="analyze-button"
                onClick={(event) => {
                  analysis.returnFocusRef.current = event.currentTarget;
                  analysis.analyze();
                }}
              >
                {analysis.starting ? "Starting…" : "Analyze"}
              </button>
            ) : null}
            <SectionPrimary label={addLabel}>
              <AddFilesButton
                showLabel
                label={addLabel}
                disabled={addDisabled}
                describedBy="documents-quota"
                data-documents-add="1"
                className={WORKSPACE_PRIMARY}
                onAdd={(picked) => void addFiles(picked)}
              />
            </SectionPrimary>
          </>
        }
      />

      {documents.length === 0 && !loadError ? (
        <TabEmptyState
          kind="documents"
          audience={audience}
          testId="documents-empty-state"
          action={<></>}
        />
      ) : null}

      <p id="documents-quota" className="m-0 max-w-col-read text-meta text-ink-3" aria-live="polite">
        {quotaText}
      </p>

      <SelectedFileList
        files={batch}
        label="Uploading documents"
        busy={busy}
        onRemove={(key) => setBatch((current) => current.filter((item) => item.key !== key))}
      />

      {olderStudy ? (
        <div className="flex flex-col items-start gap-3" data-testid="study-dependent-older">
          <CanonicalStudyNotice />
          {analysis.rebuildAvailability ? (
            <p id="documents-legacy-rebuild-hint" className="m-0 max-w-prose text-meta text-ink-2" data-testid="rebuild-eligibility">
              {rebuildHint(analysis.rebuildAvailability)}
            </p>
          ) : null}
          <Link href={hiveStudyPath(hiveId)} className={QUIET_LINK_CLASS} data-testid="documents-legacy-rebuild">
            Open study
          </Link>
        </div>
      ) : null}

      {acceptedRebuild ? (
        <div role="status" data-testid="rebuild-study-status" className="flex flex-col gap-1 text-meta text-ink">
          <p className="m-0 font-medium">Your papers were checked.</p>
          {audience === "pro" ? (
            <p className="m-0 text-ink-2">{formatStudyRevisionAcceptanceDetail(acceptedRebuild)}</p>
          ) : null}
          <Link href={hiveStudyPath(hiveId)} className={QUIET_LINK_CLASS} data-testid="rebuild-study-link">
            Open what we found
          </Link>
        </div>
      ) : null}

      {analysis.startError && !analysis.modalMode ? (
        <div role="alert" className="flex flex-col gap-1 text-meta text-error-fg" data-testid="rebuild-start-error">
          <span className="flex items-start gap-1.5">
            <WarningIcon className="mt-0.5" />
            <span>{analysis.startError.message}</span>
          </span>
          {analysis.startError.correlationId ? (
            <span className="block font-mono text-meta text-ink-3">Support reference: {analysis.startError.correlationId}</span>
          ) : null}
        </div>
      ) : null}

      {loadError ? (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="m-0 text-body text-ink">{loadError.message}</p>
          {loadError.correlationId ? (
            <p className="m-0 font-mono text-meta text-ink-3">Support reference: {loadError.correlationId}</p>
          ) : null}
          <Button variant="secondary" type="button" onClick={() => void refresh()}>
            Try again
          </Button>
        </div>
      ) : null}

      {documents.length > 0 ? (
        <>
          <DocumentsSourceLibrary
            documents={documents}
            documentMeta={documentMeta}
            studyView={studyView}
            metrics={readMetrics}
            readingInProgress={analysis.active}
            audience={audience}
            onAddClearerCopy={openAddPicker}
            toolbar={analyzeToolbar}
          />
          <DocumentsStillToCome
            hiveId={hiveId}
            checklist={checklist}
            openItems={openItems}
            sources={sources}
            documents={documents}
            acceptedStudyRevisionId={acceptedRevisionId}
            onDocumentsChange={setDocuments}
            onAddFiles={openAddPicker}
            clientFirstName={clientFirstName}
          />
          <p id="documents-read-hint" className="m-0 max-w-col-read text-meta text-ink-2" aria-live="polite">
            {analysis.active && toRead > 0
              ? "Reading your documents. This usually takes a few minutes."
              : toRead > 0
                ? `${toRead} document${toRead === 1 ? " isn't" : "s aren't"} read yet. Analyze reads ${toRead === 1 ? "it" : "them"} first.`
                : "Every added document has been read."}
            {analysis.availability ? (
              <span id="documents-analyze-hint" className="block">
                {analyzeHint(analysis.availability)}
              </span>
            ) : null}
            {showRebuild && analysis.rebuildAvailability ? (
              <span id="documents-rebuild-hint" className="block">
                {rebuildHint(analysis.rebuildAvailability)}
              </span>
            ) : null}
          </p>
        </>
      ) : null}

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
    </section>
  );

  return (
    <EvidenceViewerProvider
      hiveId={hiveId}
      labels={chipModel.labels}
      chipLabels={chipModel.chipLabels}
      pageCountFor={pageCountFor}
      citationContexts={evidenceModel?.citationContexts}
      readCoverageLines={chipModel.coverageLines}
      view={studyView}
      sources={sources}
      canonicalStudy={canonicalStudy}
      openItems={openItems}
      topics={topics}
      coverageGaps={coverageGaps}
    >
      {panelBody}
    </EvidenceViewerProvider>
  );
}
