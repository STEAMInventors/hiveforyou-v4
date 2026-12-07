"use client";

import { useEffect, useId, useRef } from "react";

import { draftEchoLine } from "@/lib/auth/draft-echo";

import { SignInFlow } from "./SignInFlow";

type SignInPanelProps = {
  open: boolean;
  nextPath: string;
  startClients?: boolean;
  createAccount?: boolean;
  /** The request still sitting on the page behind the panel. */
  intentText?: string;
  linkError?: string | null;
  initialEmail?: string;
  lockEmail?: boolean;
  prefillEmail?: string;
  initialStep?: "email" | "code";
  onClose: () => void;
};

/**
 * Sign-in over the page. A sheet from the bottom on phones, a centred dialog
 * from 760px. Esc and the close button leave the draft where it was.
 */
export function SignInPanel({
  open,
  nextPath,
  startClients = false,
  createAccount = false,
  intentText = "",
  linkError,
  initialEmail,
  lockEmail,
  prefillEmail,
  initialStep,
  onClose,
}: SignInPanelProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const echo = draftEchoLine(intentText);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    const focusable = () =>
      panel
        ? [...panel.querySelectorAll<HTMLElement>("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")].filter(
            (element) => !element.hasAttribute("disabled"),
          )
        : [];
    focusable()[0]?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center min-[760px]:items-center" role="presentation">
      <button
        type="button"
        aria-label="Close sign-in"
        className="absolute inset-0 cursor-default border-0 bg-ink/40"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="sign-in-panel"
        className="relative flex max-h-[88vh] w-full flex-col gap-4 overflow-y-auto rounded-t-[18px] bg-paper px-5 pb-6 pt-4 shadow-popover min-[760px]:max-h-[calc(100vh-48px)] min-[760px]:max-w-[420px] min-[760px]:rounded-[14px] min-[760px]:px-6 min-[760px]:py-6"
      >
        <div className="flex items-start justify-between gap-3">
          <p id={titleId} className="m-0 font-brand text-[22px] font-semibold text-ink">
            Sign in
          </p>
          <button
            type="button"
            aria-label="Close"
            className="inline-flex h-10 w-10 items-center justify-center rounded-control border-0 bg-transparent text-ink-2 hover:bg-mist max-[759px]:h-11 max-[759px]:w-11"
            onClick={onClose}
          >
            <span aria-hidden className="text-[20px] leading-none">
              ×
            </span>
          </button>
        </div>
        {echo ? (
          <p className="m-0 truncate text-[13.5px] text-ink-2" data-testid="sign-in-draft-echo">
            {echo}
          </p>
        ) : null}
        <SignInFlow
          nextPath={nextPath}
          startClients={startClients}
          createAccount={createAccount}
          linkError={linkError}
          initialEmail={initialEmail}
          lockEmail={lockEmail}
          prefillEmail={prefillEmail}
          initialStep={initialStep}
          shell={false}
        />
      </div>
    </div>
  );
}
