"use client";

import type { Hive, ListFirmResponse } from "@hiveforyou/contracts";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, type ReactNode } from "react";

import type { StartingView } from "@/lib/auth/profile";
import { showsFirmThreePane } from "@/lib/hives/firm-board";
import { hiveSectionFromPathname, type HiveWorkspaceSection } from "@/lib/hive-routes";
import { useHiveHeaderWorkspace } from "@/components/app-header";
import { HiveChatProvider, useHiveChat, type HiveChatConfig } from "@/lib/hive-chat-context";
import { buildHiveChatConfig } from "@/lib/build-hive-chat-config";

import type { ConversationLoad } from "@/components/hives/useHiveConversation";

import { uiAudienceForHive } from "@/lib/ui-words";

import { HiveMenuRail } from "./HiveMenuRail";
import { HivePhoneTabs } from "./HivePhoneTabs";
import { HiveSidebar, type StudyRailRevision } from "./HiveSidebar";
import { HiveHeaderSlotsProvider } from "./hive-header-actions";
import { HiveWorkspaceHead } from "./HiveWorkspaceHead";
import { PhoneActionBar, PhonePrimaryProvider } from "./phone-primary";
import { WorkspaceChromeProvider } from "./workspace-context";
import type { HiveSidebarCounts } from "./sidebar-counts";

export const HIVE_PAGE_COLUMN = "mx-auto flex w-full max-w-[1080px] flex-col";

/** Shared main column for every hive section. The page column inside it is centred. */
export const HIVE_MAIN_FRAME =
  "flex w-full flex-1 flex-col gap-4 px-4 py-5 min-[1100px]:px-8 min-[1100px]:py-7 min-[1100px]:pb-16";

/** One white sheet on tablet and desktop. Phones are edge to edge, with no border. */
export const HIVE_WORK_PANEL =
  "hive-work-panel flex min-h-0 w-full flex-1 flex-col overflow-y-auto bg-paper [scrollbar-gutter:stable] max-[759px]:rounded-none max-[759px]:border-0 min-[760px]:rounded-[14px] min-[760px]:border min-[760px]:border-line-strong";

export type WorkspaceShellProps = {
  hive: Hive;
  startingView: StartingView;
  summaryFailedCorrelationId?: string | null;
  counts: HiveSidebarCounts;
  firm: ListFirmResponse | null;
  currentUserId: string | null;
  assigneeLabel: string | null;
  assigneeTitle?: string | null;
  assistantName: string;
  studyRevision?: StudyRailRevision | null;
  summaryLoaded?: boolean;
  documentCount?: number | null;
  initialAssistant: ConversationLoad;
  initialClientAssistant?: ConversationLoad | null;
  chatConfig?: HiveChatConfig;
  viewerDisplayName?: string | null;
  /** Kept for gallery callers. Every page uses `HIVE_PAGE_COLUMN`. */
  workspaceWidth?: "board";
  /** Gallery pages pass the section. A real hive route reads it from the path. */
  section?: HiveWorkspaceSection;
  children: ReactNode;
};

export function WorkspaceShell({
  hive,
  startingView,
  summaryFailedCorrelationId = null,
  counts,
  currentUserId,
  assigneeLabel,
  assistantName,
  documentCount = null,
  initialAssistant,
  initialClientAssistant = null,
  chatConfig: chatConfigProp,
  viewerDisplayName = null,
  section: sectionOverride,
  children,
}: WorkspaceShellProps) {
  const pathname = usePathname() ?? "";
  const section: HiveWorkspaceSection = sectionOverride ?? hiveSectionFromPathname(pathname, hive.id) ?? "board";
  const setWorkspace = useHiveHeaderWorkspace()?.setWorkspace;
  const staffView = showsFirmThreePane(hive);
  const clientFirmHive =
    hive.kind === "client" && Boolean(hive.firmId) && hive.membershipRole === "client";
  const audience = uiAudienceForHive(hive, startingView);

  const chatConfig = useMemo(
    () =>
      chatConfigProp ??
      buildHiveChatConfig({
        hive,
        staffView,
        assigneeLabel,
        currentUserId,
        assistantName,
        initialAssistant,
        initialClientAssistant,
        documentCount,
        viewerDisplayName,
      }),
    [
      assistantName,
      assigneeLabel,
      chatConfigProp,
      currentUserId,
      documentCount,
      hive,
      initialAssistant,
      initialClientAssistant,
      staffView,
      viewerDisplayName,
    ],
  );

  useEffect(() => {
    if (!setWorkspace) return;
    setWorkspace({
      hiveId: hive.id,
      hiveName: hive.name,
      hiveKind: hive.kind,
      section,
      startingView,
      staffView,
      assistantName,
      clientViewer: chatConfig.audience === "client",
    });
    return () => setWorkspace(null);
  }, [
    assistantName,
    chatConfig.audience,
    hive.id,
    hive.kind,
    hive.name,
    section,
    setWorkspace,
    staffView,
    startingView,
  ]);

  useEffect(() => {
    if (summaryFailedCorrelationId) {
      console.error("hive.summary.failed", { correlationId: summaryFailedCorrelationId, hiveId: hive.id });
    }
  }, [hive.id, summaryFailedCorrelationId]);

  const parentChat = useHiveChat();
  const hasParentChatForHive = parentChat?.config.hiveId === hive.id;
  const wrapChat = (node: ReactNode) =>
    hasParentChatForHive ? node : <HiveChatProvider config={chatConfig}>{node}</HiveChatProvider>;

  if (clientFirmHive) {
    return wrapChat(
      <WorkspaceChromeProvider audience={audience}>
        <div className="flex min-h-full flex-1 flex-col bg-mist">
          <div className="mx-auto flex w-full max-w-[460px] flex-1 flex-col px-5 pb-[120px] pt-[22px]">
            {children}
          </div>
        </div>
      </WorkspaceChromeProvider>,
    );
  }

  const menuProps = {
    hive,
    startingView,
    active: section,
    counts,
    assigneeLabel,
    assistantName,
  };

  return wrapChat(
    <WorkspaceChromeProvider audience={audience}>
      <PhonePrimaryProvider>
        <HiveHeaderSlotsProvider>
        <div className="hv flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-canvas min-[760px]:grid min-[760px]:grid-cols-[72px_minmax(0,1fr)] min-[1100px]:grid min-[1100px]:grid-cols-[232px_minmax(0,1fr)]">
          <HiveSidebar {...menuProps} />
          <HiveMenuRail {...menuProps} />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas max-[759px]:bg-paper min-[760px]:p-2">
            <div data-testid="hive-work-panel" className={HIVE_WORK_PANEL}>
              <div className={HIVE_MAIN_FRAME} data-testid="hive-main-frame">
                <div className={`${HIVE_PAGE_COLUMN} gap-4`} data-testid="hive-page-column">
                  <HiveWorkspaceHead
                    hive={hive}
                    startingView={startingView}
                    active={section}
                    counts={counts}
                    assigneeLabel={assigneeLabel}
                    assistantName={assistantName}
                    hideSubline={section === "board"}
                    currentUserId={currentUserId}
                  />
                  {children}
                </div>
              </div>
            </div>
            <PhoneActionBar />
          </div>
          <HivePhoneTabs hive={hive} startingView={startingView} active={section} />
        </div>
        </HiveHeaderSlotsProvider>
      </PhonePrimaryProvider>
    </WorkspaceChromeProvider>,
  );
}