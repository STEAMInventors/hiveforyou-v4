"use client";

import type {
  CanonicalStudy,
  CoverageGap,
  FindingsOpenItem,
  FindingsTopic,
  GetStudyPreparationResponse,
  HiveBoardChecklistItem,
  RequestItem,
  SourceDocument,
  StudyView,
  StudyViewRow,
  StudyViewSources,
} from "@hiveforyou/contracts";
import Link from "next/link";
import { useMemo, useState } from "react";

import { HiveConversation } from "@/components/hives/HiveConversation";
import { ChecklistGapAddButton } from "@/components/hives/ChecklistGapAddButton";
import { MyWorkPanel } from "@/components/hives/MyWorkPanel";
import type { ConversationLoad } from "@/components/hives/useHiveConversation";
import { buildHiveEvidenceViewerModel, type HiveWorkspaceDocument } from "@/components/study/hive-evidence-model";
import { EvidenceViewerProvider } from "@/components/study/EvidenceViewer";
import { Avatar } from "@/components/ui/AvatarStack";
import { LockIcon } from "@/components/ui/LockIcon";
import { useRegisterOmniCatalog } from "@/components/ui/omni-catalog";
import { ProgressMeter } from "@/components/ui/ProgressMeter";
import { ShowFewer, ShowMore } from "@/components/ui/ShowMore";
import { StatusDot } from "@/components/ui/StatusDot";
import { Toast } from "@/components/ui/Toast";
import { WorkspaceLoadError } from "@/components/workspace/WorkspaceLoadError";
import { personFirstName } from "@/lib/hives/firm-board";
import type { StudyAvailability } from "@/lib/hives/study-availability";
import type { StudyLoadError } from "@/server/hives/hive-summary";
import { useHiveChat } from "@/lib/hive-chat-context";
import { hiveDocumentsPath, hiveReportsPath } from "@/lib/hive-routes";
import {
  mergeOmniCatalog,
  omniDocumentsFromWorkspace,
  omniOpenItemsFromChecklist,
  omniOpenItemsFromFindings,
  omniStatementsFromTimeline,
  omniStatementsFromTopics,
} from "@/lib/omni-catalog-build";

import { askSuggestions } from "./ask-suggestions";
import { BoardStateBar } from "./BoardStateBar";
import {
  clientHomeLeadSentence,
  clientHomeOlderStudyLine,
  hiveStatementCount,
  rowWhyDetail,
  stillToSendSectionCount,
} from "./client-home-model";

const STILL_LIMIT = 3;

export type ClientHomeProps = {
  hiveId: string;
  hiveTitle: string;
  staffDisplayName: string | null;
  staffTitle: string | null;
  assistantName: string;
  checklist: readonly HiveBoardChecklistItem[];
  /** Persisted Pro requests; when present they replace the Still to send list. */
  requests?: readonly RequestItem[];
  progress: { in: number; total: number } | null;
  openItems: readonly FindingsOpenItem[];
  initialDocuments: readonly SourceDocument[];
  acceptedStudyRevisionId: string | null;
  initialPeople: ConversationLoad;
  currentUserId: string | null;
  hiveFirmId: string | null;
  loadError: { message: string; correlationId: string; retryable: boolean } | null;
  studyLoadError?: StudyLoadError | null;
  studyAvailability?: StudyAvailability | null;
  initialPreparation?: GetStudyPreparationResponse;
  view: StudyView | null;
  sources: StudyViewSources | null;
  canonicalStudy: CanonicalStudy | null;
  coverageGaps: readonly CoverageGap[];
  topics: readonly FindingsTopic[];
  documentPages?: Readonly<Record<string, number>>;
  workspaceDocuments?: readonly HiveWorkspaceDocument[];
  timeline?: readonly StudyViewRow[];
};

function ClientHomeBody(props: ClientHomeProps) {
  const {
    hiveId,
    hiveTitle,
    staffDisplayName,
    staffTitle,
    assistantName,
    checklist,
    requests = [],
    progress,
    openItems,
    initialDocuments,
    acceptedStudyRevisionId,
    initialPeople,
    currentUserId,
    hiveFirmId,
    loadError,
    studyLoadError,
    studyAvailability,
    topics,
  } = props;

  const [documents, setDocuments] = useState<SourceDocument[]>(() => [...initialDocuments]);
  const [expandedStill, setExpandedStill] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const staffName = staffDisplayName?.trim() || "your team";
  const staffFirst = personFirstName(staffDisplayName) ?? "your team";
  const teamVisibility =
    staffDisplayName?.trim() ? `Only you and ${staffFirst}'s team` : "Only you and your team";
  const missingCount = stillToSendSectionCount(checklist);
  const lead = clientHomeLeadSentence(progress, missingCount, staffDisplayName);
  const statementCount = useMemo(() => hiveStatementCount(topics), [topics]);
  const visibleChecklist = expandedStill ? checklist : checklist.slice(0, STILL_LIMIT);
  const hiddenStill = checklist.length - STILL_LIMIT;

  const chat = useHiveChat();
  const askOn = Boolean(chat?.assistantOn);
  const suggestions = useMemo(
    () =>
      askOn && (statementCount > 0 || (props.timeline?.length ?? 0) > 0)
        ? askSuggestions({
            viewer: "client",
            stillToCome: missingCount,
            documentsIn: progress?.in ?? documents.length,
          })
        : [],
    [askOn, documents.length, missingCount, progress?.in, props.timeline, statementCount],
  );
  const studyDocumentRows = useMemo(
    () => props.view?.blocks.find((block) => block.name === "documents")?.rows ?? [],
    [props.view],
  );
  const omniCatalog = useMemo(() => {
    const mergedWorkspaceDocs: HiveWorkspaceDocument[] = [
      ...(props.workspaceDocuments ?? []),
      ...documents.map((doc) => ({ sourceDocumentId: doc.sourceDocumentId, fileName: doc.fileName })),
    ];
    const topicStatements = omniStatementsFromTopics(topics);
    return mergeOmniCatalog({
      suggestions,
      documents: omniDocumentsFromWorkspace({
        workspaceDocuments: mergedWorkspaceDocs,
        studyDocumentRows,
        documentPages: props.documentPages,
        sourcesDocuments: props.sources?.documents,
      }),
      statements:
        topicStatements.length > 0 ? topicStatements : omniStatementsFromTimeline(props.timeline ?? []),
      openItems: omniOpenItemsFromFindings(props.openItems, props.sources).concat(
        omniOpenItemsFromChecklist(checklist),
      ),
    });
  }, [
    checklist,
    documents,
    props.documentPages,
    props.openItems,
    props.sources,
    props.timeline,
    props.workspaceDocuments,
    studyDocumentRows,
    suggestions,
    topics,
  ]);
  // The sheet shows the same starter questions; the top box indexes authorized documents, items, and statements.
  useRegisterOmniCatalog(omniCatalog);

  const onAddFilesFallback = () => {
    window.location.href = hiveDocumentsPath(hiveId);
  };

  const askBlock =
    askOn && chat ? (
      <div className="mt-[22px]" data-testid="client-home-ask-block">
        <button
          type="button"
          data-testid="client-home-ask"
          className="flex h-[52px] w-full items-center gap-2.5 rounded-[20px] bg-paper px-3.5 text-left text-[15px] text-ink-2 shadow-paper"
          onClick={() => chat.openChat()}
        >
          <Avatar person={{ id: "ai", name: assistantName, kind: "assistant" }} size="chat" />
          <span className="min-w-0 truncate">Ask {assistantName} about your documents</span>
        </button>
        {suggestions.length > 0 ? (
          <div className="mt-2.5 flex flex-wrap gap-2" data-testid="client-home-chips">
            {suggestions.map((text) => (
              <button
                key={text}
                type="button"
                className="inline-flex h-10 items-center rounded-[7px] bg-paper px-3 text-left text-[13px] text-ink shadow-rest hover:bg-hover min-[760px]:h-8"
                onClick={() => chat.openChat({ send: text })}
              >
                {text}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    ) : null;

  return (
    <main className="min-w-0" data-testid="client-home">
      {loadError ? (
        <WorkspaceLoadError message={loadError.message} correlationId={loadError.correlationId} retryable={loadError.retryable} />
      ) : null}
      {studyLoadError ? (
        <div className="mt-4" data-testid="client-home-study-error">
          <WorkspaceLoadError
            message={studyLoadError.message}
            correlationId={studyLoadError.correlationId}
            retryable={studyLoadError.retryable}
          />
        </div>
      ) : null}
      {studyAvailability?.kind === "older" ? (
        <p className="m-0 mt-4 text-[15px] text-ink-2" data-testid="client-home-older-study">
          {clientHomeOlderStudyLine(staffDisplayName)}
        </p>
      ) : null}

      <div className="flex items-center gap-3" data-testid="client-home-staff-card">
        <Avatar person={{ id: "staff", name: staffName, kind: "staff" }} size="lg" />
        <div className="min-w-0">
          <p className="m-0 text-meta text-ink-3">Your file with</p>
          <p className="m-0 text-body font-semibold text-ink">{staffName}</p>
          {staffTitle?.trim() ? <p className="m-0 text-meta text-ink-3">{staffTitle.trim()}</p> : null}
        </div>
      </div>

      <h1 className="m-0 mt-[22px] font-brand text-title-sm font-semibold text-ink min-[760px]:text-title">
        {hiveTitle}
      </h1>
      <p className="m-0 mt-1.5 text-[15px] text-ink-2">{lead}</p>
      <div className="mt-4">
        <BoardStateBar
          counts={{
            needs: 0,
            changed: 0,
            missing: 0,
            checked: progress?.in ?? 0,
          }}
        />
      </div>

      {progress && progress.total > 0 ? (
        <ProgressMeter received={progress.in} total={progress.total} fullWidth labelled />
      ) : null}

      {requests.length > 0 && currentUserId ? (
        <MyWorkPanel
          hiveId={hiveId}
          viewer="client"
          currentUserId={currentUserId}
          initialRequests={requests}
          otherFirstName={staffDisplayName?.trim() ? staffFirst : null}
          onDocumentUploaded={(document) => {
            setDocuments((current) => [...current, document]);
            setToast("Added.");
          }}
        />
      ) : checklist.length > 0 ? (
        <section className="mt-[30px]" aria-labelledby="client-still-heading">
          <h2
            id="client-still-heading"
            className="m-0 flex items-baseline justify-between text-[16px] font-semibold text-ink"
          >
            Still to send
            <span className="text-meta font-medium tabular-nums text-ink-3">{missingCount}</span>
          </h2>
          <div data-testid="client-still-to-send">
            {visibleChecklist.map((item) => (
              <div
                key={item.gapId}
                className="grid grid-cols-1 items-center gap-3 border-b border-line py-3.5 min-[760px]:grid-cols-[minmax(0,1fr)_auto]"
              >
                <div className="min-w-0">
                  <p className={`m-0 text-body leading-[1.45] ${item.status === "in" ? "text-ink-3" : "text-ink"}`}>
                    {item.title}
                  </p>
                  {item.status !== "in" && rowWhyDetail(item, openItems) ? (
                    <p className="m-0 mt-0.5 text-meta text-ink-3">{rowWhyDetail(item, openItems)}</p>
                  ) : null}
                </div>
                <div className="flex justify-end">
                  {item.status === "in" ? (
                    <StatusDot state="checked" label="Received" />
                  ) : (
                    <ChecklistGapAddButton
                      hiveId={hiveId}
                      gapId={item.gapId}
                      title={item.title}
                      revisionId={acceptedStudyRevisionId}
                      documents={documents}
                      onDocumentsChange={setDocuments}
                      onAddFiles={onAddFilesFallback}
                      label="Add"
                      showUploadIcon
                      onUploaded={() => setToast("Added.")}
                    />
                  )}
                </div>
              </div>
            ))}
            {checklist.length > STILL_LIMIT ? (
              expandedStill ? (
                <ShowFewer label="Show fewer" onClick={() => setExpandedStill(false)} />
              ) : (
                <ShowMore label={`${hiddenStill} more`} onClick={() => setExpandedStill(true)} />
              )
            ) : null}
          </div>
        </section>
      ) : null}

      {unreadPeopleMessage(initialPeople) ? (
        <>
          <ClientMessages
            hiveId={hiveId}
            initialPeople={initialPeople}
            staffFirst={staffFirst}
            staffName={staffName}
            assistantName={assistantName}
            currentUserId={currentUserId}
            hiveFirmId={hiveFirmId}
            teamVisibility={teamVisibility}
            staffDisplayName={staffDisplayName}
          />
          {askBlock}
        </>
      ) : (
        <>
          {askBlock}
          <ClientMessages
            hiveId={hiveId}
            initialPeople={initialPeople}
            staffFirst={staffFirst}
            staffName={staffName}
            assistantName={assistantName}
            currentUserId={currentUserId}
            hiveFirmId={hiveFirmId}
            teamVisibility={teamVisibility}
            staffDisplayName={staffDisplayName}
          />
        </>
      )}

      <p className="m-0 mt-6 text-center text-meta">
        <Link href={hiveDocumentsPath(hiveId)} data-hit="44" className="inline-flex min-h-11 items-center font-medium text-ink-2 no-underline hover:text-ink">
          Your documents
        </Link>
        <span className="text-ink-3"> · </span>
        <Link href={hiveReportsPath(hiveId)} data-hit="44" className="inline-flex min-h-11 items-center font-medium text-ink-2 no-underline hover:text-ink">
          Your report
        </Link>
      </p>

      <p className="m-0 mt-[22px] flex gap-2 text-meta text-ink-3">
        <LockIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          {teamVisibility} can see this file. Answers come only from the papers in this hive and can be wrong. Check the page chips.
        </span>
      </p>

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </main>
  );
}

export function ClientHome(props: ClientHomeProps) {
  const evidence = useMemo(
    () =>
      buildHiveEvidenceViewerModel({
        view: props.view,
        sources: props.sources,
        canonicalStudy: props.canonicalStudy,
        coverageGaps: props.coverageGaps,
        documentPages: props.documentPages,
        projectedTimeline: props.view ? undefined : props.timeline,
        workspaceDocuments: props.workspaceDocuments,
      }),
    [
      props.view,
      props.sources,
      props.canonicalStudy,
      props.coverageGaps,
      props.documentPages,
      props.timeline,
      props.workspaceDocuments,
    ],
  );
  const pageCountFor = (id: string) => props.documentPages?.[id] ?? props.documentPages?.[id.toLowerCase()];
  const body = <ClientHomeBody {...props} />;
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
      clientFirstName={null}
      staffOnFirmHive={false}
    >
      {body}
    </EvidenceViewerProvider>
  );
}

function unreadPeopleMessage(load: ConversationLoad): boolean {
  if (!load.ok) return false;
  const readAt = load.page.viewerLastReadAt;
  return load.page.messages.some((message) => message.authorKind === "person" && !message.isMine && (readAt == null || message.createdAt > readAt));
}

function ClientMessages({
  hiveId,
  initialPeople,
  staffFirst,
  staffName,
  assistantName,
  currentUserId,
  hiveFirmId,
  teamVisibility,
  staffDisplayName,
}: {
  hiveId: string;
  initialPeople: ConversationLoad;
  staffFirst: string;
  staffName: string;
  assistantName: string;
  currentUserId: string | null;
  hiveFirmId: string | null;
  teamVisibility: string;
  staffDisplayName: string | null;
}) {
  return (
    <section className="mt-[30px]" aria-labelledby="client-messages-heading">
      <h2 id="client-messages-heading" className="m-0 mb-1 text-[16px] font-semibold text-ink">
        Messages with {staffFirst}
      </h2>
      <HiveConversation
        hiveId={hiveId}
        initial={initialPeople}
        staffView={false}
        clientName={null}
        viewerIsClient
        hiveFirmId={hiveFirmId}
        mode="people"
        assistantName={assistantName}
        teamMemberFirstName={staffDisplayName}
        currentUserId={currentUserId}
        column={{
          otherFirstName: staffFirst,
          otherFullName: staffName,
          otherKind: "staff",
          assistantName,
          header: "hidden",
          peopleLockHint: teamVisibility,
        }}
      />
    </section>
  );
}