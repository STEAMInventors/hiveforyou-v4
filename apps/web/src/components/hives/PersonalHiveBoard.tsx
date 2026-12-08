"use client";

import {
  buildMyWorkModel,
  isProRequest,
  type CanonicalStudy,
  type CoverageGap,
  type Hive,
  type RequestItem,
  type StudyView,
  type StudyViewSources,
} from "@hiveforyou/contracts";
import Link from "next/link";
import { useCallback, useState, type ReactNode } from "react";

import { ReadingProgress, useRefreshWhileReading, type ReadingDocument } from "@/components/hives/reading-progress";
import { TabEmptyState } from "@/components/tab-empty-state";

import { WORKSPACE_SECONDARY } from "@/components/button-classes";
import { SectionAskButton } from "@/components/hives/AskDrawer";
import { HiveBoardMessaging } from "@/components/hives/HiveBoardMessaging";
import { HiveBoardPeople } from "@/components/hives/HiveBoardPeople";
import { compareMessages, messageTimeLabel } from "@/components/hives/hive-conversation-view";
import { MyWorkPanel } from "@/components/hives/MyWorkPanel";
import type { ConversationLoad } from "@/components/hives/useHiveConversation";
import { BoardStateBar } from "@/components/home/BoardStateBar";
import { ProgressMeter } from "@/components/ui/ProgressMeter";
import { StatusDot } from "@/components/ui/StatusDot";
import { Button } from "@/components/ui/Button";
import { WorkspaceSurface } from "@/components/ui/WorkspaceSurface";
import { HiveSectionTitle } from "@/components/workspace/HiveSectionTitle";
import { SectionPrimary } from "@/components/workspace/phone-primary";
import { SectionHead } from "@/components/workspace/SectionHead";
import { WorkspaceLoadError } from "@/components/workspace/WorkspaceLoadError";
import type { ChipRef } from "@/components/study/SourceChip";
import { personFirstName } from "@/lib/hives/firm-board";
import { useHiveChat } from "@/lib/hive-chat-context";
import { hiveDocumentsPath, hiveFindingsPath, hiveReportsPath, hiveRequestedItemsPath } from "@/lib/hive-routes";
import {
  PARENT_OVERVIEW_ACTIONS,
  parentGaps,
  parentMissingPreview,
  parentOverviewPrimary,
  parentOverviewSentence,
  parentQuestionLines,
  type ParentGapChecklistItem,
  type ParentGapFlags,
  type ParentGapStep,
  type ParentOverviewSummary,
} from "@/lib/parent-overview";
import { checkedLine, messagesWithLabel, professionalName } from "@/lib/ui-words";
import type { StudyLoadError } from "@/server/hives/hive-summary";

import {
  personalBoardRole,
  personalHiveRoster,
  proConversationClosedReason,
  type PersonalHiveRoster,
} from "./personal-hive-roster";

const STUDY_LINK =
  "inline-flex h-11 items-center justify-center rounded-button border border-line-strong bg-paper px-[13px] text-[13.5px] font-semibold text-ink no-underline hover:bg-hover min-[760px]:h-[34px]";

function CaseIndicator({ label, value, status }: { label: string; value: string; status: ReactNode }) {
  return (
    <div className="px-1 py-3">
      <p className="m-0 text-meta font-semibold text-ink-3">{label}</p>
      <p className="m-0 mt-1 font-brand text-[22px] font-semibold leading-none tabular-nums tracking-[-0.02em] text-ink">
        {value}
      </p>
      <div className="mt-1.5">{status}</div>
    </div>
  );
}

export type PersonalMissingItem = {
  id: string;
  title: string;
  chip: ChipRef | null;
  gapKind?: ParentGapStep["gapKind"];
  holderType?: string | null;
  requestMode?: ParentGapStep["requestMode"];
  when?: string | null;
  fromRequestList?: boolean;
  checklistId?: string | null;
  documentType?: string | null;
  spineId?: string | null;
};

export type PersonalCaseSummary = {
  hasStudy: boolean;
  documentsIn: number;
  /** Documents in the hive — the same count as the menu badge. Not `documentsIn`. */
  paperCount?: number;
  checklistSize: number | null;
  toReview: number;
  stillToCome: number;
  /** Open items of kind missing. Separate from still-to-come papers. */
  missingCount?: number;
  /** Set while papers are still being read. */
  reading?: { done: number; total: number } | null;
  study: { revisionNumber: number; acceptedLabel: string } | null;
};

export type PersonalUploadedDocument = {
  id: string;
  fileName: string;
  createdAt: string;
};

export type PersonalHiveBoardProps = {
  hive: Hive;
  assistantName: string;
  summary: PersonalCaseSummary | null;
  requests: readonly RequestItem[];
  uploadedDocuments: readonly PersonalUploadedDocument[];
  documentsLoadError?: { message: string; correlationId: string; retryable: boolean } | null;
  initialPeople: ConversationLoad;
  initialAsk: ConversationLoad;
  currentUserId: string;
  roster: PersonalHiveRoster;
  loadError: { message: string; correlationId: string; retryable: boolean } | null;
  studyLoadError: StudyLoadError | null;
  view: StudyView | null;
  sources: StudyViewSources | null;
  canonicalStudy: CanonicalStudy | null;
  coverageGaps: readonly CoverageGap[];
  documentPages?: Readonly<Record<string, number>>;
  missingItems?: readonly PersonalMissingItem[];
  checklist?: readonly ParentGapChecklistItem[];
  paperFlags?: ParentGapFlags | null;
  /** Customer questions. When omitted, the professional view is not used. */
  questions?: readonly string[];
  readingDocuments?: readonly ReadingDocument[];
};

export function PersonalHiveBoard({
  hive,
  assistantName,
  summary,
  requests,
  uploadedDocuments,
  documentsLoadError = null,
  initialPeople,
  initialAsk,
  currentUserId,
  roster: initialRoster,
  loadError,
  studyLoadError,
  view,
  sources,
  canonicalStudy,
  coverageGaps,
  documentPages,
  missingItems = [],
  checklist = [],
  paperFlags = null,
  questions,
  readingDocuments = [],
}: PersonalHiveBoardProps) {
  const [roster, setRoster] = useState(initialRoster);
  const [inviteOpen, setInviteOpen] = useState(false);
  const onRoster = useCallback(
    (data: unknown) => {
      setRoster(personalHiveRoster(data, currentUserId));
    },
    [currentUserId],
  );
  const role = personalBoardRole(hive, roster);
  const owner = role === "owner";
  const activeProfessional = role === "professional";
  const pendingProfessional = role === "pending-professional";
  const closed = proConversationClosedReason(
    roster,
    activeProfessional || pendingProfessional ? "professional" : "owner",
    !pendingProfessional,
  );
  const ownerName = roster.ownerName;
  const proName = roster.professionalName;
  const otherFirst = owner
    ? proName
      ? personFirstName(proName)
      : null
    : ownerName
      ? personFirstName(ownerName)
      : null;

  if (owner) {
    return (
      <ParentOverview
        hive={hive}
        summary={summary}
        requests={requests}
        documentsLoadError={documentsLoadError}
        initialPeople={initialPeople}
        currentUserId={currentUserId}
        inviteOpen={inviteOpen}
        setInviteOpen={setInviteOpen}
        onRoster={onRoster}
        otherFirst={otherFirst}
        closed={closed}
        studyLoadError={studyLoadError}
        loadError={loadError}
        missingItems={missingItems}
        checklist={checklist}
        paperFlags={paperFlags}
        questions={questions}
        readingDocuments={readingDocuments}
      />
    );
  }

  return (
    <main className="w-full min-w-0 pb-4" data-testid="personal-hive-board">
      <HiveSectionTitle section="board" />
      {loadError ? (
        <WorkspaceLoadError
          message={loadError.message}
          correlationId={loadError.correlationId}
          retryable={loadError.retryable}
        />
      ) : null}

      <section
        className="rounded-[20px] bg-paper p-5 shadow-paper sm:p-6"
        data-testid="personal-case-summary"
      >
        {summary ? (
          <div className="flex flex-col gap-4">
            <BoardStateBar
              counts={{
                needs: summary.toReview,
                changed: 0,
                missing: summary.stillToCome,
                checked: summary.documentsIn,
              }}
            />
          <div className="grid grid-cols-1 gap-2 min-[760px]:grid-cols-3">
            <CaseIndicator
              label="Documents"
              value={String(summary.documentsIn)}
              status={
                <div>
                  {summary.stillToCome > 0 ? (
                    <StatusDot state="missing" label={`${summary.stillToCome} still to come`} />
                  ) : summary.checklistSize != null &&
                    summary.checklistSize > 0 &&
                    summary.documentsIn >= summary.checklistSize ? (
                    <StatusDot state="checked" label="In" />
                  ) : (
                    <StatusDot state="grey" label={summary.documentsIn > 0 ? "Uploaded" : "None yet"} />
                  )}
                  {summary.checklistSize != null ? (
                    <div className="mt-2 max-w-[200px]">
                      <ProgressMeter received={summary.documentsIn} total={summary.checklistSize} />
                    </div>
                  ) : null}
                </div>
              }
            />
            <CaseIndicator
              label="To review"
              value={String(summary.toReview)}
              status={
                summary.toReview > 0 ? (
                  <StatusDot state="needs" label="To review" />
                ) : summary.hasStudy ? (
                  <StatusDot state="checked" label="Nothing to review" />
                ) : (
                  <StatusDot state="grey" label="None waiting" />
                )
              }
            />
            <CaseIndicator
              label="Checked"
              value={summary.study?.acceptedLabel || "—"}
              status={
                summary.hasStudy && summary.study ? (
                  <StatusDot state="checked" label="Read" />
                ) : (
                  <StatusDot state="grey" label="Not started" />
                )
              }
            />
          </div>
          </div>
        ) : (
          <p className="m-0 px-3.5 py-3 text-body text-ink-2">The case summary could not be loaded.</p>
        )}
        {studyLoadError ? (
          <div className="border-t border-line px-3.5 py-3">
            <WorkspaceLoadError
              message={studyLoadError.message}
              correlationId={studyLoadError.correlationId}
              retryable={studyLoadError.retryable}
            />
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-mist px-3.5 py-2.5">
          {summary?.hasStudy && summary.study?.acceptedLabel ? (
            <p className="m-0 text-[13px] text-ink-2">{checkedLine("parent", summary.study.acceptedLabel)}</p>
          ) : (
            <p className="m-0 text-[15px] text-ink-2">Your papers are still being read.</p>
          )}
          {summary?.hasStudy ? null : (
            <Link href={hiveDocumentsPath(hive.id)} className={STUDY_LINK}>
              Go to Your papers
            </Link>
          )}
        </div>
      </section>

      <div
        className="mt-5 grid grid-cols-1 items-start gap-6 min-[760px]:grid-cols-[minmax(240px,340px)_minmax(0,1fr)] min-[760px]:gap-5 min-[1480px]:grid-cols-[minmax(260px,0.9fr)_minmax(0,1.15fr)_minmax(0,1.15fr)] min-[1480px]:items-stretch"
        data-testid="personal-hive-workspace"
      >
        <div className="min-w-0" data-testid="personal-hive-work">
          <WorkspaceSurface
            title={activeProfessional ? "Requests" : "What we need from you"}
            detail={
              activeProfessional
                ? "Ask for papers and track what comes back."
                : `Your uploads, and requests from ${professionalName(proName ? personFirstName(proName) : null)}.`
            }
            tone="mist"
            className="h-full"
            testId="personal-my-work-surface"
            bodyClassName="px-3.5 pb-4 pt-1"
          >
          {activeProfessional ? (
            <MyWorkPanel
              hiveId={hive.id}
              viewer="staff"
              personal
              embedded
              currentUserId={currentUserId}
              initialRequests={requests}
              otherFirstName={otherFirst}
              className="mt-0"
            />
          ) : pendingProfessional ? (
            <p className="m-0 py-3 text-body text-ink-2" data-testid="personal-hive-join-note">
              Join this hive to ask {ownerName ? personFirstName(ownerName) : "the owner"} for documents.
            </p>
          ) : (
            <MyWorkPanel
              hiveId={hive.id}
              viewer="client"
              personal
              embedded
              currentUserId={currentUserId}
              initialRequests={requests}
              uploadedDocuments={uploadedDocuments}
              documentsLoadError={documentsLoadError}
              otherFirstName={otherFirst}
              className="mt-0"
            />
          )}
          <HiveBoardPeople
            hive={hive}
            currentUserId={currentUserId}
            canInvite={owner}
            viewerRole={owner ? "owner" : activeProfessional || pendingProfessional ? "professional" : undefined}
            onRoster={onRoster}
            showInviteButton={!owner || closed == null}
            inviteOpen={inviteOpen}
            onInviteOpenChange={setInviteOpen}
          />
          </WorkspaceSurface>
        </div>

        <HiveBoardMessaging
          hiveId={hive.id}
          firmless
          personal
          sharedClosed={closed}
          joinRequired={pendingProfessional}
          inviteAction={
            owner && closed != null ? (
              <button type="button" className={WORKSPACE_SECONDARY} onClick={() => setInviteOpen(true)}>
                Share with a professional
              </button>
            ) : null
          }
          peopleHint={
            owner
              ? `Shared with ${professionalName(proName ? personFirstName(proName) : null)}. Answers are not part of this conversation.`
              : `Shared with ${ownerName ? personFirstName(ownerName) : "the owner"}. Answers are not part of this conversation.`
          }
          assistantName={assistantName}
          currentUserId={currentUserId}
          initialPeople={initialPeople}
          initialAsk={initialAsk}
          teamMemberFirstName={owner && proName ? personFirstName(proName) : null}
          staffView={false}
          clientName={ownerName ?? hive.name}
          viewerIsClient={owner}
          hiveFirmId={null}
          studyView={view}
          studySources={sources}
          canonicalStudy={canonicalStudy}
          coverageGaps={coverageGaps}
          documentPages={documentPages}
        />
      </div>
    </main>
  );
}

const OVERVIEW_SENTENCE = "rounded-[12px] bg-mist p-4";
const OVERVIEW_SECTION = "border-t border-line min-[760px]:[&:nth-child(odd)]:border-r min-[760px]:[&:nth-child(odd)]:border-line min-[760px]:[&:nth-child(odd)]:pr-7 min-[760px]:[&:nth-child(even)]:pl-7";
const OVERVIEW_LINK = "inline-flex min-h-11 items-center text-[13px] text-blue-deep no-underline hover:underline";

function overviewCounts(
  summary: PersonalCaseSummary | null,
  gaps: { missingInside: readonly { id: string }[]; papersToCome: readonly { id: string }[] },
): ParentOverviewSummary {
  return {
    reading: Boolean(summary?.reading),
    documentsDone: summary?.reading?.done ?? 0,
    documentsTotal: summary?.reading?.total ?? 0,
    paperCount: summary?.paperCount ?? summary?.documentsIn ?? 0,
    missingInside: gaps.missingInside.length,
    toReview: summary?.toReview ?? 0,
    papersToCome: gaps.papersToCome.length,
  };
}

function OverviewHead({
  id,
  title,
  count,
  href,
  onSeeAll,
}: {
  id: string;
  title: string;
  count: number;
  href?: string;
  onSeeAll?: () => void;
}) {
  const label = `See all ${count}`;
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 id={id} className="m-0 text-[15px] font-semibold text-ink">
        {title}
      </h2>
      {count > 0 && href ? (
        <Link href={href} data-hit="44" className={OVERVIEW_LINK}>
          {label}
        </Link>
      ) : count > 0 && onSeeAll ? (
        <button type="button" data-hit="44" className={OVERVIEW_LINK} onClick={onSeeAll}>
          {label}
        </button>
      ) : null}
    </div>
  );
}

function overviewMeta(summary: PersonalCaseSummary | null): ReactNode {
  const papers = summary?.paperCount ?? summary?.documentsIn ?? 0;
  const checked = summary?.study?.acceptedLabel ? checkedLine("parent", summary.study.acceptedLabel) : null;
  return (
    <>
      {`Your hive · ${papers} papers`}
      {checked ? (
        <>
          {" · "}
          <span className="whitespace-nowrap">{checked}</span>
        </>
      ) : null}
    </>
  );
}

function ParentOverview({
  hive,
  summary,
  requests,
  documentsLoadError,
  initialPeople,
  currentUserId,
  inviteOpen,
  setInviteOpen,
  onRoster,
  otherFirst,
  closed,
  studyLoadError,
  loadError,
  missingItems,
  checklist,
  paperFlags,
  questions = [],
  readingDocuments = [],
}: {
  hive: Hive;
  summary: PersonalCaseSummary | null;
  requests: readonly RequestItem[];
  documentsLoadError: { message: string; correlationId: string; retryable: boolean } | null;
  initialPeople: ConversationLoad;
  currentUserId: string;
  inviteOpen: boolean;
  setInviteOpen: (open: boolean) => void;
  onRoster: (data: unknown) => void;
  otherFirst: string | null;
  closed: string | null;
  studyLoadError: StudyLoadError | null;
  loadError: { message: string; correlationId: string; retryable: boolean } | null;
  missingItems: readonly PersonalMissingItem[];
  checklist: readonly ParentGapChecklistItem[];
  paperFlags: ParentGapFlags | null;
  questions?: readonly string[];
  readingDocuments?: readonly ReadingDocument[];
}) {
  const gaps = parentGaps(
    missingItems.map((item) => ({
      id: item.id,
      kind: "missing",
      title: item.title,
      gapKind: item.gapKind,
      holderType: item.holderType,
      requestMode: item.requestMode,
      when: item.when,
      fromRequestList: item.fromRequestList,
      checklistId: item.checklistId,
      documentType: item.documentType,
      spineId: item.spineId,
    })),
    checklist,
    paperFlags,
  );
  const counts = overviewCounts(summary, gaps);
  const sentence = summary ? parentOverviewSentence(counts) : null;
  const questionLines = parentQuestionLines(questions.map((statement) => ({ statement })));
  const missingRows = parentMissingPreview(gaps.missingInside, gaps.papersToCome);
  const missingTotal = gaps.missingInside.length + gaps.papersToCome.length;
  const empty = !counts.reading && counts.paperCount <= 0 && !documentsLoadError && !loadError;
  useRefreshWhileReading(counts.reading);
  const primary = parentOverviewPrimary(counts);
  const primaryHref =
    primary === "missing"
      ? hiveFindingsPath(hive.id, "gaps")
      : primary === "review"
        ? hiveFindingsPath(hive.id, "review")
        : hiveReportsPath(hive.id);
  const chat = useHiveChat();
  const openRequests = buildMyWorkModel(requests.filter(isProRequest), "client", currentUserId).groups.find(
    (group) => group.key === "waiting_on_me",
  )?.requests ?? [];
  const latest = latestPersonMessage(initialPeople);
  const messagesTitle = messagesWithLabel("parent", otherFirst);

  return (
    <main className="flex w-full min-w-0 flex-col gap-6 pb-4" data-testid="personal-hive-board">
      <SectionHead
        meta={overviewMeta(summary)}
        action={
          <>
          <SectionAskButton />
          <HiveBoardPeople
            hive={hive}
            currentUserId={currentUserId}
            canInvite
            viewerRole="owner"
            onRoster={onRoster}
            appearance="avatars"
            inviteOpen={inviteOpen}
            onInviteOpenChange={setInviteOpen}
          />
          </>
        }
      />
      {loadError ? (
        <WorkspaceLoadError message={loadError.message} correlationId={loadError.correlationId} retryable={loadError.retryable} />
      ) : null}
      {documentsLoadError ? (
        <div data-testid="my-work-documents-error">
          <WorkspaceLoadError
            message={documentsLoadError.message}
            correlationId={documentsLoadError.correlationId}
            retryable={documentsLoadError.retryable}
          />
        </div>
      ) : null}
      {studyLoadError ? (
        <WorkspaceLoadError
          message={studyLoadError.message}
          correlationId={studyLoadError.correlationId}
          retryable={studyLoadError.retryable}
        />
      ) : null}
      {sentence ? (
        <section className={OVERVIEW_SENTENCE} data-testid="personal-case-summary">
          <p className="m-0 font-brand text-[22px] font-medium leading-[1.35] tracking-[-0.02em] text-ink min-[760px]:text-[24px]">
            {sentence}
          </p>
          {counts.reading ? (
            <ReadingProgress done={counts.documentsDone} total={counts.documentsTotal} documents={[...readingDocuments]} />
          ) : null}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <SectionPrimary label={PARENT_OVERVIEW_ACTIONS[primary]}>
            <Link href={primaryHref} className="inline-flex h-11 items-center justify-center rounded-button border border-blue-deep bg-blue-deep px-[13px] text-[15px] font-semibold text-paper no-underline hover:bg-blue-press min-[760px]:h-[34px] min-[760px]:text-[13.5px]">
              {PARENT_OVERVIEW_ACTIONS[primary]}
            </Link>
            </SectionPrimary>
            {primary === "report" ? null : (
              <Link href={hiveReportsPath(hive.id)} data-hit="44" className="inline-flex min-h-11 items-center text-[15px] font-semibold text-ink underline">
                Read the report
              </Link>
            )}
          </div>
        </section>
      ) : empty ? (
        <TabEmptyState kind="overview" audience="parent" hiveId={hive.id} testId="overview-empty" />
      ) : null}
      {empty ? null : (
      <div className="grid grid-cols-1 min-[760px]:grid-cols-2" data-testid="personal-hive-workspace">
        <section className={OVERVIEW_SECTION} aria-labelledby="overview-missing">
          <OverviewHead id="overview-missing" title="What's missing" count={missingTotal} href={hiveFindingsPath(hive.id, "gaps")} />
          {missingRows.length === 0 ? (
            <p className="m-0 mt-3 text-[15px] text-ink-2">Nothing is missing.</p>
          ) : (
            <ul className="m-0 mt-2 list-none p-0">
              {missingRows.map((row) => (
                <li key={row.id} className="flex items-center gap-3 border-b border-line py-2.5">
                  <span aria-hidden className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-todo-bg">
                    <span className="size-[7px] rounded-full bg-todo-fg" />
                  </span>
                  <span className="min-w-0 flex-1 text-[15px] text-ink">{row.title}</span>
                  {row.kind === "paper" ? <span className="shrink-0 text-[12px] text-ink-3">Paper</span> : null}
                </li>
              ))}
            </ul>
          )}
          {gaps.mightHelp.length > 0 ? (
            <p className="m-0 mt-2" data-testid="overview-might-help">
              <Link href={hiveRequestedItemsPath(hive.id)} className="inline-flex min-h-11 items-center text-[15px] text-blue-deep no-underline hover:underline">
                {gaps.mightHelp.length === 1 ? "1 more paper might help" : `${gaps.mightHelp.length} more papers might help`}
              </Link>
            </p>
          ) : null}
        </section>
        <section className={OVERVIEW_SECTION} aria-labelledby="overview-questions">
          <OverviewHead id="overview-questions" title="Questions to ask" count={questionLines.length} href={hiveReportsPath(hive.id)} />
          {questionLines.length > 0 ? (
            <ol className="m-0 mt-2 list-none p-0">
              {questionLines.slice(0, 3).map((question, index) => (
                <li key={question} className="flex gap-2 border-b border-line py-2.5 text-[15px] text-ink">
                  <span className="w-5 shrink-0 tabular-nums text-ink-3">{index + 1}</span>
                  <span className="min-w-0">{question}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="m-0 mt-3 text-[15px] text-ink-2">Your report lists the questions to ask.</p>
          )}
        </section>
        <section className={OVERVIEW_SECTION} aria-labelledby="overview-requests">
          <OverviewHead id="overview-requests" title="What we need from you" count={openRequests.length} href={hiveRequestedItemsPath(hive.id)} />
          {openRequests.length === 0 ? (
            <p className="m-0 mt-3 text-[15px] text-ink-2">Nothing needed from you right now.</p>
          ) : (
            <>
              <ul className="m-0 mt-2 list-none p-0">
                {openRequests.slice(0, 3).map((row) => (
                  <li key={row.id} className="border-b border-line py-2.5 text-[15px] text-ink">
                    {row.title}
                  </li>
                ))}
              </ul>
              <p className="m-0 mt-3 text-[15px] text-ink-2">Everything else is in.</p>
            </>
          )}
        </section>
        <section className={OVERVIEW_SECTION} aria-labelledby="overview-messages" data-testid="personal-pro-panel">
          <OverviewHead
            id="overview-messages"
            title={messagesTitle}
            count={messageCount(initialPeople)}
            onSeeAll={() => chat?.openMessages()}
          />
          {closed ? (
            <p className="m-0 mt-3 text-[15px] text-ink-2" data-testid="hive-pro-conversation-closed">
              {closed}
            </p>
          ) : latest.message ? (
            <div className="mt-2">
              <p className="m-0 border-b border-line py-2.5 text-[15px] text-ink">{latest.message.body}</p>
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
      </div>
      )}
    </main>
  );
}

function messageCount(load: ConversationLoad): number {
  if (!load.ok) return 0;
  return load.page.messages.filter((message) => message.authorKind === "person").length;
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
