"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";

import { ConnectedAskChat } from "@/components/hives/AskChat";
import { HiveConversation } from "@/components/hives/HiveConversation";
import type { ConversationLoad } from "@/components/hives/useHiveConversation";
import { EvidenceViewerOpenOverride, useOpenEvidenceByUrl } from "@/components/study/EvidenceViewer";
import type { ChipRef } from "@/components/study/SourceChip";
import { Button } from "@/components/ui/Button";
import { useHiveHeaderSlots } from "@/components/workspace/hive-header-actions";
import { SheetHandle } from "@/components/workspace/SheetHandle";
import { personFirstName } from "@/lib/hives/firm-board";
import { useHiveChat, type HiveChatConfig } from "@/lib/hive-chat-context";
import { askAboutLabel, messagesWithLabel, type UiAudience } from "@/lib/ui-words";

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const EMPTY_PEOPLE: ConversationLoad = {
  ok: true,
  page: {
    messages: [],
    participantRoleLabels: [],
    participantCount: 1,
    viewerLastReadAt: null,
    nextCursor: null,
  },
};

function drawerAudience(config: HiveChatConfig): UiAudience {
  if (config.audience === "client") return "client";
  return config.firmless ? "parent" : "pro";
}

/**
 * Ask and Messages as a right-hand drawer. It overlays (400px from 1100px, with a scrim below that)
 * and becomes a full-height sheet under 760px. Open state lives on the hive chat provider, so it
 * stays open while the reader moves between sections of the same hive.
 */
export function AskDrawer() {
  const chat = useHiveChat();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [everOpened, setEverOpened] = useState(false);

  const open = Boolean(chat?.sheetOpen && (chat.assistantOn || chat.drawerTab === "messages"));
  const wasOpenRef = useRef(false);
  const closeSheet = chat?.closeSheet;
  const openerRef = chat?.openerRef;

  useEffect(() => {
    if (open) setEverOpened(true);
  }, [open]);

  useEffect(() => {
    if (wasOpenRef.current && !open) {
      const opener = openerRef?.current;
      if (openerRef) openerRef.current = null;
      if (opener && opener.isConnected) opener.focus();
    }
    wasOpenRef.current = open;
  }, [open, openerRef]);

  useEffect(() => {
    if (!open) return;
    const previous = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = previous;
    };
  }, [open]);

  const openByUrl = useOpenEvidenceByUrl();
  const openChip = useCallback(
    (chip: ChipRef) => {
      closeSheet?.();
      openByUrl(chip);
    },
    [closeSheet, openByUrl],
  );

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeSheet?.();
      return;
    }
    if (event.key !== "Tab") return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (element) => element.getAttribute("aria-hidden") !== "true",
    );
    if (items.length === 0) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const current = document.activeElement;
    if (event.shiftKey && (current === first || current === dialog)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && current === last) {
      event.preventDefault();
      first.focus();
    } else if (!dialog.contains(current)) {
      event.preventDefault();
      first.focus();
    }
  };

  if (!chat || (!chat.assistantOn && chat.drawerTab !== "messages")) return null;
  if (!open && !everOpened) return null;

  const audience = drawerAudience(chat.config);
  const otherName = audience === "pro" ? personFirstName(chat.config.clientName) : chat.config.staffFirstName;
  const askLabel = askAboutLabel(audience);
  const messagesLabel = messagesWithLabel(audience, otherName);
  const showMessages = !chat.config.firmless || chat.drawerTab === "messages";
  const tab = showMessages ? chat.drawerTab : "ask";

  return (
    <div hidden={!open} data-testid="chat-sheet-root">
      <button
        type="button"
        tabIndex={-1}
        aria-hidden
        data-testid="chat-sheet-scrim"
        className="fixed inset-0 z-[60] cursor-default border-0 bg-ink/35 p-0 min-[1100px]:hidden"
        onClick={() => chat.closeSheet()}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Ask ${chat.config.assistantName}`}
        tabIndex={-1}
        data-testid="ask-drawer"
        onKeyDown={onKeyDown}
        className="fixed inset-x-0 bottom-0 z-[61] flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[14px] border border-line-strong bg-paper shadow-pop outline-none min-[760px]:inset-y-0 min-[760px]:left-auto min-[760px]:right-0 min-[760px]:h-dvh min-[760px]:max-h-none min-[760px]:rounded-none min-[760px]:border-y-0 min-[760px]:border-r-0 min-[760px]:portrait:max-[1099px]:w-full min-[760px]:landscape:w-[400px] min-[1100px]:w-[400px]"
      >
        <SheetHandle onClose={() => chat.closeSheet()} testId="ask-drawer-handle" />
        {showMessages ? (
          <div className="flex gap-2 border-b border-line px-3 py-2" role="tablist" aria-label="Ask and messages">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "ask"}
              className={`h-9 rounded-button px-3 text-[13px] font-semibold ${tab === "ask" ? "bg-mist text-ink" : "text-ink-3"}`}
              onClick={() => chat.setDrawerTab("ask")}
            >
              {askLabel}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "messages"}
              data-testid="ask-drawer-messages"
              className={`h-9 rounded-button px-3 text-[13px] font-semibold ${tab === "messages" ? "bg-mist text-ink" : "text-ink-3"}`}
              onClick={() => chat.setDrawerTab("messages")}
            >
              {messagesLabel}
            </button>
          </div>
        ) : null}
        <div className="min-h-0 flex-1 overflow-hidden">
          {tab === "messages" ? (
            <HiveConversation
              hiveId={chat.config.hiveId}
              initial={EMPTY_PEOPLE}
              staffView={audience === "pro"}
              clientName={chat.config.clientName}
              viewerIsClient={audience !== "pro"}
              hiveFirmId={chat.config.firmId}
              mode="people"
              assistantName={chat.config.assistantName}
              currentUserId={chat.config.currentUserId ?? ""}
              teamMemberFirstName={otherName}
              fillDraft={chat.messageDraft}
            />
          ) : (
            <EvidenceViewerOpenOverride open={openChip}>
              <ConnectedAskChat variant="sheet" active={open} />
            </EvidenceViewerOpenOverride>
          )}
        </div>
      </div>
    </div>
  );
}

/** Ask for the hive title row. Opens the drawer on the Ask tab. */
export function SectionAskButton() {
  const chat = useHiveChat();
  const slots = useHiveHeaderSlots();
  const [placed, setPlaced] = useState(false);
  useEffect(() => setPlaced(true), []);
  if (!chat?.assistantOn || !placed) return null;
  const button = (
    <Button variant="secondary" data-testid="section-ask" onClick={() => chat.openChat()}>
      Ask
    </Button>
  );
  if (slots?.slot) return createPortal(button, slots.slot);
  if (slots) return null;
  return <div className="max-[759px]:hidden">{button}</div>;
}
