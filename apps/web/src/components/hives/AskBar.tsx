"use client";

import { useHiveChat } from "@/lib/hive-chat-context";

/**
 * Floating Ask for a page that has no section-head Ask. Hive pages use SectionAskButton
 * and the phone action bar instead, so they do not render this.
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
