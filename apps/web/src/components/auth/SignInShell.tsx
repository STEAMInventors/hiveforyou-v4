import Link from "next/link";
import type { InputHTMLAttributes, ReactNode } from "react";

import { HiveMarkGraphic } from "@/components/HiveMarkGraphic";
import { HiveBrandMark } from "@/components/HiveWordmark";
import { SignedOutBar } from "@/components/SignedOutBar";

import { AuthSplitLayout } from "./AuthSplitLayout";

/**
 * `column` is the Concept v5 sign-in: signed-out bar and one 400px column.
 * `split` (welcome) and `plain` (sign-in help) keep their earlier layouts.
 */
export type SignInShellLayout = "column" | "split" | "plain";

export function SignInShell({
  children,
  layout = "column",
}: {
  children: ReactNode;
  layout?: SignInShellLayout;
}) {
  if (layout === "column") {
    return (
      <div className="sign-in-canvas flex min-h-dvh flex-col text-ink">
        <SignedOutBar />
        <main className="sign-in-column mx-auto flex w-full max-w-[420px] flex-1 flex-col gap-5 px-5 pb-8 pt-[72px]">
          <span data-testid="hive-mark" className="inline-flex">
            <HiveMarkGraphic animate heightPx={64} />
          </span>
          {children}
          <p className="m-0 mt-auto flex flex-wrap items-center justify-center gap-2 pt-10 text-center text-[13px] text-ink-3">
            <Link href="/privacy" className="inline-flex min-h-11 items-center px-1 text-ink-3 no-underline hover:text-ink">
              Privacy
            </Link>
            <Link href="/terms" className="inline-flex min-h-11 items-center px-1 text-ink-3 no-underline hover:text-ink">
              Terms
            </Link>
            <Link href="/sign-in-help" className="inline-flex min-h-11 items-center px-1 text-ink-3 no-underline hover:text-ink">
              Help
            </Link>
          </p>
        </main>
      </div>
    );
  }

  const column = (
    <div className="flex w-full max-w-[420px] flex-col gap-5">
      <Link
        href="/"
        aria-label="HiveForYou home"
        className="inline-flex min-h-11 min-w-11 shrink-0 items-center self-start rounded-control"
      >
        <HiveBrandMark variant="signIn" />
      </Link>
      {children}
    </div>
  );

  if (layout === "plain") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-paper px-5 py-10 text-ink">
        {column}
      </div>
    );
  }

  return <AuthSplitLayout>{column}</AuthSplitLayout>;
}

export function SignInHeading({
  title,
  lede,
  titleLevel = 1,
}: {
  title: string;
  lede: ReactNode;
  titleLevel?: 1 | 2;
}) {
  const TitleTag = titleLevel === 2 ? "h2" : "h1";
  return (
    <div className="flex flex-col gap-2">
      <TitleTag className="m-0 font-brand text-[30px] font-semibold leading-[1.15] tracking-[-0.02em] text-ink">
        {title}
      </TitleTag>
      <p className="m-0 text-[15px] leading-[1.55] text-ink-2">{lede}</p>
    </div>
  );
}

export function SignInFieldError({ message }: { message: string }) {
  return (
    <p role="alert" className="m-0 text-[13px] text-coral-deep">
      {message}
    </p>
  );
}

type SignInFieldProps = {
  label: string;
  error?: string | null;
  id: string;
  /** Extra classes for the input (for example letter spacing on a code). */
  inputClassName?: string;
  /** Four-colour ring, same as the front page composer. The label stays for the field name. */
  ring?: boolean;
} & InputHTMLAttributes<HTMLInputElement>;

export function SignInField({ label, error, id, inputClassName = "", ring = false, ...inputProps }: SignInFieldProps) {
  const input = (
    <input
      {...inputProps}
      id={id}
      aria-invalid={error ? true : undefined}
      className={
        ring
          ? `h-12 w-full rounded-[14px] border-0 bg-paper px-3.5 text-[16px] font-normal text-ink outline-none focus:outline-none focus:ring-0 ${inputClassName}`.trim()
          : `h-11 rounded-[12px] border border-line-strong bg-paper px-3.5 text-[16px] font-normal text-ink outline-none focus:border-blue focus:shadow-focus ${inputClassName}`.trim()
      }
    />
  );
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={ring ? "sr-only" : "text-[13.5px] font-semibold text-ink"}>
        {label}
      </label>
      {ring ? <div className="ring-brand">{input}</div> : input}
      {error ? <SignInFieldError message={error} /> : null}
    </div>
  );
}
