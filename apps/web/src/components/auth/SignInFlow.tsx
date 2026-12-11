"use client";

import { useActionState, useCallback, useEffect, useId, useRef, useState } from "react";

import { PRIMARY_BUTTON_CLASS, QUIET_LINK_CLASS, SECONDARY_BUTTON_CLASS } from "@/components/button-classes";
import { rememberLastEmail, readLastEmail } from "@/lib/auth/last-email";
import { oauthRedirectTo, OAUTH_SCOPES, type OAuthProvider, providerDisplayName } from "@/lib/auth/oauth";
import { createBrowserSupabaseClient } from "@/lib/supabase-browser";
import {
  requestSignInCodeAction,
  verifySignInCodeAction,
} from "@/server/auth/auth-actions";
import type { SignInActionState } from "@/server/auth/auth-actions";
import { safeNextPath } from "@/server/auth/redirects";

import { SignInCodeInput } from "./SignInCodeInput";
import { SignInField, SignInHeading, SignInShell } from "./SignInShell";

const initialState: SignInActionState = { step: "email" };

/** Resend wait. The code itself lasts SIGN_IN_CODE_TTL_MINUTES. */
const RESEND_SECONDS = 30;

/** This repo does not set a separate OTP lifetime. The product copy is 10 minutes. */
export const SIGN_IN_CODE_TTL_MINUTES = 10;

const EMAIL_STEP_LEDE = "We'll email you a 6-digit code. No password needed.";

type SignInFlowProps = {
  nextPath: string;
  startClients: boolean;
  createAccount: boolean;
  linkError?: string | null;
  /** An invitation's address. Fills the field; with `lockEmail` it cannot be changed. */
  initialEmail?: string;
  lockEmail?: boolean;
  /** A suggested address (front page). Fills the field, stays editable, and loses to `initialEmail`. */
  prefillEmail?: string;
  /** Page column, or the steps alone inside the front-page panel. */
  shell?: boolean;
  initialStep?: "email" | "code";
  /** Create-account panel already shows its own line. */
  hideLede?: boolean;
  /** Under the email button: switch to today's sign-in. */
  onSignInInstead?: () => void;
};

function AuthFlowQueryFields({
  startClients,
  createAccount,
}: {
  startClients: boolean;
  createAccount: boolean;
}) {
  return (
    <>
      {startClients ? <input type="hidden" name="start" value="clients" /> : null}
      {createAccount ? <input type="hidden" name="new" value="1" /> : null}
    </>
  );
}

export function SignInFlow({
  nextPath,
  startClients,
  createAccount,
  linkError,
  initialEmail,
  lockEmail,
  prefillEmail,
  shell = true,
  initialStep = "email",
  hideLede = false,
  onSignInInstead,
}: SignInFlowProps) {
  const safeNext = safeNextPath(nextPath, "/hives");
  const emailStepTitle = "Sign in to HiveForYou";
  const [requestState, requestAction, requestPending] = useActionState(
    requestSignInCodeAction,
    initialState,
  );
  const [verifyState, verifyAction, verifyPending] = useActionState(
    verifySignInCodeAction,
    initialState,
  );

  const [step, setStep] = useState<"email" | "code">(initialStep);
  const [email, setEmail] = useState(
    (initialEmail?.trim() || prefillEmail?.trim() || "").toLowerCase(),
  );
  const [resendReadyIn, setResendReadyIn] = useState(initialStep === "code" ? RESEND_SECONDS : 0);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [oauthPending, setOauthPending] = useState<OAuthProvider | null>(null);
  const emailId = useId();
  const codeId = useId();
  const verifyFormRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (initialEmail?.trim() || prefillEmail?.trim() || lockEmail) return;
    const stored = readLastEmail();
    if (stored) setEmail((current) => current || stored);
  }, [initialEmail, lockEmail, prefillEmail]);

  useEffect(() => {
    if (requestState.step === "code" && requestState.email) {
      setStep("code");
      setEmail(requestState.email);
      setResendReadyIn(RESEND_SECONDS);
      rememberLastEmail(requestState.email);
    }
  }, [requestState.step, requestState.email]);

  useEffect(() => {
    if (resendReadyIn <= 0) return;
    const timer = window.setInterval(() => {
      setResendReadyIn((current) => Math.max(0, current - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendReadyIn]);

  const continueWith = useCallback(
    async (provider: OAuthProvider) => {
      setOauthError(null);
      setOauthPending(provider);
      try {
        const supabase = createBrowserSupabaseClient();
        const { error } = await supabase.auth.signInWithOAuth({
          provider,
          options: {
            scopes: OAUTH_SCOPES,
            redirectTo: oauthRedirectTo(window.location.origin, safeNext, provider, { startClients }),
          },
        });
        if (error) {
          setOauthError(`${providerDisplayName(provider)} didn't open. Use your email instead.`);
          setOauthPending(null);
        }
      } catch {
        setOauthError(`${providerDisplayName(provider)} didn't open. Use your email instead.`);
        setOauthPending(null);
      }
    },
    [safeNext, startClients],
  );

  const submitCode = useCallback(() => {
    if (verifyPending) return;
    verifyFormRef.current?.requestSubmit();
  }, [verifyPending]);

  const emailError =
    requestState.field === "email" ? requestState.error : verifyState.field === "email" ? verifyState.error : null;
  const codeError = verifyState.field === "code" ? verifyState.error : null;
  const bannerError = linkError ?? oauthError ?? (step === "email" && !emailError ? requestState.error : null);

  const body =
    step === "code" ? (
      <>
        <SignInHeading
          title="Check your email"
          lede={
            <>
              Check <b className="font-semibold text-ink">{email}</b>. The code works for {SIGN_IN_CODE_TTL_MINUTES}{" "}
              minutes.
            </>
          }
        />
        <form ref={verifyFormRef} action={verifyAction} className="flex flex-col gap-4">
          <input type="hidden" name="email" value={email} />
          <input type="hidden" name="next" value={safeNext} />
          <AuthFlowQueryFields startClients={startClients} createAccount={createAccount} />
          <SignInCodeInput id={codeId} error={codeError} onComplete={submitCode} />
          <button type="submit" disabled={verifyPending} className={`${PRIMARY_BUTTON_CLASS} w-full`}>
            {verifyPending ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <button
            type="button"
            className={QUIET_LINK_CLASS}
            onClick={() => {
              setStep("email");
            }}
          >
            Use a different email
          </button>
          <form action={requestAction} className="m-0">
            <input type="hidden" name="email" value={email} />
            <input type="hidden" name="next" value={safeNext} />
            <AuthFlowQueryFields startClients={startClients} createAccount={createAccount} />
            <button
              type="submit"
              className={QUIET_LINK_CLASS}
              disabled={requestPending || resendReadyIn > 0}
            >
              {resendReadyIn > 0 ? `Resend (${resendReadyIn}s)` : "Resend"}
            </button>
          </form>
        </div>
      </>
    ) : (
      <>
        {bannerError ? (
          <p role="alert" className="m-0 text-sm text-coral-deep">
            {bannerError}
          </p>
        ) : null}
        {shell ? (
          <SignInHeading title={emailStepTitle} lede={EMAIL_STEP_LEDE} />
        ) : hideLede ? null : (
          <p className="m-0 text-sm text-ink-2">{EMAIL_STEP_LEDE}</p>
        )}
        <div className="flex flex-col gap-2">
          <button
            type="button"
            className={`${SECONDARY_BUTTON_CLASS} w-full`}
            disabled={oauthPending !== null}
            onClick={() => void continueWith("google")}
          >
            {oauthPending === "google" ? "Opening Google…" : "Continue with Google"}
          </button>
          <button
            type="button"
            className={`${SECONDARY_BUTTON_CLASS} w-full`}
            disabled={oauthPending !== null}
            onClick={() => void continueWith("azure")}
          >
            {oauthPending === "azure" ? "Opening Microsoft…" : "Continue with Microsoft"}
          </button>
        </div>
        <p className="m-0 text-center text-[13px] text-ink-3">or</p>
        <form action={requestAction} className="flex flex-col gap-4">
          <input type="hidden" name="next" value={safeNext} />
          <AuthFlowQueryFields startClients={startClients} createAccount={createAccount} />
          <SignInField
            id={emailId}
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            required
            placeholder="Email"
            value={email}
            readOnly={lockEmail === true}
            onChange={lockEmail ? undefined : (event) => setEmail(event.target.value)}
            error={emailError}
          />
          <button type="submit" disabled={requestPending} className={`${PRIMARY_BUTTON_CLASS} w-full`}>
            {requestPending ? "Sending…" : "Email me a code"}
          </button>
          {onSignInInstead ? (
            <p className="m-0 text-[13px] text-ink-2">
              Already have an account?{" "}
              <button type="button" className={QUIET_LINK_CLASS} onClick={onSignInInstead}>
                Sign in
              </button>
            </p>
          ) : null}
        </form>
      </>
    );

  if (!shell) return body;
  return <SignInShell>{body}</SignInShell>;
}
