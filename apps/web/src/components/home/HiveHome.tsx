"use client";

import type {
  CanonicalStudy,
  CoverageGap,
  FindingsOpenItem,
  FindingsTopic,
  GetStudyPreparationResponse,
  LegacyHomeComparison,
  LegacyHomeProjection,
  RequestItem,
  StudyView,
  StudyViewRow,
  StudyViewSources,
  TimelineReportAttribution,
} from "@hiveforyou/contracts";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { AskBar } from "@/components/hives/AskBar";
import { SectionAskButton } from "@/components/hives/AskDrawer";
import { ReadingProgress, useRefreshWhileReading } from "@/components/hives/reading-progress";
import { readingProgressFromEligibility } from "@/components/hives/reading-progress-model";
import { TabEmptyState } from "@/components/tab-empty-state";
import { CanonicalStudyNotice } from "@/components/hives/CanonicalStudyNotice";
import { HiveStudyRebuildAction } from "@/components/hives/HiveStudyRebuildAction";
import { compareMessages, messageTimeLabel } from "@/components/hives/hive-conversation-view";
import { MyWorkPanel } from "@/components/hives/MyWorkPanel";
import type { ConversationLoad } from "@/components/hives/useHiveConversation";
import { FindingsCompareTable } from "@/components/findings/FindingsCompareTable";
import { FindingsTimelineList } from "@/components/findings/FindingsTimelineList";
import { EvidenceViewerProvider, useEvidenceViewer } from "@/components/study/EvidenceViewer";
import { buildHiveEvidenceViewerModel, type HiveWorkspaceDocument } from "@/components/study/hive-evidence-model";
import type { ChipRef } from "@/components/study/SourceChip";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { useRegisterOmniCatalog } from "@/components/ui/omni-catalog";
import { Section } from "@/components/ui/Section";
import { ShowFewer, ShowMore } from "@/components/ui/ShowMore";
import { SourceRef } from "@/components/ui/SourceRef";
import { SourceRefs } from "@/components/ui/SourceRefs";
import { StateSentence } from "@/components/ui/StateSentence";
import { Statement, StatementTopic } from "@/components/ui/Statement";
import { StatusDot } from "@/components/ui/StatusDot";
import { HiveSectionTitle } from "@/components/workspace/HiveSectionTitle";
import { WorkspaceLoadError } from "@/components/workspace/WorkspaceLoadError";
import { personFirstName } from "@/lib/hives/firm-board";
import {
  legacySavedReportHomeMeta,
  legacySavedReportTimelineNotice,
  type StudyAvailability,
} from "@/lib/hives/study-availability";
import type { StudyLoadError } from "@/server/hives/hive-summary";
import { EVIDENCE_COMPOSE_PARAM } from "@/lib/hive-compose-query";
import { HIVE_CHAT_PANEL_MIN_WIDTH, useHiveChat, useMinWidth } from "@/lib/hive-chat-context";
import { EVIDENCE_SOURCE_PARAM } from "@/lib/evidence-source-query";
import { hiveDocumentsPath, hiveFindingsPath, hiveRequestedItemsPath, hiveStudyPath } from "@/lib/hive-routes";
import { checkedLine, messagesWithLabel } from "@/lib/ui-words";
import {
  mergeOmniCatalog,
  omniDocumentsFromWorkspace,
  omniOpenItemsFromFindings,
  omniOpenItemsFromLegacyHome,
  omniStatementsFromLegacyHomeTopics,
  omniStatementsFromTimeline,
  omniStatementsFromTopics,
} from "@/lib/omni-catalog-build";

import { askSuggestions } from "./ask-suggestions";
import { BoardStateBar } from "./BoardStateBar";
import {
  findMissingRecordsTitle,
  missingRecordsDetail,
  missingRecordsTitle,
  requestComposerText,
  type HiveHomeContent,
} from "./home-model";

const STEP_LIMIT = 3;
const STATEMENT_LIMIT = 2;
const TIMELINE_LIMIT = 6;

const SECONDARY_LINK =
  "inline-flex h-[34px] items-center justify-center rounded-button border border-line-strong bg-paper px-[13px] text-[13.5px] font-semibold text-ink no-underline hover:bg-hover max-[759px]:h-11";

export type HiveHomeViewer = "staff" | "client" | "firmless";

export type HiveHomeProps = {
  hiveId: string;
  viewer: HiveHomeViewer;
  clientName: string | null;
  staffName: string | null;
  assistantName: string;
  content: HiveHomeContent | null;
  /** Persisted Pro requests, shown to firm staff only. */
  requests?: readonly RequestItem[];
  loadError: { message: string; correlationId: string; retryable: boolean } | null;
  studyLoadError: StudyLoadError | null;
  studyAvailability: StudyAvailability | null;
  initialPreparation?: GetStudyPreparationResponse;
  conflicts: readonly StudyViewRow[];
  timeline: readonly StudyViewRow[];
  timelineReport?: TimelineReportAttribution | null;
  legacyHome?: LegacyHomeProjection | null;
  view: StudyView | null;
  sources: StudyViewSources | null;
  canonicalStudy: CanonicalStudy | null;
  coverageGaps: readonly CoverageGap[];
  openItems: readonly FindingsOpenItem[];
  topics: readonly FindingsTopic[];
  documentPages?: Readonly<Record<string, number>>;
  workspaceDocuments?: readonly HiveWorkspaceDocument[];
  initialPeople: ConversationLoad;
  currentUserId: string | null;
  staffView: boolean;
  viewerIsClient: boolean;
  hiveFirmId: string | null;
  hiveDescription?: string | null;
};

function stepDot(kind: "missing" | "difference" | "needs") {
  if (kind === "missing") return <StatusDot state="missing" label="Missing" />;
  if (kind === "difference") return <StatusDot state="changed" label="Changed" />;
  return <StatusDot state="needs" label="To review" />;
}

function NextStepRow({ step, requestAction }: { step: HomeStep; requestAction?: ReactNode }) {
  const viewer = useEvidenceViewer();
  const chip = step.ref;
  const text = (
    <span className="min-w-0 w-full flex-1">
      <span className="block text-[15px] font-semibold text-ink">{step.title}</span>
      {step.detail ? <span className="mt-0.5 block text-[13px] text-ink-3">{step.detail}</span> : null}
    </span>
  );
  const bodyClass =
    "flex min-h-11 min-w-0 flex-1 flex-col items-start gap-1 min-[760px]:flex-row min-[760px]:items-center min-[760px]:gap-3";
  return (
    <div
      className="flex min-h-11 flex-col items-stretch gap-1 border-b border-line py-2.5 min-[760px]:flex-row min-[760px]:items-center min-[760px]:gap-3"
      data-testid="next-step-row"
    >
      {chip ? (
        <button
          type="button"
          className={`${bodyClass} border-0 bg-transparent p-0 text-left`}
          onClick={(event) => viewer.open(chip, event.currentTarget, { itemId: step.id })}
        >
          {step.dot}
          {text}
          <span className="hidden min-[760px]:inline-flex">
            <SourceRef chip={chip} inert />
          </span>
        </button>
      ) : (
        <div className={bodyClass}>
          {step.dot}
          {text}
        </div>
      )}
      {chip || requestAction ? (
        <div className="flex items-center justify-start gap-3 min-[760px]:contents">
          {chip ? (
            <span className="min-[760px]:hidden">
              <SourceRef chip={chip} inert />
            </span>
          ) : null}
          {requestAction}
        </div>
      ) : null}
    </div>
  );
}

export function HiveHome(props: HiveHomeProps) {
  const evidence = useMemo(
    () =>
      buildHiveEvidenceViewerModel({
        view: props.view,
        sources: props.sources,
        canonicalStudy: props.canonicalStudy,
        coverageGaps: props.coverageGaps,
        documentPages: props.documentPages,
        projectedTimeline: props.view ? undefined : props.timeline,
        legacyHome: props.view ? null : props.legacyHome,
        workspaceDocuments: props.workspaceDocuments,
      }),
    [
      props.view,
      props.sources,
      props.canonicalStudy,
      props.coverageGaps,
      props.documentPages,
      props.timeline,
      props.legacyHome,
      props.workspaceDocuments,
    ],
  );
  const pageCountFor = (id: string) => props.documentPages?.[id] ?? props.documentPages?.[id.toLowerCase()];
  const body = <HiveHomeBody {...props} />;
  if (!evidence) return body;
  return (
    <EvidenceViewerProvider
      hiveId={props.hiveId}
      labels={evidence.labels}
      chipLabels={evidence.chipLabels}
      pageCountFor={pageCountFor}
      citationContexts={evidence.citationContexts}
      view={props.view}
      sources={props.sources}
      canonicalStudy={props.canonicalStudy}
      openItems={props.openItems}
      topics={props.topics}
      coverageGaps={props.coverageGaps}
      clientFirstName={props.clientName?.trim() ? personFirstName(props.clientName) : null}
      staffOnFirmHive={props.staffView && props.hiveFirmId != null && !props.viewerIsClient}
    >
      {body}
    </EvidenceViewerProvider>
  );
}

function HiveHomeBody({
  hiveId,
  viewer,
  clientName,
  staffName,
  content,
  requests = [],
  loadError,
  studyLoadError,
  studyAvailability,
  initialPreparation,
  conflicts,
  timeline,
  timelineReport,
  legacyHome,
  view,
  openItems,
  topics,
  sources,
  documentPages,
  workspaceDocuments,
  initialPeople,
  currentUserId,
  hiveDescription = null,
}: HiveHomeProps) {
  const [stepsOpen, setStepsOpen] = useState(false);
  const [topicsOpen, setTopicsOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [timelineOpen, setTimelineOpen] = useState(false);
  const searchParams = useSearchParams();
  const chat = useHiveChat();
  const reading = readingProgressFromEligibility(initialPreparation?.eligibility);
  useRefreshWhileReading(reading != null);

  const openedCompose = useRef<string | null>(null);
  useEffect(() => {
    const text = searchParams.get(EVIDENCE_COMPOSE_PARAM)?.trim() ?? "";
    if (!text || !chat || openedCompose.current === text) return;
    openedCompose.current = text;
    chat.openMessages({ prefill: text });
  }, [chat, searchParams]);

  const clientFirst = clientName?.trim() ? personFirstName(clientName) : null;
  const staffFirst = staffName?.trim() ? personFirstName(staffName) : null;

  const showConversation = viewer !== "firmless";
  const staffBrief = viewer !== "client";
  const canonicalView = studyAvailability?.kind === "canonical";
  const olderStudy = studyAvailability?.kind === "older";

  const wide = useMinWidth(HIVE_CHAT_PANEL_MIN_WIDTH);
  const askOn = Boolean(chat?.assistantOn);
  const showAskBar = askOn && !wide && viewer !== "client";
  const evidenceOpen = Boolean(searchParams.get(EVIDENCE_SOURCE_PARAM)?.trim());
  const legacyComparisons = legacyHome?.comparisons ?? [];
  const studyDocumentRows = useMemo(
    () => view?.blocks.find((block) => block.name === "documents")?.rows ?? [],
    [view],
  );
  const omniCatalog = useMemo(() => {
    const documents = omniDocumentsFromWorkspace({
      workspaceDocuments,
      studyDocumentRows,
      documentPages,
      sourcesDocuments: sources?.documents,
    });
    const canonicalStatements = omniStatementsFromTopics(topics);
    const legacyStatements =
      canonicalStatements.length > 0
        ? canonicalStatements
        : [
            ...omniStatementsFromLegacyHomeTopics(legacyHome?.topics ?? []),
            ...omniStatementsFromTimeline(timeline),
          ];
    const baseOpenItems =
      openItems.length > 0
        ? omniOpenItemsFromFindings(openItems, sources)
        : omniOpenItemsFromLegacyHome(legacyHome?.openItems ?? []);
    const stillItems = (content?.stillToCome ?? []).map((title, index) => ({
      id: `still-${index}`,
      title,
      kind: "missing" as const,
      ref: null,
    }));
    const hasSearchableStudyContent = (content?.statementCount ?? 0) > 0 || timeline.length > 0;
    return mergeOmniCatalog({
      suggestions:
        askOn && hasSearchableStudyContent
          ? askSuggestions({
              viewer: viewer === "firmless" ? "own" : "staff",
              toReview: content?.toReview ?? null,
              stillToCome: content?.stillToCome.length ?? null,
              documentsIn: content?.documentsIn ?? null,
            })
          : [],
      documents,
      statements: legacyStatements,
      openItems: content ? baseOpenItems.concat(stillItems) : baseOpenItems,
    });
  }, [
    askOn,
    content,
    documentPages,
    legacyHome,
    openItems,
    sources,
    studyDocumentRows,
    timeline,
    topics,
    viewer,
    workspaceDocuments,
  ]);
  useRegisterOmniCatalog(omniCatalog, !evidenceOpen);

  const steps = useMemoSteps(content, clientFirst, viewer);
  const visibleSteps = stepsOpen ? steps : steps.slice(0, STEP_LIMIT);
  const hasLegacySupportingDetail =
    legacyComparisons.length > 0 || timeline.length > 0 || (content?.coverage.length ?? 0) > 0;
  const hasLegacyContent =
    olderStudy &&
    ((content?.statementCount ?? 0) > 0 || steps.length > 0 || hasLegacySupportingDetail);
  const showNextSteps = canonicalView || (olderStudy && steps.length > 0);
  const showStatements = !canonicalView && olderStudy && (content?.statementCount ?? 0) > 0;
  const showSupporting = !canonicalView && olderStudy && hasLegacySupportingDetail;

  const checkedMeta =
    viewer === "staff" && content?.study?.acceptedLabel ? checkedLine("pro", content.study.acceptedLabel) : null;
  const overviewLead = [
    hiveDescription?.trim() || null,
    viewer === "staff" && clientName?.trim() ? `for ${clientName.trim()}` : null,
  ].filter(Boolean);

  return (
    <div data-testid="hive-home" className="flex w-full flex-col gap-4">
      <HiveSectionTitle
        section="board"
        action={<SectionAskButton />}
        meta={
          overviewLead.length > 0 || checkedMeta ? (
            <>
              {overviewLead.length > 0 ? <span>{overviewLead.join(" · ")}</span> : null}
              {overviewLead.length > 0 && checkedMeta ? <span> · </span> : null}
              {checkedMeta ? (
                <Link href={hiveStudyPath(hiveId)} data-hit="44" className="inline-flex min-h-11 items-center text-ink-3 no-underline hover:underline" data-testid="open-study-link">
                  {checkedMeta}
                </Link>
              ) : null}
            </>
          ) : undefined
        }
      />
      <div className={`w-full max-w-col-read ${showAskBar ? "pb-[120px]" : ""}`}>
      <div className="min-w-0 pb-8" data-testid="hive-home-brief">
        {loadError ? (
          <WorkspaceLoadError message={loadError.message} correlationId={loadError.correlationId} retryable={loadError.retryable} />
        ) : null}
        {content && !content.hasStudy && content.documentsIn === 0 ? (
          <TabEmptyState kind="overview" audience={viewer === "staff" ? "pro" : "parent"} hiveId={hiveId} testId="home-no-study" />
        ) : null}
        {content && !content.hasStudy && content.documentsIn > 0 ? (
          <div className="mt-2" data-testid="home-no-study">
            <p className="m-0 max-w-[640px] font-brand text-[20px] font-medium leading-[1.35] tracking-[-0.02em] text-ink">
              Your study builds once documents are read.
            </p>
            <Link href={hiveDocumentsPath(hiveId)} className={`${SECONDARY_LINK} mt-4`}>
              Go to Documents
            </Link>
          </div>
        ) : null}
        {content && content.hasStudy && staffBrief ? (
          <>
            <div className="rounded-[12px] bg-mist p-4" data-testid="home-sentence-card">
              <StateSentence
                documentsIn={content.documentsIn}
                checklistSize={content.checklistSize}
                toReview={content.toReview}
                stillToCome={content.stillToCome.length}
                lastWrote={viewer === "firmless" ? null : content.lastWrote}
              />
              {reading ? <ReadingProgress {...reading} /> : null}
              <div className="mt-3">
                <BoardStateBar
                  counts={{
                    needs: content.reviewSteps.filter((step) => step.kind === "needs").length,
                    changed: content.reviewSteps.filter((step) => step.kind === "difference").length,
                    missing: content.stillToCome.length,
                    checked: content.documentsIn,
                  }}
                  hrefs={{
                    needs: hiveFindingsPath(hiveId, "review"),
                    changed: hiveFindingsPath(hiveId),
                    missing: hiveFindingsPath(hiveId, "gaps"),
                    checked: hiveDocumentsPath(hiveId),
                  }}
                />
              </div>
            </div>
            {studyLoadError ? (
              <div className="mt-4" data-testid="home-study-error">
                <WorkspaceLoadError
                  message={studyLoadError.message}
                  correlationId={studyLoadError.correlationId}
                  retryable={studyLoadError.retryable}
                />
              </div>
            ) : null}
            {olderStudy ? (
              <div className="mt-4 flex flex-col items-start gap-3" data-testid="home-older-study">
                <CanonicalStudyNotice />
                <HiveStudyRebuildAction hiveId={hiveId} initialPreparation={initialPreparation} focusDocuments />
              </div>
            ) : null}
            {content.study && hasLegacyContent && !(canonicalView && content.study.acceptedLabel) ? (
              <p className="m-0 mt-3 text-meta text-ink-3" data-testid="home-legacy-provenance">
                {legacySavedReportHomeMeta(content.study.revisionNumber, legacyHome?.report ?? null)}
              </p>
            ) : null}
            {showNextSteps ? (
              <Section title="Next steps" headingRight={steps.length} className="mt-8">
                <div data-testid="hive-next-steps">
                  {steps.length > 0 ? (
                    visibleSteps.map((step) => (
                    <NextStepRow
                      key={step.id}
                      step={step}
                      requestAction={
                        step.kind === "request" ? (
                          viewer === "firmless" ? (
                            <Link href={hiveRequestedItemsPath(hiveId)} className={SECONDARY_LINK}>
                              See the list
                            </Link>
                          ) : (
                            <Button
                              variant="text"
                              type="button"
                              onClick={() => chat?.openMessages({ prefill: requestComposerText(content.stillToCome) })}
                            >
                              Write the request
                            </Button>
                          )
                        ) : null
                      }
                    />
                  ))
                  ) : (
                    <p className="m-0 py-3.5 text-body text-ink-2">Nothing is waiting on you.</p>
                  )}
                  {steps.length > STEP_LIMIT ? (
                    stepsOpen ? (
                      <ShowFewer label="Show fewer" onClick={() => setStepsOpen(false)} />
                    ) : (
                      <ShowMore label={`Show all ${steps.length}`} onClick={() => setStepsOpen(true)} />
                    )
                  ) : null}
                </div>
              </Section>
            ) : null}
            {viewer === "staff" && currentUserId ? (
              <MyWorkPanel
                hiveId={hiveId}
                viewer="staff"
                currentUserId={currentUserId}
                initialRequests={requests}
                otherFirstName={clientName?.trim() ? personFirstName(clientName) : null}
                className="mt-8"
              />
            ) : null}
            {showStatements ? (
              <Section
                id="show"
                tone="blue"
                title="What the documents show"
                headingRight={
                  content.statementCount === 0
                    ? "0 statements"
                    : content.statementCount === 1
                      ? "1 statement"
                      : `${content.statementCount} statements`
                }
              >
                {content.statementCount === 0 ? (
                  <p className="m-0 py-3.5 text-body text-ink-2" data-testid="home-no-statements">
                    No statements in this study yet.
                  </p>
                ) : (
                content.topics.map((topic) => {
                  const open = topicsOpen.has(topic.id);
                  const rows = open ? topic.statements : topic.statements.slice(0, STATEMENT_LIMIT);
                  const hidden = topic.statements.length - STATEMENT_LIMIT;
                  return (
                    <StatementTopic key={topic.id} title={topic.title} uncertain={topic.uncertain}>
                      {rows.map((statement) => (
                        <Statement key={statement.id} body={statement.text} refs={statement.refs} />
                      ))}
                      {hidden > 0 ? (
                        open ? (
                          <ShowFewer
                            label="Show fewer"
                            onClick={() =>
                              setTopicsOpen((current) => {
                                const next = new Set(current);
                                next.delete(topic.id);
                                return next;
                              })
                            }
                          />
                        ) : (
                          <ShowMore
                            label={`${hidden} more`}
                            onClick={() => setTopicsOpen((current) => new Set(current).add(topic.id))}
                          />
                        )
                      ) : null}
                    </StatementTopic>
                  );
                })
                )}
              </Section>
            ) : null}
            {showSupporting ? (
              <SupportingDetail
                conflicts={conflicts}
                legacyComparisons={legacyComparisons}
                timeline={timeline}
                timelineOpen={timelineOpen}
                onToggleTimeline={() => setTimelineOpen((open) => !open)}
                timelineNotice={
                  olderStudy && timeline.length > 0 && content.study
                    ? legacySavedReportTimelineNotice(content.study.revisionNumber, timelineReport)
                    : null
                }
                timelineDefaultOpen={olderStudy && content.statementCount === 0 && timeline.length > 0}
                coverage={content.coverage}
                calculations={content.calculations}
              />
            ) : null}
          </>
        ) : null}
      </div>
      {showConversation ? (
        <OverviewMessages
          load={initialPeople}
          title={messagesWithLabel(viewer === "staff" ? "pro" : "parent", viewer === "staff" ? clientFirst : staffFirst)}
        />
      ) : null}
      {showAskBar ? <AskBar /> : null}
      </div>
    </div>
  );
}

type HomeStep = {
  id: string;
  kind: "request" | "item";
  title: string;
  detail: string;
  dot: ReactNode;
  ref: ChipRef | null;
};

function useMemoSteps(
  content: HiveHomeContent | null,
  clientFirst: string | null,
  viewer: HiveHomeViewer,
): HomeStep[] {
  return useMemo(() => {
    if (!content?.hasStudy) return [];
    const steps: HomeStep[] = [];
    if (content.stillToCome.length > 0) {
      steps.push({
        id: "missing-records",
        kind: "request",
        title:
          viewer === "firmless"
            ? findMissingRecordsTitle(content.stillToCome.length)
            : missingRecordsTitle(content.stillToCome.length, clientFirst),
        detail: missingRecordsDetail(content.stillToCome),
        dot: <StatusDot state="missing" label="Missing" />,
        ref: null,
      });
    }
    for (const item of content.reviewSteps) {
      steps.push({
        id: item.id,
        kind: "item",
        title: item.title,
        detail: item.detail,
        dot: stepDot(item.kind),
        ref: item.refs[0] ?? null,
      });
    }
    return steps;
  }, [clientFirst, content, viewer]);
}

function SupportingDetail({
  conflicts,
  legacyComparisons,
  timeline,
  timelineOpen,
  onToggleTimeline,
  timelineNotice,
  timelineDefaultOpen,
  coverage,
  calculations,
}: {
  conflicts: readonly StudyViewRow[];
  legacyComparisons: readonly LegacyHomeComparison[];
  timeline: readonly StudyViewRow[];
  timelineOpen: boolean;
  onToggleTimeline: () => void;
  timelineNotice: string | null;
  timelineDefaultOpen: boolean;
  coverage: HiveHomeContent["coverage"];
  calculations: HiveHomeContent["calculations"];
}) {
  const visibleTimeline = timelineOpen ? timeline : timeline.slice(0, TIMELINE_LIMIT);
  const hasCompare = conflicts.length > 0 || legacyComparisons.length > 0;
  const hasAny = hasCompare || timeline.length > 0 || coverage.length > 0 || calculations.length > 0;
  if (!hasAny) return null;
  return (
    <div className="mt-10" data-testid="home-supporting-detail">
      {hasCompare ? (
        <Disclosure title="Compare across documents">
          {conflicts.length > 0 ? (
            <FindingsCompareTable rows={conflicts} />
          ) : (
            <div className="flex flex-col gap-5">
              {legacyComparisons.map((comparison) => (
                <div key={comparison.id}>
                  <p className="m-0 mb-2 text-meta font-semibold text-ink-3">{comparison.title}</p>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-body">
                      <thead>
                        <tr className="border-b border-line text-meta text-ink-3">
                          <th className="py-2 pr-3 font-medium">Item</th>
                          <th className="py-2 pr-3 font-medium">{comparison.leftLabel}</th>
                          <th className="py-2 font-medium">{comparison.rightLabel}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {comparison.items.map((item) => (
                          <tr key={item.id} className="border-b border-line align-top">
                            <td className="py-2.5 pr-3 font-medium text-ink">
                              <div>{item.label}</div>
                              <SourceRefs
                                refs={item.refs.map((ref) => ({
                                  sourceDocumentId: ref.sourceDocumentId,
                                  pageNumber: ref.pageNumber,
                                  quote: ref.quote || undefined,
                                  factIds: [ref.factId],
                                }))}
                              />
                            </td>
                            <td className="py-2.5 pr-3 text-ink-2">{item.left}</td>
                            <td className="py-2.5 text-ink-2">{item.right}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Disclosure>
      ) : null}
      {timeline.length > 0 ? (
        <Disclosure
          title="Events in date order"
          hint={timeline.length === 1 ? "1 event" : `${timeline.length} events`}
          defaultOpen={timelineDefaultOpen}
        >
          {timelineNotice ? (
            <p className="m-0 mb-3 text-meta text-ink-3" data-testid="home-legacy-timeline-notice">
              {timelineNotice}
            </p>
          ) : null}
          <FindingsTimelineList rows={visibleTimeline} />
          {timeline.length > TIMELINE_LIMIT ? (
            timelineOpen ? (
              <ShowFewer label="Show fewer" onClick={onToggleTimeline} />
            ) : (
              <ShowMore label={`Show all ${timeline.length}`} onClick={onToggleTimeline} />
            )
          ) : null}
        </Disclosure>
      ) : null}
      {coverage.length > 0 ? (
        <Disclosure title="Document coverage" hint={String(coverage.length)}>
          <ul className="m-0 list-none p-0">
            {coverage.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 border-b border-line py-3">
                <span className="text-body text-ink">{row.label}</span>
                {row.state ? <StatusDot state={row.state} /> : null}
              </li>
            ))}
          </ul>
        </Disclosure>
      ) : null}
      {calculations.length > 0 ? (
        <Disclosure title="How the totals are calculated">
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {calculations.map((line) => (
              <li key={line.id}>
                <p className="m-0 text-body font-semibold text-ink">{line.label}</p>
                <p className="m-0 mt-0.5 text-[13.5px] text-ink-2">{line.detail}</p>
              </li>
            ))}
          </ul>
        </Disclosure>
      ) : null}
    </div>
  );
}

function latestPersonMessage(load: ConversationLoad): { message: { body: string; createdAt: string } | null; unread: number } {
  if (!load.ok) return { message: null, unread: 0 };
  const people = load.page.messages.filter((message) => message.authorKind === "person");
  const sorted = [...people].sort(compareMessages);
  const message = sorted.length > 0 ? sorted[sorted.length - 1] : null;
  const readAt = load.page.viewerLastReadAt;
  const unread = people.filter((item) => !item.isMine && (readAt == null || item.createdAt > readAt)).length;
  return { message: message ? { body: message.body, createdAt: message.createdAt } : null, unread };
}

/** Latest shared message. The thread itself stays in the drawer. */
function OverviewMessages({ load, title }: { load: ConversationLoad; title: string }) {
  const chat = useHiveChat();
  const latest = latestPersonMessage(load);
  return (
    <section className="border-t border-line pt-6" data-testid="overview-messages" aria-labelledby="overview-messages-title">
      <h2 id="overview-messages-title" className="m-0 text-[15px] font-semibold text-ink">
        {title}
      </h2>
      {latest.message ? (
        <div className="mt-3">
          <p className="m-0 text-[15px] text-ink">{latest.message.body}</p>
          <p className="m-0 mt-1 flex items-center gap-2 text-[13px] tabular-nums text-ink-3">
            <span>{messageTimeLabel(latest.message.createdAt)}</span>
            {latest.unread > 0 ? (
              <span className="rounded-full bg-mist px-2 py-0.5 text-[13px] font-semibold text-ink">{latest.unread}</span>
            ) : null}
          </p>
          <Button variant="secondary" className="mt-3" data-testid="overview-messages-reply" onClick={() => chat?.openMessages()}>
            Reply
          </Button>
        </div>
      ) : (
        <p className="m-0 mt-3 text-[15px] text-ink-2">No messages yet.</p>
      )}
    </section>
  );
}
