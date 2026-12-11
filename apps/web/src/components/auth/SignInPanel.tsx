"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { PRIMARY_BUTTON_CLASS } from "@/components/button-classes";
import type { WhoChoice } from "@/content/front-page";
import { draftEchoLine, whoQuoteLine } from "@/lib/auth/draft-echo";

import { SignInFlow } from "./SignInFlow";

type SignInPanelProps = {
  open: boolean;
  nextPath: string;
  startClients?: boolean;
  createAccount?: boolean;
  /** The request still sitting on the page behind the panel. */
  intentText?: string;
  fileCount?: number;
  showWho?: boolean;
  whoChoice?: WhoChoice | null;
  whoReason?: string | null;
  linkError?: string | null;
  initialEmail?: string;
  lockEmail?: boolean;
  prefillEmail?: string;
  initialStep?: "email" | "code";
  onContinueWho?: (choice: WhoChoice) => void;
  onSignInInstead?: () => void;
  onClose: () => void;
};

const WHO_OPTIONS: readonly { choice: WhoChoice; title: string; text: string }[] = [
  {
    choice: "family",
    title: "Me or my family",
    text: "Understand my own papers and get ready for what's next.",
  },
  {
    choice: "clients",
    title: "My clients",
    text: "I'm a professional: a lawyer, advocate or case manager.",
  },
];

function WhoMark({ choice }: { choice: WhoChoice }) {
  const tone = choice === "family" ? "bg-blue-wash text-blue-deep" : "bg-leaf-wash text-leaf-deep";
  return (
    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${tone}`} aria-hidden>
      {choice === "family" ? (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M4 11.5 12 4l8 7.5" />
          <path d="M7 10.5V20h10v-9.5" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8">
          <rect x="3" y="7" width="18" height="13" rx="2" />
          <path d="M8 7V5.5A1.5 1.5 0 0 1 9.5 4h5A1.5 1.5 0 0 1 16 5.5V7" />
        </svg>
      )}
    </span>
  );
}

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
  fileCount = 0,
  showWho = false,
  whoChoice = null,
  whoReason = null,
  linkError,
  initialEmail,
  lockEmail,
  prefillEmail,
  initialStep,
  onContinueWho,
  onSignInInstead,
  onClose,
}: SignInPanelProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  const echo = draftEchoLine(intentText);
  const quote = whoQuoteLine(intentText, fileCount);
  const [choice, setChoice] = useState<WhoChoice | null>(whoChoice);
  const [reason, setReason] = useState<string | null>(whoReason);
  const [suggestion, setSuggestion] = useState({ open, whoChoice, whoReason });
  if (suggestion.open !== open || (open && (suggestion.whoChoice !== whoChoice || suggestion.whoReason !== whoReason))) {
    setSuggestion({ open, whoChoice, whoReason });
    if (open) {
      setChoice(whoChoice);
      setReason(whoReason);
    }
  }

  useEffect(() => {
    if (!open || !mounted) return;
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
  }, [open, mounted, onClose, showWho, createAccount]);

  if (!open || !mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 min-[760px]:items-center min-[760px]:p-5" role="presentation">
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
        className="relative z-10 flex max-h-[88vh] w-full max-w-[480px] flex-col gap-4 overflow-y-auto rounded-t-[20px] bg-paper px-[22px] pb-6 pt-[22px] shadow-popover min-[760px]:max-h-[calc(100vh-48px)] min-[760px]:rounded-[20px]"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="m-0 font-brand text-[23px] font-semibold text-ink">
            {showWho ? "Who is this for?" : createAccount ? "Create your account" : "Sign in"}
          </h2>
          <button
            type="button"
            aria-label="Close"
            className="inline-flex h-10 w-10 items-center justify-center rounded-control border-0 bg-transparent text-ink-2 hover:bg-mist max-[759px]:h-11 max-[759px]:w-11 touch:h-[44px] touch:w-[44px] touch:min-h-[44px] touch:min-w-[44px]"
            onClick={onClose}
          >
            <span aria-hidden className="text-[20px] leading-none">
              ×
            </span>
          </button>
        </div>
        {showWho ? (
          <>
            {quote ? (
              <p className="m-0 rounded-[12px] bg-mist px-3 py-2.5 text-[14px] text-ink-2" data-testid="who-quote">
                {quote}
              </p>
            ) : null}
            <div className="flex flex-col gap-2.5">
              {WHO_OPTIONS.map((option) => {
                const pressed = choice === option.choice;
                return (
                  <button
                    key={option.choice}
                    type="button"
                    aria-pressed={pressed}
                    className={`flex min-h-11 items-start gap-3.5 rounded-[14px] border px-4 py-3.5 text-left ${
                      pressed ? "border-blue-deep bg-blue-wash" : "border-line-strong bg-paper"
                    }`}
                    onClick={() => {
                      setChoice(option.choice);
                      setReason(null);
                    }}
                  >
                    <WhoMark choice={option.choice} />
                    <span>
                      <span className="block text-[16px] font-semibold text-ink">{option.title}</span>
                      <span className="mt-0.5 block text-[13.5px] text-ink-3">{option.text}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            {reason ? (
              <p className="m-0 text-[13px] text-blue-deep" data-testid="who-reason">
                {reason}
              </p>
            ) : null}
            <button
              type="button"
              className={`${PRIMARY_BUTTON_CLASS} w-full`}
              disabled={choice == null}
              onClick={() => {
                if (choice) onContinueWho?.(choice);
              }}
            >
              Continue
            </button>
          </>
        ) : (
          <>
            {createAccount ? (
              <p className="m-0 text-[14.5px] text-ink-2">
                {startClients ? "For your practice. Free to start." : "For you and your family. Free to start."}
              </p>
            ) : echo ? (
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
              hideLede={createAccount}
              onSignInInstead={createAccount ? onSignInInstead : undefined}
              shell={false}
            />
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
