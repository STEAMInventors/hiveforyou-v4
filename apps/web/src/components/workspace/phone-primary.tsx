"use client";

import { Children, cloneElement, createContext, isValidElement, useContext, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useHiveChat } from "@/lib/hive-chat-context";

const PhoneSlotContext = createContext<HTMLElement | null>(null);
const SetPhoneSlotContext = createContext<(node: HTMLDivElement | null) => void>(() => undefined);

function copyChildren(children: ReactNode): ReactNode {
  return Children.map(children, (child) => (isValidElement(child) ? cloneElement(child) : child));
}

export function PhonePrimaryProvider({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  return (
    <SetPhoneSlotContext.Provider value={setSlot}>
      <PhoneSlotContext.Provider value={slot}>{children}</PhoneSlotContext.Provider>
    </SetPhoneSlotContext.Provider>
  );
}

/**
 * The section's one primary control. On a phone it moves into the action bar.
 * From 760px up it stays where the section placed it.
 */
export function SectionPrimary({ label, children }: { label: string; children: ReactNode }) {
  const slot = useContext(PhoneSlotContext);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  return (
    <>
      <div data-phone-primary={label} className="min-w-0 max-[759px]:hidden">
        {children}
      </div>
      {mounted && slot
        ? createPortal(
            <div data-phone-primary={label} className="min-w-0">
              {copyChildren(children)}
            </div>,
            slot,
          )
        : null}
    </>
  );
}

/** Row above the phone tab bar. Holds the section primary and Ask. */
export function PhoneActionBar() {
  const setSlot = useContext(SetPhoneSlotContext);
  const chat = useHiveChat();
  return (
    <div
      data-testid="hive-phone-action"
      data-print-chrome=""
      className="flex shrink-0 items-center gap-2 border-t border-line bg-paper px-4 py-2 min-[760px]:hidden"
    >
      <div ref={setSlot} className="flex min-w-0 flex-1 items-center" />
      {chat?.assistantOn ? (
        <button
          type="button"
          data-testid="phone-ask"
          className="inline-flex h-11 shrink-0 items-center rounded-button border border-line-strong bg-paper px-4 text-[15px] font-semibold text-ink"
          onClick={() => chat.openChat()}
        >
          Ask
        </button>
      ) : null}
    </div>
  );
}
