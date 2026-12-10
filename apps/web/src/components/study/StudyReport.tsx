"use client";

import {
  DOCUMENT_REQUEST_LIST_COMPONENT,
  documentRequestListHasContent,
  type CanonicalStudy,
  type CoverageGap,
  type ReportAudience,
  StudyView,
  StudyViewBlockName,
  StudyViewRow,
  StudyViewSourceRef,
  StudyViewSources,
} from "@hiveforyou/contracts";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";

import { formatAcceptedDate } from "@/components/home/home-model";
import { hiveDocumentsPath } from "@/lib/hive-routes";
import { itemMatchesShowFilter } from "@/lib/missing-show-filter";

import { ComparisonCard } from "./ComparisonCard";
import { MissingStudyItems } from "./MissingStudyItems";
import { HiveMark } from "./HiveMark";
import { DocumentsTable } from "./DocumentsTable";
import { EstablishTable } from "./EstablishTable";
import { buildCitationContextMap } from "./citation-context";
import { EvidenceViewerProvider } from "./EvidenceViewer";
import { InferenceLabel } from "./InferenceLabel";
import { DocumentRequestList } from "./DocumentRequestList";
import { groupMissing, MissingList, missingCount } from "./MissingList";
import { studyDocumentRequestCount } from "./study-summary";
import { ReadProblemNotice, readProblemsFromCoverage } from "./ReadProblemNotice";
import { ReportFooter } from "./ReportFooter";
import { ReportPrintFooter, ReportPrintHeader } from "./ReportPrintChrome";
import { printReport } from "./print-report";
import { reportGridClass, REPORT_HEADING, REPORT_PROSE, REPORT_SECTION, REPORT_STACK, ReportSentence, type ReportGridAlign } from "./report-layout";
import { abbreviationRows, glossaryOnlySection, sectionShowsInParentReport, shortContentsLabel, showYouAsked } from "./parent-report";
import { ParentPackLead, WordsToKnow } from "./parent-report-ui";
import { StatusDot, type StatusDotState } from "@/components/ui/StatusDot";
import { SectionPrimary } from "@/components/workspace/phone-primary";
import { useUiAudience } from "@/components/workspace/workspace-context";
import { PARENT_OVERVIEW_ACTIONS } from "@/lib/parent-overview";
import { readerName } from "@/lib/ui-words";
import { PackReportSections } from "./PackReportSections";
import { isGenericPaperName, paperChipNames } from "./document-labels";
import { BasisChips, type ChipRef, GeneralAdviceChip, JudgmentLabel, SourceChips, SourceChipsCapped } from "./SourceChip";
import { ShowSourcesProvider, useShowSourcesPreference } from "./show-sources";
import { missingItemStateForConflict } from "./missing-item-state";
import type { StudyWorkspaceSurface } from "./study-surface";
import { countStates, spineRowState, StateBar } from "./StateBar";
import { STUDY_SECTION_IDS, studyStateTargets } from "./study-summary";
import { formatDocumentDate, rowChips, selectUpcoming, Timeline } from "./Timeline";

export type StudyReportHeader =
  | {
      readonly kind: "report";
      readonly audience: ReportAudience;
      readonly fallbackTitle: string;
      readonly revisionNumber: number;
      readonly writtenAt: string;
      /** Hive's current accepted revision; when equal to `revisionNumber`, in-card StateBar is hidden. */
      readonly currentRevisionNumber?: number | null;
    }
  | { readonly kind: "study"; readonly revisionNumber: number | null };

type StudyReportProps = {
  hiveId: string;
  view: StudyView;
  sources: StudyViewSources | null;
  header: StudyReportHeader;
  coverageGaps?: readonly CoverageGap[];
  /** Physical page count per document id, when known. */
  documentPages?: Readonly<Record<string, number>>;
  /** Audience switch and "Generate again", shown at the top of the header card. */
  controls?: ReactNode;
  /** Run progress or errors, shown inside the header card. */
  status?: ReactNode;
  /** Secondary actions beside the revision line (e.g. Rebuild study on the Study tab). */
  revisionActions?: ReactNode;
  /** Off when the page header already shows this study's state bar. */
  showStateBar?: boolean;
  /** D18 split study pages; hides the in-report title and "In this report" rail. */
  workspaceSurface?: StudyWorkspaceSurface;
  /** Accepted canonical study for merging document type labels into chips when a stored view omits them. */
  canonicalStudy?: CanonicalStudy | null;
  /** Report tab paper: no nested bordered cards (DESIGN report paper). */
  flatInPaper?: boolean;
  /** Hive workspace is left-aligned. Examples stay centred. */
  align?: ReportGridAlign;
  /** Documents already loaded for the hive, when the study itself does not carry a count. */
  hiveDocumentCount?: number | null;
  /** Shown in the report bar as "Report · name". */
  hiveName?: string | null;
  /** Pack words, when the saved view was written before it stored them. */
  glossary?: readonly import("@hiveforyou/contracts").StudyViewGlossaryEntry[];
};

const SECTION_IDS = STUDY_SECTION_IDS;

const DETAIL_SECTION_IDS: ReadonlySet<string> = new Set([SECTION_IDS.establish, SECTION_IDS.timeline, SECTION_IDS.documents]);

const CARD = "report-card flex flex-col rounded-[20px] bg-paper p-5 shadow-paper sm:p-7";
const SECTION_HEADING = "m-0 font-brand text-section font-semibold text-ink";

const writtenFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

/** The first sentence of the owner's intent, sentence case, at most 120 characters. */
export function titleFromIntent(intent: string | undefined): string | null {
  const text = intent?.replace(/\s+/g, " ").trim() ?? "";
  if (text === "") return null;
  const first = text.split(/(?<=[.?!])\s/)[0] ?? text;
  const short = first.length <= 120 ? first : `${first.slice(0, first.lastIndexOf(" ", 117) > 60 ? first.lastIndexOf(" ", 117) : 117)}…`;
  return short.charAt(0).toUpperCase() + short.slice(1);
}

function positiveCount(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

/** Documents the study used, then a count the page already loaded. Never zero. */
function reportDocumentCount(input: {
  canonicalDocuments: number | null;
  studyDocuments: number;
  loadedPages: number;
  hiveDocuments: number | null;
}): number | null {
  return (
    positiveCount(input.canonicalDocuments) ??
    positiveCount(input.studyDocuments) ??
    positiveCount(input.loadedPages) ??
    positiveCount(input.hiveDocuments)
  );
}

const refChip = (factId: string, ref: StudyViewSourceRef): ChipRef => ({
  sourceDocumentId: ref.sourceDocumentId,
  pageNumber: ref.pageNumber,
  quote: ref.quote,
  factIds: [factId],
});

const READER_NEEDS_CHIP_CAP = 4;

const ANSWERED_COVERAGE = new Set(["answered", "answerable", "covered"]);
const PARTLY_COVERAGE = new Set(["partly", "partial", "partly answered"]);

/** Stored coverage marks and the canonical statuses, in plain words. Anything else is not answered yet. */
export function readerCoverageStatus(status: string): { label: string; state: StatusDotState } {
  const key = status.trim().toLowerCase().replace(/[_-]+/g, " ");
  if (ANSWERED_COVERAGE.has(key)) return { label: "Answered", state: "checked" };
  if (PARTLY_COVERAGE.has(key)) return { label: "Partly answered", state: "changed" };
  return { label: "Not answered yet", state: "missing" };
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!query) return;
    setReduced(query.matches);
    const onChange = () => setReduced(query.matches);
    query.addEventListener?.("change", onChange);
    return () => query.removeEventListener?.("change", onChange);
  }, []);
  return reduced;
}

/**
 * One layout for both reports and the study view. Every count, label and calculation is made here
 * from the canonical study; the write output contributes only the narrative sections.
 */
export function StudyReport({
  hiveId,
  view,
  sources,
  header,
  coverageGaps = [],
  documentPages,
  controls,
  status,
  revisionActions,
  showStateBar = true,
  canonicalStudy = null,
  workspaceSurface,
  flatInPaper = false,
  align = "center",
  hiveDocumentCount = null,
  glossary,
}: StudyReportProps) {
  const customer = header.kind === "report" && header.audience === "CUSTOMER";
  const viewerAudience = useUiAudience();
  const isReport = header.kind === "report";
  const sourcesPreference = useShowSourcesPreference(isReport ? header.audience : "PRO");
  const [detailsOpen, setDetailsOpen] = useState(!customer);
  const [pendingScroll, setPendingScroll] = useState<string | null>(null);
  const [phoneFocus, setPhoneFocus] = useState<"questions" | "papers" | "other">("other");
  const reducedMotion = usePrefersReducedMotion();
  const detailsId = `study-details-${hiveId}`;

  const pageCountFor = useCallback(
    (id: string) => documentPages?.[id] ?? documentPages?.[id.toLowerCase()],
    [documentPages],
  );

  const model = useMemo(() => {
    const rows = (name: StudyViewBlockName): readonly StudyViewRow[] => view.blocks.find((block) => block.name === name)?.rows ?? [];
    const documents = rows("documents");
    const named = new Map<string, { typeInPlainWords: string | null; fileName: string | null; date: string | null }>();
    const slot = (id: string) => {
      const key = id.toLowerCase();
      const current = named.get(key) ?? { typeInPlainWords: null, fileName: null, date: null };
      named.set(key, current);
      return current;
    };
    const keepType = (value: string | null | undefined) => {
      const text = value?.trim() ?? "";
      return text !== "" && !isGenericPaperName(text) ? text : null;
    };
    for (const row of documents) {
      const item = slot(row.id);
      item.typeInPlainWords = item.typeInPlainWords || keepType(row.typeInPlainWords);
      item.date = item.date || row.date || null;
    }
    if (canonicalStudy && Array.isArray(canonicalStudy.documents)) {
      for (const document of canonicalStudy.documents) {
        const item = slot(document.sourceDocumentId);
        item.typeInPlainWords = item.typeInPlainWords || keepType(document.typeInPlainWords);
      }
    }
    if (sources?.documents) {
      for (const [id, entry] of Object.entries(sources.documents)) {
        const item = slot(id);
        item.typeInPlainWords = item.typeInPlainWords || keepType(entry.typeInPlainWords);
        const file = entry.fileName?.trim() ?? "";
        if (file !== "" && file !== item.typeInPlainWords) item.fileName = item.fileName || file;
      }
    }
    const labels = paperChipNames(
      [...named.entries()].map(([sourceDocumentId, item]) => ({
        sourceDocumentId,
        typeInPlainWords: item.typeInPlainWords,
        fileName: item.fileName,
        date: item.date,
      })),
    );
    const chipLabels = labels;
    const readProblems = readProblemsFromCoverage(coverageGaps, (id) => labels.get(id), pageCountFor);
    const missing = groupMissing([], readProblems, view.spineSource);
    const documentRequestList = view.components?.find((component) => component.name === DOCUMENT_REQUEST_LIST_COMPONENT) ?? null;
    const spine = rows("spine_table");
    const timeline = rows("timeline");
    const conflicts = rows("conflicts");
    const documentDate = new Map(documents.map((row) => [row.id, row.date ?? null]));
    const citationContexts = buildCitationContextMap(view, sources);
    return {
      documents,
      labels,
      chipLabels,
      readProblems,
      missing,
      structuralNote: view.structuralNote?.trim() ? view.structuralNote : null,
      documentRequestList,
      observations: view.documentRequestObservations ?? [],
      spine,
      outsideSpine: rows("outside_spine"),
      timeline,
      conflicts,
      counts: countStates(spine, studyDocumentRequestCount(view)),
      upcoming: selectUpcoming(timeline, documents.map((row) => row.date)),
      needsRows: spine.filter((row) => spineRowState(row) === "needs"),
      documentDate: (id: string) => documentDate.get(id) ?? null,
      unreadableIds: new Set(readProblems.filter((problem) => problem.wholeDocument).map((problem) => problem.sourceDocumentId)),
      citationContexts,
      checklist: rows("checklist"),
      chains: rows("chains"),
      packMeta: view.packMeta ?? null,
      personaCoverageCard: view.personaCoverageCard ?? [],
    };
  }, [view, sources, coverageGaps, pageCountFor, canonicalStudy]);

  const navigate = useCallback(
    (sectionId: string) => {
      if (DETAIL_SECTION_IDS.has(sectionId) && !detailsOpen) setDetailsOpen(true);
      setPendingScroll(sectionId);
    },
    [detailsOpen],
  );

  useEffect(() => {
    if (!pendingScroll) return;
    const target = document.getElementById(pendingScroll);
    if (target) {
      target.scrollIntoView?.({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
      target.focus({ preventScroll: true });
      window.history.replaceState(null, "", `#${pendingScroll}`);
    }
    setPendingScroll(null);
  }, [pendingScroll, reducedMotion]);

  useEffect(() => {
    if (!customer) return;
    const nodes = [...document.querySelectorAll<HTMLElement>("[data-testid='pack-report-section']")];
    if (nodes.length === 0 || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (!visible) return;
        const target = visible.target;
        if (target.querySelector("[data-testid='copy-questions']")) setPhoneFocus("questions");
        else if (target.querySelector("[data-pack-block='gaps']")) setPhoneFocus("papers");
        else setPhoneFocus("other");
      },
      { threshold: [0.35] },
    );
    for (const node of nodes) observer.observe(node);
    return () => observer.disconnect();
  }, [customer, view]);

  const sentenceChips = (factIds: readonly string[]): ChipRef[] =>
    factIds.flatMap((id) => {
      const ref = sources?.facts[id];
      return ref ? [refChip(id, ref)] : [];
    });

  const storedTitle = header.kind === "report" ? header.fallbackTitle.trim() : "";
  const title =
    customer && storedTitle !== ""
      ? storedTitle
      : titleFromIntent(view.intent) ?? (header.kind === "report" ? header.fallbackTitle : "What the documents show");
  const reportGlossary = glossary ?? view.glossary ?? [];
  const shortForms = customer ? abbreviationRows(view.packSections ?? []) : [];
  const askedVisible = isReport ? showYouAsked(title, view.intent, view.packMeta?.packTitle) : Boolean(view.intent);
  const documentCount = reportDocumentCount({
    canonicalDocuments: Array.isArray(canonicalStudy?.documents) ? canonicalStudy.documents.length : null,
    studyDocuments: model.documents.length,
    loadedPages: documentPages ? Object.keys(documentPages).length : 0,
    hiveDocuments: hiveDocumentCount,
  });
  const checkedOn = formatAcceptedDate(header.kind === "report" ? header.writtenAt : "");
  const meta =
    header.kind === "report" ? (
      <span className="inline-flex flex-col gap-1">
        <span className="inline-flex flex-wrap items-center gap-2">
          <HiveMark />
          <span>
            {documentCount != null ? (
              <>
                Based on {documentCount}{" "}
                {customer
                  ? documentCount === 1
                    ? "paper"
                    : "papers"
                  : documentCount === 1
                    ? "document"
                    : "documents"}
                {checkedOn ? ` · checked ${checkedOn}` : ""}
              </>
            ) : checkedOn ? (
              <>Checked {checkedOn}</>
            ) : null}
          </span>
        </span>
        {header.currentRevisionNumber != null && header.revisionNumber !== header.currentRevisionNumber ? (
          <span className="text-caption text-ink-3">As of revision {header.revisionNumber}</span>
        ) : null}
      </span>
    ) : header.revisionNumber !== null ? (
      <span className="inline-flex flex-wrap items-center gap-2">
        <HiveMark />
        <span>From study revision {header.revisionNumber}</span>
      </span>
    ) : null;

  const stateTargets = studyStateTargets(view);

  const glanceRows: { label: string; content: ReactNode }[] = [];
  if (isReport && model.upcoming) {
    const upcoming = model.upcoming;
    glanceRows.push({
      label: "Upcoming in the documents",
      content: (
        <>
          <span className="font-brand font-semibold">{formatDocumentDate(upcoming.date)}</span> · {upcoming.statement}{" "}
          <SourceChips refs={rowChips(upcoming)} />
        </>
      ),
    });
  }
  if (isReport && model.conflicts[0]) {
    const first = model.conflicts[0];
    glanceRows.push({
      label: "Where documents disagree",
      content: (
        <>
          {first.statement} <SourceChips refs={rowChips(first)} />
        </>
      ),
    });
  }
  if (isReport && model.needsRows.length > 0) {
    glanceRows.push({
      label: "Open items",
      content: (
        <>
          <span className="font-semibold">{model.needsRows.length}</span>
          <ul className="m-0 mt-1 flex list-disc flex-col gap-0.5 pl-5 marker:text-ink-3">
            {model.needsRows.map((row) => (
              <li key={row.id}>{row.label}</li>
            ))}
          </ul>
        </>
      ),
    });
  }

  const packSections = isReport && (view.packSections?.length ?? 0) > 0 ? view.packSections! : null;
  const narrative = isReport && !packSections ? view.sections : [];
  const hasEstablish = model.spine.length > 0 || model.outsideSpine.length > 0 || !!model.structuralNote;
  const requestList =
    model.documentRequestList && documentRequestListHasContent(model.documentRequestList) ? model.documentRequestList : null;
  const hasAskSection = requestList !== null || model.missing.unreadable.length > 0 || missingCount(model.missing) > 0;

  const toc: { id: string; label: string }[] = [
    ...(glanceRows.length > 0 && !packSections ? [{ id: SECTION_IDS.glance, label: "At a glance" }] : []),
    ...(packSections
      ? packSections
          .filter((section, index) => {
            if (!customer) return true;
            if (glossaryOnlySection(section)) return false;
            return index === 0 || sectionShowsInParentReport(section);
          })
          .map((section) => ({ id: `pack-section-${section.order}`, label: section.heading }))
      : narrative.map((section, index) => ({ id: `narrative-${index + 1}`, label: section.heading }))),
    ...(customer && (reportGlossary.length > 0 || shortForms.length > 0) ? [{ id: "words-to-know", label: "Words to know" }] : []),
    ...(model.conflicts.length > 0 ? [{ id: SECTION_IDS.disagree, label: "Where the documents disagree" }] : []),
    ...(!customer && hasEstablish ? [{ id: SECTION_IDS.establish, label: "What the documents show" }] : []),
    ...(hasAskSection ? [{ id: SECTION_IDS.missing, label: "Documents we don't have" }] : []),
    ...(customer && hasEstablish ? [{ id: SECTION_IDS.establish, label: "What the documents show" }] : []),
    ...(model.timeline.length > 0 ? [{ id: SECTION_IDS.timeline, label: "What happened when" }] : []),
    ...(model.documents.length > 0 ? [{ id: SECTION_IDS.documents, label: "Your documents" }] : []),
  ];

  const pageGap = flatInPaper ? "gap-0" : customer ? "gap-6" : "gap-4";
  const cardGap = customer ? "gap-5" : "gap-4";
  const sectionShell = (gap: string) => (flatInPaper ? REPORT_SECTION : `${CARD} ${gap}`);
  const sectionGap = "";
  const headingClass = flatInPaper ? REPORT_HEADING : SECTION_HEADING;
  const proseClass = flatInPaper ? REPORT_PROSE : "m-0 max-w-prose text-body text-ink";

  const establishCard = hasEstablish ? (
    <section
      id={SECTION_IDS.establish}
      tabIndex={-1}
      aria-labelledby={`${SECTION_IDS.establish}-h`}
      className={`${sectionShell(cardGap)} ${sectionGap}`}
    >
      <h3 id={`${SECTION_IDS.establish}-h`} className={headingClass}>
        What the documents show
      </h3>
      {model.structuralNote ? <p className={proseClass}>{model.structuralNote}</p> : null}
      {model.spine.length > 0 ? (
        <EstablishTable rows={model.spine} compact={!customer} observations={model.observations} />
      ) : null}
      {model.outsideSpine.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h4 className="m-0 text-small font-semibold text-ink">Also in the documents</h4>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {model.outsideSpine.map((row) => (
              <li key={row.id} className={flatInPaper ? "text-ink" : "max-w-prose text-body text-ink"} data-row-id={row.id}>
                {flatInPaper ? (
                  <ReportSentence text={row.statement ?? ""} chips={<SourceChips refs={rowChips(row)} />} />
                ) : (
                  <>
                    {row.statement} <SourceChips refs={rowChips(row)} />
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  ) : null;

  const timelineCard =
    model.timeline.length > 0 ? (
      <section
        id={SECTION_IDS.timeline}
        tabIndex={-1}
        aria-labelledby={`${SECTION_IDS.timeline}-h`}
        className={`${sectionShell(cardGap)} ${sectionGap}`}
      >
        <h3 id={`${SECTION_IDS.timeline}-h`} className={headingClass}>
          What happened when
        </h3>
        <Timeline rows={model.timeline} upcomingId={model.upcoming?.id ?? null} />
      </section>
    ) : null;

  const documentsCard =
    model.documents.length > 0 ? (
      <section
        id={SECTION_IDS.documents}
        tabIndex={-1}
        aria-labelledby={`${SECTION_IDS.documents}-h`}
        className={`${sectionShell(cardGap)} ${sectionGap}`}
      >
        <h3 id={`${SECTION_IDS.documents}-h`} className={headingClass}>
          Your documents
        </h3>
        <DocumentsTable rows={model.documents} unreadableIds={model.unreadableIds} pageCountFor={pageCountFor} />
      </section>
    ) : null;

  const showFacts = !workspaceSurface || workspaceSurface === "facts";
  const showMissing = !workspaceSurface || workspaceSurface === "missing";
  const showTimeline = !workspaceSurface || workspaceSurface === "timeline";
  const showReview = workspaceSurface === "review";
  const inReview = (state: string | null): boolean => {
    if (state !== "needs" && state !== "changed") return false;
    return itemMatchesShowFilter(state, "needs") || itemMatchesShowFilter(state, "changed");
  };
  const reviewSpine = showReview ? model.spine.filter((row) => inReview(spineRowState(row))) : [];
  const reviewConflicts = showReview
    ? model.conflicts.filter((row) => inReview(missingItemStateForConflict(row)))
    : [];

  return (
    <ShowSourcesProvider show={isReport ? sourcesPreference.show : true}>
    <EvidenceViewerProvider
      hiveId={hiveId}
      labels={model.labels}
      chipLabels={model.chipLabels}
      pageCountFor={pageCountFor}
      citationContexts={model.citationContexts}
    >
      <div
        className={isReport ? "mx-auto grid w-full min-w-0 max-w-[1080px] grid-cols-1 gap-6 min-[1100px]:grid-cols-[minmax(0,1fr)_200px] min-[1100px]:gap-10" : reportGridClass(align)}
        data-testid="study-view"
        data-audience={isReport ? header.audience : "STUDY"}
      >
        {!workspaceSurface && toc.length > 1 ? (
          <label className={`no-print mb-4 flex flex-col gap-1 text-[13px] text-ink-3 ${isReport ? "hidden" : "min-[760px]:hidden"}`}>
            Jump to
            <select
              data-testid="report-jump"
              className="h-11 rounded-control border border-line bg-paper px-3 text-[15px] text-ink"
              defaultValue=""
              aria-label="Jump to"
              onChange={(event) => {
                const id = event.target.value;
                if (id) navigate(id);
              }}
            >
              <option value="">Choose a section</option>
              {toc.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {!workspaceSurface && toc.length > 1 ? (
          isReport ? (
            <nav aria-label="In this report" data-testid="report-index-disclosure" className="no-print mb-4 hidden gap-2 overflow-x-auto min-[760px]:flex min-[1100px]:hidden">
              {toc.map((item) => (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  className="inline-flex h-8 shrink-0 items-center rounded-full border border-line-strong px-3 text-[13.5px] text-ink no-underline"
                  onClick={(event) => {
                    event.preventDefault();
                    navigate(item.id);
                  }}
                >
                  {shortContentsLabel(item.label)}
                </a>
              ))}
            </nav>
          ) : (
          <details className="no-print mb-4 hidden min-[760px]:block min-[1024px]:hidden" data-testid="report-index-disclosure">
            <summary className="cursor-pointer text-caption font-semibold text-ink-3">In this report</summary>
            <nav aria-label="In this report" className="mt-2">
              <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                {toc.map((item) => (
                  <li key={item.id}>
                    <a
                      href={`#${item.id}`}
                      className="flex min-h-9 items-center rounded-chip px-2 text-small text-ink-2 no-underline hover:bg-mist hover:text-ink max-sm:min-h-[44px]"
                      onClick={(event) => {
                        event.preventDefault();
                        navigate(item.id);
                      }}
                    >
                      {item.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </details>
          )
        ) : null}
        {!workspaceSurface && toc.length > 1 ? (
          <aside
            className={`no-print hidden self-start ${isReport ? "min-[1100px]:col-start-2 min-[1100px]:row-start-1 min-[1100px]:block min-[1100px]:sticky min-[1100px]:top-16" : "min-[1024px]:col-start-2 min-[1024px]:row-start-1 min-[1024px]:block min-[1024px]:sticky min-[1024px]:top-[88px]"}`}
            aria-label="In this report"
            data-testid="report-index"
          >
            <nav className={flatInPaper ? "flex flex-col gap-3" : `${CARD} gap-3`}>
              <h2 className="m-0 text-caption font-semibold text-ink-3">In this report</h2>
              <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                {toc.map((item) => (
                  <li key={item.id}>
                    <a
                      href={`#${item.id}`}
                      className="flex min-h-9 items-center rounded-chip px-2 text-small text-ink-2 no-underline hover:bg-mist hover:text-ink max-sm:min-h-[44px]"
                      onClick={(event) => {
                        event.preventDefault();
                        navigate(item.id);
                      }}
                    >
                      {item.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>
        ) : null}
        <div className={`flex min-w-0 flex-col lg:col-start-1 lg:row-start-1 ${pageGap}`}>
          {isReport ? <ReportPrintHeader title={title} /> : null}
          {!workspaceSurface ? (
          <header className={flatInPaper ? "mb-2 flex flex-col gap-4" : `${CARD} gap-4`} data-testid="report-header">
            {controls || isReport ? (
              <div className="no-print sticky top-0 z-10 flex flex-col gap-2 border-b border-line bg-paper py-2" data-testid="report-bar">
                {isReport && toc.length > 0 ? (
                  <details className="min-[760px]:hidden">
                    <summary className="inline-flex min-h-11 cursor-pointer list-none items-center rounded-[9px] border border-line-strong px-3 text-[14px]">Jump to</summary>
                    <nav aria-label="Jump to" className="absolute left-0 right-0 z-20 mt-2 max-h-80 overflow-auto border border-line bg-paper p-2 shadow-pop">
                      {toc.map((item) => (
                        <a
                          key={item.id}
                          href={`#${item.id}`}
                          className="flex min-h-11 items-center px-2 text-[15px] text-ink no-underline"
                          onClick={(event) => {
                            event.preventDefault();
                            navigate(item.id);
                          }}
                        >
                          {shortContentsLabel(item.label)}
                        </a>
                      ))}
                    </nav>
                  </details>
                ) : null}
                <div className="flex flex-wrap items-center justify-between gap-3 max-[759px]:flex-col max-[759px]:items-stretch">
                  <div className="flex min-w-0 flex-wrap items-center gap-2 max-[759px]:w-full">{controls}</div>
                  <div className="flex flex-wrap items-center gap-2">
                {isReport ? (
                  <label className="inline-flex min-h-11 items-center gap-2 text-[14px] text-ink">
                    <input
                      type="checkbox"
                      role="switch"
                      className="peer sr-only"
                      checked={sourcesPreference.show}
                      onChange={sourcesPreference.toggle}
                      data-testid="show-sources"
                    />
                    <span aria-hidden className="relative h-5 w-[34px] rounded-full bg-line-strong after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-paper peer-checked:bg-blue-deep peer-checked:after:left-4" />
                    <span className="max-[1099px]:hidden">{customer ? "Show where it says this" : "Show sources"}</span>
                    <span className="min-[1100px]:hidden">Sources</span>
                  </label>
                ) : null}
                {isReport ? (
                  <button
                    type="button"
                    className="inline-flex h-9 items-center gap-1.5 rounded-[9px] border border-line-strong bg-paper px-3.5 text-[14px] font-semibold text-ink max-[759px]:hidden"
                    aria-label="Print or save as PDF"
                    data-testid="print-report"
                    onClick={printReport}
                  >
                    <span className="max-[1099px]:hidden">Print or save as PDF</span>
                    <span className="hidden min-[760px]:inline min-[1100px]:hidden" aria-hidden="true">Print</span>
                  </button>
                ) : null}
                  </div>
                </div>
              </div>
            ) : null}
            <div className="flex flex-col gap-1.5">
              <h2 className="m-0 font-brand text-title font-semibold text-ink">{title}</h2>
              {view.writtenFor ? (
                <p className="m-0 text-small text-ink-3" data-testid="written-for">
                  Written for: {view.writtenFor}
                </p>
              ) : null}
              {isReport && !customer && model.packMeta ? (
                <p className="m-0 text-small text-ink-3" data-testid="pack-reviewed-with">
                  Reviewed with: {model.packMeta.packTitle} (v{model.packMeta.packEdition ?? model.packMeta.packVersion})
                </p>
              ) : null}
              {meta || revisionActions ? (
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  {meta ? <p className="m-0 text-small text-ink-3">{meta}</p> : null}
                  {revisionActions}
                </div>
              ) : null}
            </div>
            {view.intent && askedVisible ? (
              <p className={flatInPaper ? REPORT_PROSE : "m-0 max-w-prose text-body text-ink-2"}>
                <span className="font-medium text-ink">You asked:</span>{" "}
                <span className="font-quote italic">{view.intent}</span>
              </p>
            ) : null}
            {showStateBar && !(header.kind === "report" && header.currentRevisionNumber === header.revisionNumber) ? (
              <StateBar counts={model.counts} targets={stateTargets} onNavigate={navigate} />
            ) : null}
            {status}
          </header>
          ) : revisionActions ? (
            <div className="flex justify-end">{revisionActions}</div>
          ) : null}

          {showFacts ? <ReadProblemNotice problems={model.readProblems} documentsHref={hiveDocumentsPath(hiveId)} /> : null}

          {!isReport && !showReview && viewerAudience === "pro" && model.personaCoverageCard.length > 0 ? (
            <section className={`${sectionShell(cardGap)} ${sectionGap}`} data-testid="persona-coverage-card">
              <h3 className={SECTION_HEADING}>What each reader needs</h3>
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {model.personaCoverageCard.map((row) => {
                  const status = readerCoverageStatus(row.status);
                  return (
                    <li key={`${row.audience}-${row.questionId}`} className="flex flex-col gap-1 border-b border-line pb-2 last:border-0">
                      <span className="text-caption text-ink-3">{readerName(row.audience)}</span>
                      <span className="text-[15px] leading-[1.45] text-ink">{row.questionText}</span>
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusDot
                          state={status.state}
                          label={status.label}
                          audience={status.state === "missing" ? "parent" : "pro"}
                        />
                        {row.values.length > 0 ? (
                          <SourceChipsCapped
                            refs={row.values.map((v) => refChip(v.factId, v.sourceRef))}
                            maxVisible={READER_NEEDS_CHIP_CAP}
                          />
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {!isReport && !showReview && model.checklist.length > 0 ? (
            <section className={`${sectionShell(cardGap)} ${sectionGap}`} data-testid="pack-checklist">
              <h3 className={SECTION_HEADING}>Checklist</h3>
              <EstablishTable
                rows={model.checklist.map((row) => ({
                  ...row,
                  label: row.statement ?? row.id,
                }))}
                compact={false}
                observations={[]}
                statusMode="checklist"
              />
            </section>
          ) : null}

          {showFacts && glanceRows.length > 0 && !(customer && packSections) ? (
            <section
              id={SECTION_IDS.glance}
              tabIndex={-1}
              aria-labelledby={`${SECTION_IDS.glance}-h`}
              className={`${sectionShell(cardGap)} ${sectionGap}`}
            >
              <h3 id={`${SECTION_IDS.glance}-h`} className={headingClass}>
                At a glance
              </h3>
              <dl className="m-0 grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-[180px_minmax(0,1fr)]">
                {glanceRows.map((row) => (
                  <div key={row.label} className="contents">
                    <dt className="text-small text-ink-3">{row.label}</dt>
                    <dd className={flatInPaper ? `${REPORT_PROSE} max-sm:-mt-3` : "m-0 max-w-prose text-body text-ink max-sm:-mt-3"}>{row.content}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}

          {showFacts && customer && packSections ? (
            <ParentPackLead sections={packSections} glossary={reportGlossary} sentenceChips={sentenceChips} navigate={navigate} />
          ) : null}

          {showFacts && packSections ? (
            <PackReportSections
              sections={packSections}
              customer={customer}
              flat={flatInPaper || Boolean(customer)}
              parentLayout={Boolean(customer)}
              glossary={customer ? reportGlossary : undefined}
              sentenceChips={sentenceChips}
              documentDate={model.documentDate}
              unreadableIds={model.unreadableIds}
              pageCountFor={pageCountFor}
            />
          ) : null}

          {showFacts && customer && (reportGlossary.length > 0 || shortForms.length > 0) ? (
            <WordsToKnow entries={reportGlossary} packTitle={view.packMeta?.packTitle} sections={packSections ?? []} abbreviations={shortForms} />
          ) : null}

          {showFacts && !packSections
            ? narrative.map((section, sectionIndex) => (
            <section
              key={`narrative-${sectionIndex + 1}`}
              id={`narrative-${sectionIndex + 1}`}
              tabIndex={-1}
              className={`${sectionShell(customer ? "gap-4" : "gap-3")} ${sectionGap}`}
              data-testid="study-view-section"
            >
              <h3 className={headingClass}>{section.heading}</h3>
              <div className={flatInPaper ? REPORT_STACK : "flex flex-col gap-3"}>
              {section.paragraphs.map((paragraph, paragraphIndex) => {
                const shown = paragraph.sentences.filter(
                  (sentence) =>
                    sentence.kind === "framing" ||
                    sentence.kind === "general" ||
                    sentence.kind === "judgment" ||
                    sentenceChips(sentence.factIds).length > 0,
                );
                if (shown.length === 0) return null;
                const chips = shown.flatMap((sentence) => sentenceChips(sentence.factIds));
                const general = shown.some((sentence) => sentence.kind === "general");
                return (
                <p key={paragraphIndex} className={proseClass} data-testid="report-paragraph">
                  {shown.map((sentence, sentenceIndex) => (
                    <span key={sentenceIndex} data-testid="study-sentence">
                      {sentence.kind === "judgment" ? <JudgmentLabel customer={customer} /> : <InferenceLabel />}
                      {flatInPaper ? (
                        <>
                          <ReportSentence text={sentence.text} />{" "}
                        </>
                      ) : (
                        <>{sentence.text} </>
                      )}
                      {sentence.kind === "judgment" && sentence.basis ? <BasisChips basis={sentence.basis} /> : null}
                    </span>
                  ))}
                  {chips.length > 0 ? <> <SourceChips refs={chips} /></> : null}
                  {general ? <GeneralAdviceChip /> : null}
                </p>
                );
              })}
              </div>
            </section>
          ))
            : null}

          {showMissing && !packSections && model.conflicts.length > 0 && workspaceSurface !== "missing" ? (
            <section id={SECTION_IDS.disagree} tabIndex={-1} aria-labelledby={`${SECTION_IDS.disagree}-h`} className={`flex flex-col pt-10 ${cardGap}`}>
              <h3 id={`${SECTION_IDS.disagree}-h`} className={headingClass}>
                Where the documents disagree
              </h3>
              {model.conflicts.map((row) => (
                <ComparisonCard key={row.id} row={row} documentDate={model.documentDate} flat={flatInPaper} />
              ))}
            </section>
          ) : null}

          {showFacts && !packSections && !customer ? establishCard : null}

          {showMissing && !packSections && workspaceSurface === "missing" ? (
            <MissingStudyItems
              conflicts={model.conflicts}
              missing={model.missing}
              documentRequestList={requestList}
              documentDate={model.documentDate}
            />
          ) : null}

          {showMissing && !packSections && workspaceSurface !== "missing" && hasAskSection ? (
            <section
              id={SECTION_IDS.missing}
              tabIndex={-1}
              aria-labelledby={`${SECTION_IDS.missing}-h`}
              className={`${sectionShell(cardGap)} ${sectionGap}`}
            >
              <h3 id={`${SECTION_IDS.missing}-h`} className={headingClass}>
                Documents we don&apos;t have
              </h3>
              {requestList ? (
                <DocumentRequestList component={requestList} customer={customer} sentenceChips={sentenceChips} />
              ) : null}
              {model.missing.unreadable.length > 0 ? <MissingList groups={{ unreadable: model.missing.unreadable, referenced: [], expected: [] }} /> : null}
            </section>
          ) : null}

          {showFacts && !packSections && customer ? (
            establishCard || timelineCard || documentsCard ? (
              <>
                <button
                  type="button"
                  aria-expanded={detailsOpen}
                  aria-controls={detailsId}
                  onClick={() => setDetailsOpen((open) => !open)}
                  className={
                    flatInPaper
                      ? "no-print inline-flex min-h-11 w-full items-center justify-start px-0 text-body font-semibold text-blue-deep hover:underline"
                      : "no-print inline-flex min-h-12 w-full items-center justify-center rounded-control border border-line bg-paper px-4 text-body font-medium text-ink hover:bg-mist"
                  }
                  data-testid="see-details"
                >
                  {detailsOpen ? "Hide the details" : "See the details"}
                </button>
                <div id={detailsId} hidden={!detailsOpen} className={`${detailsOpen ? "flex" : "hidden"} flex-col ${pageGap}`}>
                  {establishCard}
                  {timelineCard}
                  {documentsCard}
                </div>
              </>
            ) : null
          ) : !packSections && !customer ? (
            <>
              {showTimeline ? timelineCard : null}
              {showFacts ? documentsCard : null}
            </>
          ) : null}

          {showReview ? (
            reviewSpine.length === 0 && reviewConflicts.length === 0 ? (
              <p className="m-0 text-small text-ink-2" data-testid="findings-review-empty">
                Nothing to review right now.
              </p>
            ) : (
              <>
                {reviewSpine.length > 0 ? (
                  <section className={`${sectionShell(cardGap)} ${sectionGap}`} data-testid="findings-review-items">
                    <EstablishTable rows={reviewSpine} compact={false} observations={model.observations} />
                  </section>
                ) : null}
                {reviewConflicts.map((row) => (
                  <ComparisonCard key={row.id} row={row} documentDate={model.documentDate} flat={flatInPaper} />
                ))}
              </>
            )
          ) : null}

          {customer ? (
            <div className="min-[760px]:hidden">
              <SectionPrimary label="report-action">
                <button
                  type="button"
                  className="inline-flex h-11 w-full items-center justify-center rounded-[9px] border border-line-strong bg-paper px-3 text-[14px] font-semibold text-ink"
                  onClick={() => {
                    if (phoneFocus === "questions") {
                      document.querySelector<HTMLButtonElement>("[data-testid='copy-questions']")?.click();
                      return;
                    }
                    if (phoneFocus === "papers") {
                      document.querySelector<HTMLButtonElement>("[data-testid='copy-request-letter']")?.click();
                      return;
                    }
                    const papers = document.querySelector("[data-pack-block='gaps']")?.closest("section");
                    if (papers instanceof HTMLElement) navigate(papers.id);
                  }}
                >
                  {phoneFocus === "questions" ? "Copy the questions" : phoneFocus === "papers" ? "Copy a request letter" : PARENT_OVERVIEW_ACTIONS.missing}
                </button>
              </SectionPrimary>
            </div>
          ) : null}
          {!workspaceSurface ? (
            isReport ? (
              <footer className="mt-10 flex flex-col gap-2 border-t border-line pt-4 text-[13px] text-ink-3" data-testid="report-footer">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <span>
                    Prepared with HiveForYou
                    {checkedOn ? ` · ${checkedOn}` : ""}
                    {documentCount != null ? ` · Based on ${documentCount} ${documentCount === 1 ? "paper" : "papers"}` : ""}
                  </span>
                  <span>{"This explains your papers. It isn't legal advice."}</span>
                </div>
                <ReportPrintFooter />
              </footer>
            ) : (
              <ReportFooter />
            )
          ) : null}
        </div>
      </div>
    </EvidenceViewerProvider>
    </ShowSourcesProvider>
  );
}
