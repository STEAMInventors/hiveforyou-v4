"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { SIGNED_OUT_SIGN_IN_CLASS, signedOutSignUpClass } from "@/components/button-classes";
import { SignedOutBar } from "@/components/SignedOutBar";
import { FRONT_PAGE_COPY } from "@/content/front-page";

import { useFrontSignIn } from "./FrontSignInProvider";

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
  const { openSignIn, openSignUp, openProfessional } = useFrontSignIn();
  const [heroStartVisible, setHeroStartVisible] = useState(true);

  useEffect(() => {
    const target = document.querySelector("[data-hero-start]");
    if (!target || typeof IntersectionObserver !== "function") return;
    const observer = new IntersectionObserver(([entry]) => {
      setHeroStartVisible(entry?.isIntersecting ?? true);
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <a href="#domains" className={NAV_LINK}>
        {FRONT_PAGE_COPY.navDomains}
      </a>
      <button type="button" className={NAV_LINK} onClick={openProfessional}>
        {FRONT_PAGE_COPY.navPros}
      </button>
      <button type="button" className={SIGNED_OUT_SIGN_IN_CLASS} onClick={openSignIn}>
        {FRONT_PAGE_COPY.signIn}
      </button>
      <button type="button" className={signedOutSignUpClass(heroStartVisible)} onClick={openSignUp}>
        {FRONT_PAGE_COPY.signUp}
      </button>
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
