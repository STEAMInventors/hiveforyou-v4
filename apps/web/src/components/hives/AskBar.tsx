"use client";

import { useHiveChat } from "@/lib/hive-chat-context";

/**
 * Home under 1100px (staff and own hive): fixed at the bottom centre, opens the chat sheet.
 * Hidden when the assistant is off for the hive.
 */
export function AskBar() {
  const chat = useHiveChat();
  if (!chat || !chat.assistantOn) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 hidden justify-end px-4 pb-[max(16px,env(safe-area-inset-bottom))] min-[760px]:flex">
      <button
        type="button"
        data-testid="ask-bar"
        onClick={() => chat.openChat()}
        className="pointer-events-auto inline-flex h-11 items-center rounded-button border border-blue-deep bg-blue-deep px-4 text-[15px] font-semibold text-paper shadow-pop hover:bg-blue-press"
      >
        Ask
      </button>
    </div>
  );
}
