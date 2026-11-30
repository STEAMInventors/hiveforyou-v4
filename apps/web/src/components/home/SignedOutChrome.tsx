import Link from "next/link";
import type { ReactNode } from "react";

import { SIGNED_OUT_SIGN_IN_CLASS } from "@/components/button-classes";
import { SignedOutBar } from "@/components/SignedOutBar";
import { FRONT_PAGE_COPY } from "@/content/front-page";

export const HOME_WRAP = "mx-auto w-full max-w-[1200px] px-4 min-[1024px]:px-8";

const NAV_LINK =
  "inline-flex min-h-11 items-center text-[15px] font-medium text-ink-2 no-underline hover:text-ink";

export function HomeFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="border-t border-line">
      <div className={`${HOME_WRAP} flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-6 text-[13px] text-ink-3`}>
        <span>© {year} HiveForYou</span>
        <span>{FRONT_PAGE_COPY.disclaimer}</span>
        <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Link href="/#domains" className="font-medium text-ink-2 no-underline hover:text-ink">
            {FRONT_PAGE_COPY.footerHome}
          </Link>
          <Link href="/privacy" className="font-medium text-ink-2 no-underline hover:text-ink">
            {FRONT_PAGE_COPY.footerPrivacy}
          </Link>
          <Link href="/terms" className="font-medium text-ink-2 no-underline hover:text-ink">
            {FRONT_PAGE_COPY.footerTerms}
          </Link>
        </nav>
      </div>
    </footer>
  );
}

export function SignedOutHeader({ children }: { children: ReactNode }) {
  return <SignedOutBar navLabel="Main">{children}</SignedOutBar>;
}

export function HomeHeaderNav() {
  return (
    <>
      <a href="#domains" className={NAV_LINK}>
        {FRONT_PAGE_COPY.navDomains}
      </a>
      <a href="#pros" className={NAV_LINK}>
        {FRONT_PAGE_COPY.navPros}
      </a>
      <Link href="/sign-in" className={SIGNED_OUT_SIGN_IN_CLASS}>
        {FRONT_PAGE_COPY.signIn}
      </Link>
    </>
  );
}

/** Signed-out header for Privacy and Terms: Home, the other page, and Sign in. */
export function LegalHeaderNav({ otherHref, otherLabel }: { otherHref: string; otherLabel: string }) {
  return (
    <>
      <Link href="/" className={NAV_LINK}>
        Home
      </Link>
      <Link href={otherHref} className={NAV_LINK}>
        {otherLabel}
      </Link>
      <Link href="/sign-in" className={SIGNED_OUT_SIGN_IN_CLASS}>
        {FRONT_PAGE_COPY.signIn}
      </Link>
    </>
  );
}
