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
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";

import { ReadingProgress, useRefreshWhileReading, type ReadingDocument } from "@/components/hives/reading-progress";
import { TabEmptyState } from "@/components/tab-empty-state";

import { QUIET_LINK_CLASS, WORKSPACE_SECONDARY } from "@/components/button-classes";
import { SectionAskButton } from "@/components/hives/AskDrawer";
import { HiveBoardMessaging } from "@/components/hives/HiveBoardMessaging";
import { HiveBoardPeople } from "@/components/hives/HiveBoardPeople";
import { MyWorkPanel } from "@/components/hives/MyWorkPanel";
import type { ConversationLoad } from "@/components/hives/useHiveConversation";
import { BoardStateBar } from "@/components/home/BoardStateBar";
import { ProgressMeter } from "@/components/ui/ProgressMeter";
import { StatusDot } from "@/components/ui/StatusDot";
import { Button } from "@/components/ui/Button";
import { WorkspaceSurface } from "@/components/ui/WorkspaceSurface";
import { HiveSectionTitle } from "@/components/workspace/HiveSectionTitle";
import { useHiveHeaderSlots, useHiveHeadMeta } from "@/components/workspace/hive-header-actions";
import { SectionPrimary } from "@/components/workspace/phone-primary";
import { SectionHead } from "@/components/workspace/SectionHead";
import { WorkspaceLoadError } from "@/components/workspace/WorkspaceLoadError";
import { fileTitleWithoutExtension, isGenericPaperName, paperChipName } from "@/components/study/document-labels";
import { LEAD_NUMBERS_WELL } from "@/components/ui/frame-marks";
import type { ChipRef } from "@/components/study/SourceChip";
import { SourceRef } from "@/components/ui/SourceRef";
import { personFirstName } from "@/lib/hives/firm-board";
import { hiveDocumentsPath, hiveFindingsPath, hiveReportsPath, hiveRequestedItemsPath } from "@/lib/hive-routes";
import {
  PARENT_OVERVIEW_ACTIONS,
  PARENT_OVERVIEW_LEAD_FALLBACK,
  askHolderPhrase,
  homeLikeLabel,
  papersAskHeading,
  openRequestAskedNote,
  parentGaps,
  parentOverviewLead,
  parentOverviewPrimary,
  parentOverviewSentence,
  parentQuestionLines,
  presentParentPapers,
  type ParentGapChecklistItem,
  type ParentGapFlags,
  type ParentGapStep,
  type ParentOverviewSummary,
  type ParentPackDocument,
} from "@/lib/parent-overview";
import { uploadSourceDocument } from "@/lib/source-documents-client";
import type { PersonalHiveStarter } from "@/lib/personal-hive-starter";
import { checkedLine, professionalName } from "@/lib/ui-words";
import type { StudyLoadError } from "@/server/hives/hive-summary";

import { InviteSentLine, ProfessionalOverview } from "./PeopleAccess";
import {
  personalBoardRole,
  personalHiveRoster,
  proConversationClosedReason,
  type PersonalHiveRoster,
} from "./personal-hive-roster";
import { parsePeopleList, type PeopleList } from "@/lib/people-list";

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
  /** Pack document rows, with mode, priority, why, and holder filled from the newest edition when needed. */
  paperCatalog?: readonly ParentPackDocument[];
  /** Customer report, used only for the opening sentences. */
  customerReport?: StudyView | null;
  customerReportSources?: StudyViewSources | null;
  /** Owner, personal hive, before the first study. Display only. */
  starter?: PersonalHiveStarter | null;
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
  paperCatalog = [],
  customerReport = null,
  customerReportSources = null,
  starter = null,
}: PersonalHiveBoardProps) {
  const [roster, setRoster] = useState(initialRoster);
  const [peopleList, setPeopleList] = useState<PeopleList | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const onRoster = useCallback(
    (data: unknown) => {
      setPeopleList(parsePeopleList(data));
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
        currentUserId={currentUserId}
        inviteOpen={inviteOpen}
        setInviteOpen={setInviteOpen}
        onRoster={onRoster}
        otherFirst={otherFirst}
        professionalName={proName}
        peopleList={peopleList}
        hasProfessional={roster.professionalJoined}
        studyLoadError={studyLoadError}
        loadError={loadError}
        missingItems={missingItems}
        checklist={checklist}
        paperFlags={paperFlags}
        questions={questions}
        readingDocuments={readingDocuments}
        paperCatalog={paperCatalog}
        customerReport={customerReport}
        customerReportSources={customerReportSources}
        starter={summary?.hasStudy ? null : starter}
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
const COLUMN_LINK = "text-[13px] text-blue-deep no-underline hover:underline";
const PRIMARY_LINK =
  "inline-flex h-[44px] items-center justify-center rounded-button border border-blue-deep bg-blue-deep px-[14px] text-[14px] font-semibold text-paper no-underline hover:bg-blue-press min-[760px]:h-[36px]";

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

function ColumnHead({ id, title, count, href }: { id: string; title: string; count: number; href?: string }) {
  return (
    <div className="mb-[6px] flex items-baseline justify-between gap-3 border-t border-line pt-[14px]">
      <h2 id={id} className="m-0 text-[15px] font-semibold text-ink">
        {title}
      </h2>
      {count > 0 && href ? (
        <Link href={href} data-hit="44" className={COLUMN_LINK}>
          {`See all ${count}`}
        </Link>
      ) : null}
    </div>
  );
}

function TodoDot() {
  return (
    <span aria-hidden className="mt-[3px] inline-flex size-[16px] shrink-0 items-center justify-center rounded-full bg-todo-bg">
      <span className="size-[6px] rounded-full bg-todo-fg" />
    </span>
  );
}

function sourceDocument(
  sources: StudyViewSources,
  id: string,
): { fileName?: string; typeInPlainWords?: string | null } | undefined {
  return (
    sources.documents[id] ??
    sources.documents[id.toLowerCase()] ??
    Object.entries(sources.documents).find(([key]) => key.toLowerCase() === id.toLowerCase())?.[1]
  );
}

function packTypeLabel(
  typeInPlainWords: string | null | undefined,
  fileName: string | null | undefined,
  catalog: readonly ParentPackDocument[],
): string | null {
  const candidates = [typeInPlainWords ?? "", fileTitleWithoutExtension(fileName)];
  for (const candidate of candidates) {
    const key = candidate.trim().toLowerCase();
    if (key === "" || isGenericPaperName(key)) continue;
    const hit = catalog.find((row) =>
      [row.document, row.plainLabel ?? "", ...row.aliases].some((name) => name.trim().toLowerCase() === key),
    );
    const label = hit?.document.trim() ?? "";
    if (label !== "" && !isGenericPaperName(label)) return label;
  }
  return null;
}

function leadChipRefs(
  factIds: readonly string[],
  sources: StudyViewSources | null,
  catalog: readonly ParentPackDocument[],
): ChipRef[] {
  if (!sources) return [];
  const seen = new Set<string>();
  const chips: ChipRef[] = [];
  for (const id of factIds) {
    const ref = sources.facts[id];
    if (!ref) continue;
    const key = `${ref.sourceDocumentId.toLowerCase()}:${ref.pageNumber}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const entry = sourceDocument(sources, ref.sourceDocumentId);
    const shortLabel = paperChipName({
      typeInPlainWords: entry?.typeInPlainWords,
      packTypeLabel: packTypeLabel(entry?.typeInPlainWords, entry?.fileName, catalog),
      fileName: entry?.fileName,
    });
    chips.push({
      sourceDocumentId: ref.sourceDocumentId,
      pageNumber: ref.pageNumber,
      quote: ref.quote,
      factIds: [id],
      shortLabel,
    });
  }
  return chips;
}

function LeadSentence({ text, chips }: { text: string; chips: readonly ChipRef[] }) {
  if (chips.length === 0) return <>{text} </>;
  const marks = chips.map((chip) => <SourceRef key={`${chip.sourceDocumentId}:${chip.pageNumber}`} chip={chip} />);
  const match = /^(.*\S)(\s+)(\S+?)([.!?])$/.exec(text);
  if (!match) {
    return (
      <>
        {text} {marks}{" "}
      </>
    );
  }
  return (
    <>
      {match[1]}{" "}
      <span className="whitespace-nowrap">
        {match[3]} {marks}
        {match[4]}
      </span>{" "}
    </>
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

function overviewMetaKey(summary: PersonalCaseSummary | null): string {
  const papers = summary?.paperCount ?? summary?.documentsIn ?? 0;
  return `${papers}|${summary?.study?.acceptedLabel ?? ""}`;
}

function InvitePeopleIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" />
      <circle cx="17" cy="9" r="2.6" />
      <path d="M15.8 14.2c2.3.2 4 1.8 4.6 4.6" />
    </svg>
  );
}

function InviteProfessionalCard({ onInvite, sent }: { onInvite: () => void; sent: ReactNode }) {
  return (
    <div
      className="mt-4 flex flex-wrap items-center gap-4 rounded-[12px] bg-blue-wash px-4 py-[14px] min-[760px]:px-5 min-[760px]:py-4"
      data-testid="overview-invite"
    >
      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-paper text-blue-deep">
        <InvitePeopleIcon />
      </span>
      <div className="min-w-0 flex-1 basis-[220px]">
        <b className="block text-[16px] font-semibold text-ink">Share</b>
        <span className="mt-0.5 block text-[14px] text-ink-2">
          <span className="min-[760px]:hidden">Someone you trust, or a professional.</span>
          <span className="hidden min-[760px]:inline">Someone you trust, or a professional. You can message them here once they join.</span>
        </span>
        {sent}
      </div>
      <Button
        variant="outline"
        className="w-full min-[760px]:w-auto min-[760px]:!h-9 min-[760px]:!min-h-9"
        onClick={onInvite}
      >
        Share
      </Button>
    </div>
  );
}

function CountCell({
  name,
  value,
  label,
  short,
  coral = false,
}: {
  name: "read" | "ask" | "home";
  value: number;
  label: string;
  short: string;
  coral?: boolean;
}) {
  return (
    <div
      data-count={name}
      className="min-w-0 flex-1 border-line min-[1100px]:border-b min-[1100px]:px-[18px] min-[1100px]:py-[11px] min-[1100px]:last:border-b-0"
    >
      <span
        className={`block font-brand text-[20px] font-semibold leading-none min-[1100px]:text-[22px] ${coral ? "text-coral-deep" : "text-ink"}`}
      >
        {value}
      </span>
      <span className="mt-0.5 block text-[12px] text-ink">
        <span className="min-[1100px]:hidden">{short}</span>
        <span className="hidden min-[1100px]:inline">{label}</span>
      </span>
    </div>
  );
}

function OverviewCounts({
  papersRead,
  ask,
  home,
  holder,
}: {
  papersRead: number;
  ask: number;
  home: number;
  holder: string | null;
}) {
  const askLabel = holder ? `to ask ${holder} for` : ask === 1 ? "paper to ask for" : "papers to ask for";
  const readLabel = papersRead === 1 ? "paper read" : "papers read";
  return (
    <div
      data-testid="overview-counts"
      className={LEAD_NUMBERS_WELL}
    >
      <CountCell name="read" value={papersRead} label={readLabel} short="read" />
      <CountCell name="ask" value={ask} label={askLabel} short="to ask for" coral />
      {home > 0 ? <CountCell name="home" value={home} label="you may have at home" short="at home" /> : null}
    </div>
  );
}

function ParentOverview({
  hive,
  summary,
  requests,
  documentsLoadError,
  currentUserId,
  inviteOpen,
  setInviteOpen,
  onRoster,
  otherFirst,
  professionalName,
  peopleList,
  hasProfessional,
  studyLoadError,
  loadError,
  missingItems,
  checklist,
  paperFlags,
  questions = [],
  readingDocuments = [],
  paperCatalog = [],
  customerReport = null,
  customerReportSources = null,
  starter = null,
}: {
  hive: Hive;
  summary: PersonalCaseSummary | null;
  requests: readonly RequestItem[];
  documentsLoadError: { message: string; correlationId: string; retryable: boolean } | null;
  currentUserId: string;
  inviteOpen: boolean;
  setInviteOpen: (open: boolean) => void;
  onRoster: (data: unknown) => void;
  otherFirst: string | null;
  professionalName: string | null;
  peopleList: PeopleList | null;
  hasProfessional: boolean;
  studyLoadError: StudyLoadError | null;
  loadError: { message: string; correlationId: string; retryable: boolean } | null;
  missingItems: readonly PersonalMissingItem[];
  checklist: readonly ParentGapChecklistItem[];
  paperFlags: ParentGapFlags | null;
  questions?: readonly string[];
  readingDocuments?: readonly ReadingDocument[];
  paperCatalog?: readonly ParentPackDocument[];
  customerReport?: StudyView | null;
  customerReportSources?: StudyViewSources | null;
  starter?: PersonalHiveStarter | null;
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
  const readingSentence = counts.reading && summary ? parentOverviewSentence(counts) : null;
  const questionLines = parentQuestionLines(questions.map((statement) => ({ statement })));
  const askRows = presentParentPapers(gaps.papersToCome, paperCatalog);
  const homeRows = presentParentPapers(gaps.mightHelp, paperCatalog);
  const shownAsk = askRows.slice(0, 3);
  const moreAsk = askRows.length - shownAsk.length;
  const holder = askHolderPhrase(askRows);
  const lead = parentOverviewLead(customerReport);
  const like = homeLikeLabel(homeRows);
  const showLead = !counts.reading && counts.paperCount > 0;
  const empty = !counts.reading && counts.paperCount <= 0 && !documentsLoadError && !loadError;
  const showStarter = starter != null && !summary?.hasStudy;
  useRefreshWhileReading(counts.reading);
  const primary = parentOverviewPrimary(counts);
  const primaryHref =
    counts.papersToCome > 0
      ? hiveRequestedItemsPath(hive.id)
      : primary === "review"
        ? hiveFindingsPath(hive.id, "review")
        : hiveReportsPath(hive.id);
  const openRequestItems = requests.filter(isProRequest);
  const openRequests = buildMyWorkModel(openRequestItems, "client", currentUserId).groups.find(
    (group) => group.key === "waiting_on_me",
  )?.requests ?? [];
  const openRequestKeys = openRequestItems
    .filter((item) => openRequests.some((row) => row.id === item.id))
    .map((item) => ({ title: item.title, packRowKey: item.packRowKey }));
  const documentsHref = hiveRequestedItemsPath(hive.id);
  const showColumns = !counts.reading && !empty && !showStarter;
  const homeCount = homeRows.length;
  const homeNoun = homeCount === 1 ? "paper" : "papers";
  const inHiveHead = useHiveHeaderSlots() != null;
  useHiveHeadMeta(inHiveHead ? overviewMetaKey(summary) : "", inHiveHead ? overviewMeta(summary) : null);
  const inviteCard = !counts.reading && !hasProfessional ? (
    <InviteProfessionalCard
      onInvite={() => setInviteOpen(true)}
      sent={peopleList ? <InviteSentLine hiveId={hive.id} list={peopleList} /> : null}
    />
  ) : null;
  const professionalSpot = !counts.reading && hasProfessional ? (
    <ProfessionalOverview
      hiveId={hive.id}
      viewerId={currentUserId}
      list={
        peopleList ?? {
          people: professionalName
            ? [
                {
                  userId: "00000000-0000-4000-8000-0000000000aa",
                  role: "professional",
                  state: "active",
                  displayName: professionalName,
                  email: null,
                  joined: true,
                  joinedAt: null,
                  lastActiveAt: null,
                },
              ]
            : [],
          pendingInvitations: [],
        }
      }
    />
  ) : null;

  return (
    <main className="flex w-full min-w-0 flex-col pb-4" data-testid="personal-hive-board">
      {inHiveHead ? (
        <SectionAskButton />
      ) : (
        <SectionHead meta={overviewMeta(summary)} action={<SectionAskButton />} />
      )}
      <HiveBoardPeople
        hive={hive}
        currentUserId={currentUserId}
        canInvite
        viewerRole="owner"
        onRoster={onRoster}
        appearance="dialog"
        showInviteButton={false}
        inviteOpen={inviteOpen}
        onInviteOpenChange={setInviteOpen}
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
      {showStarter && starter ? <FirstHiveIntro hiveId={hive.id} starter={starter} /> : null}
      {readingSentence ? (
        <section className={`${OVERVIEW_SENTENCE} mt-[22px]`} data-testid="personal-case-summary">
          <p className="m-0 font-brand text-[22px] font-medium leading-[1.35] tracking-[-0.02em] text-ink min-[760px]:text-[24px]">
            {readingSentence}
          </p>
          <ReadingProgress done={counts.documentsDone} total={counts.documentsTotal} documents={[...readingDocuments]} />
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <SectionPrimary label={PARENT_OVERVIEW_ACTIONS[primary]}>
              <Link href={primaryHref} className={PRIMARY_LINK}>
                {PARENT_OVERVIEW_ACTIONS[primary]}
              </Link>
            </SectionPrimary>
            {primary === "report" ? null : (
              <Link href={hiveReportsPath(hive.id)} data-hit="44" className="font-semibold text-ink underline">
                Read the report
              </Link>
            )}
          </div>
        </section>
      ) : showLead ? (
        <section
          className="mt-[22px] grid grid-cols-1 overflow-hidden rounded-[14px] border border-line bg-paper min-[1100px]:grid-cols-[minmax(0,1fr)_210px]"
          data-testid="personal-case-summary"
        >
          <div className="order-1 px-4 py-4 min-[1100px]:px-[22px] min-[1100px]:pb-0 min-[1100px]:pt-[18px]">
            <p className="m-0 text-[12.5px] font-semibold text-ink-3">What we found</p>
            <p className="m-0 mt-1.5 font-brand text-[16.5px] font-medium leading-[1.5] text-ink min-[1100px]:text-[17px]">
              {lead.fallback
                ? PARENT_OVERVIEW_LEAD_FALLBACK
                : lead.sentences.map((sentence) => (
                    <LeadSentence
                      key={sentence.text}
                      text={sentence.text}
                      chips={leadChipRefs(sentence.factIds, customerReportSources, paperCatalog)}
                    />
                  ))}
            </p>
          </div>
          <OverviewCounts
            papersRead={counts.paperCount}
            ask={askRows.length}
            home={homeRows.length}
            holder={holder}
          />
          <div className="order-3 flex items-center gap-4 px-4 pb-4 min-[1100px]:col-start-1 min-[1100px]:px-[22px] min-[1100px]:pb-[18px] min-[1100px]:pt-3.5">
            <SectionPrimary label={PARENT_OVERVIEW_ACTIONS[primary]}>
              <Link href={primaryHref} className={PRIMARY_LINK}>
                {PARENT_OVERVIEW_ACTIONS[primary]}
              </Link>
            </SectionPrimary>
            {primary === "report" ? null : (
              <Link href={hiveReportsPath(hive.id)} data-hit="44" className="font-semibold text-ink underline">
                Read the report
              </Link>
            )}
          </div>
        </section>
      ) : empty && !showStarter ? (
        <TabEmptyState kind="overview" audience="parent" hiveId={hive.id} testId="overview-empty" />
      ) : null}
      {inviteCard}
      {professionalSpot}
      {showColumns && openRequests.length > 0 ? (
        <section className="mt-[28px]" aria-labelledby="overview-requests" data-testid="overview-requests">
          <ColumnHead id="overview-requests" title="What we need from you" count={openRequests.length} href={documentsHref} />
          <ul className="m-0 list-none p-0">
            {openRequests.slice(0, 3).map((row) => (
              <li key={row.id} className="flex gap-[12px] border-b border-line py-[11px]">
                <TodoDot />
                <span className="min-w-0 flex-1 text-[15px] font-medium text-ink">{row.title}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {showColumns ? (
        <div className="mt-[22px] grid grid-cols-1 min-[760px]:mt-[28px] min-[760px]:grid-cols-2" data-testid="personal-hive-workspace">
          <section className="max-[759px]:mb-[22px] min-[760px]:border-r min-[760px]:border-line min-[760px]:pr-[28px]" aria-labelledby="overview-missing">
            <ColumnHead id="overview-missing" title={papersAskHeading(holder)} count={askRows.length} href={documentsHref} />
            {askRows.length === 0 ? (
              <p className="m-0 mt-3 text-[15px] text-ink-2">Nothing to ask for right now.</p>
            ) : (
              <>
                {shownAsk.every((row) => row.priority === 1) ? (
                  <p className="mb-[2px] mt-[14px] text-[12px] font-semibold uppercase tracking-[0.04em] text-ink-3">Most important</p>
                ) : null}
                <ul className="m-0 list-none p-0">
                  {shownAsk.map((row) => {
                    const source = gaps.papersToCome.find((item) => item.id === row.id);
                    const asked = source ? openRequestAskedNote(source, paperCatalog, openRequestKeys, otherFirst) : null;
                    const side = asked || row.holder || null;
                    return (
                    <li key={row.id} className="flex gap-[12px] border-b border-line py-[11px]">
                      <TodoDot />
                      <div className="min-w-0 flex-1">
                        <span className="block text-[15px] font-medium text-ink">{row.title}</span>
                        {row.why ? <span className="mt-[2px] block text-[13px] text-ink-2">{row.why}</span> : null}
                      </div>
                      {side ? (
                        <span className={`mt-[3px] hidden shrink-0 text-[12.5px] min-[760px]:block ${asked ? "text-ink-2" : "text-ink-3"}`}>
                          {side}
                        </span>
                      ) : null}
                    </li>
                    );
                  })}
                </ul>
                {moreAsk > 0 ? (
                  <Link href={documentsHref} data-hit="44" className="mt-[11px] block text-[14px] text-blue-deep no-underline hover:underline">
                    {`${moreAsk} more to ask for`}
                  </Link>
                ) : null}
              </>
            )}
            {homeCount > 0 ? (
              <div className="mt-[16px] flex items-center justify-between gap-[12px] rounded-[10px] border border-line px-[14px] py-[12px] text-[14px] text-ink-2" data-testid="overview-might-help">
                <span>
                  {`${homeCount} ${homeNoun} you may have at home`}
                  {like ? <span className="max-[759px]:hidden">{`, like ${like}`}</span> : null}
                </span>
                <Link href={documentsHref} data-hit="44" className="shrink-0 whitespace-nowrap font-normal text-blue-deep no-underline hover:underline">
                  See them
                </Link>
              </div>
            ) : null}
          </section>
          <section className="min-[760px]:pl-[28px]" aria-labelledby="overview-questions">
            <ColumnHead id="overview-questions" title="Questions to ask" count={questionLines.length} href={hiveReportsPath(hive.id)} />
            {questionLines.length > 0 ? (
              <ol className="m-0 list-none p-0">
                {questionLines.slice(0, 3).map((question, index) => (
                  <li key={question} className="flex gap-[10px] border-b border-line py-[11px] text-[15px] text-ink">
                    <span className="w-5 shrink-0 tabular-nums text-ink-3">{index + 1}</span>
                    <span className="min-w-0">{question}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="m-0 mt-3 text-[15px] text-ink-2">Your report lists the questions to ask.</p>
            )}
          </section>
        </div>
      ) : null}
    </main>
  );
}

const LOOKS_LIKE_KEY = "hiveforyou.looks-like.";

function FirstHiveIntro({ hiveId, starter }: { hiveId: string; starter: PersonalHiveStarter }) {
  const storageKey = `${LOOKS_LIKE_KEY}${hiveId}`;
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    try {
      setHidden(window.localStorage.getItem(storageKey) === "1");
    } catch {
      setHidden(false);
    }
  }, [storageKey]);

  return (
    <div className="mt-[22px]">
      {hidden ? null : (
        <div
          className="flex flex-wrap items-center gap-3 rounded-[14px] border border-line bg-mist px-4 py-3"
          data-testid="looks-like"
        >
          <p className="m-0 min-w-[220px] flex-1 text-[15px] text-ink">
            <b className="font-semibold">Looks like</b>
            {` a ${starter.label} question. We'll check once your papers are read.`}
          </p>
          <button
            type="button"
            className={QUIET_LINK_CLASS}
            onClick={() => {
              try {
                window.localStorage.setItem(storageKey, "1");
              } catch {
                // The line still closes for this visit when storage is blocked.
              }
              setHidden(true);
            }}
          >
            Got it
          </button>
        </div>
      )}
      {starter.papers.length > 0 ? (
        <section className="mt-6" aria-labelledby="usual-papers" data-testid="usual-papers">
          <h2 id="usual-papers" className="m-0 font-brand text-[19px] font-semibold text-ink">
            Papers that usually help
          </h2>
          <ul className="m-0 mt-2.5 list-none overflow-hidden rounded-[14px] border border-line p-0">
            {starter.papers.map((paper) => (
              <li key={paper.id} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0">
                <div className="min-w-0 flex-1">
                  <p className="m-0 text-[15px] font-medium text-ink">{paper.label}</p>
                  {paper.why ? <p className="m-0 mt-0.5 text-[13px] text-ink-2">{paper.why}</p> : null}
                </div>
                <FirstHiveAdd hiveId={hiveId} title={paper.label} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function FirstHiveAdd({ hiveId, title }: { hiveId: string; title: string }) {
  const inputId = useId();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="shrink-0">
      <input
        id={inputId}
        type="file"
        accept=".pdf,.png,.jpg,.jpeg,.docx"
        className="sr-only"
        aria-label={`Add ${title}`}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          setError(null);
          void uploadSourceDocument(hiveId, { file, clientRequestId: crypto.randomUUID() })
            .then(() => router.refresh())
            .catch(() => setError("That file didn't upload. Try again."));
        }}
      />
      <button type="button" className={WORKSPACE_SECONDARY} onClick={() => document.getElementById(inputId)?.click()}>
        Add
      </button>
      {error ? (
        <p role="alert" className="m-0 mt-1 text-[13px] text-coral-deep">
          {error}
        </p>
      ) : null}
    </div>
  );
}

