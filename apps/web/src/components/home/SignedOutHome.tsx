"use client";

import type { ReactNode } from "react";
import Link from "next/link";

import { SECONDARY_BUTTON_CLASS } from "@/components/button-classes";
import { FrontStartButton } from "@/components/FrontStartButton";
import { LandingStart } from "@/components/LandingStart";
import { LockIcon } from "@/components/ui/LockIcon";
import {
  DOMAIN_BADGE_LABEL,
  EXAMPLE_CASE_HREF,
  FRONT_PAGE_COPY,
  type ProfessionalSavingsMetric,
  type ResolvedHomeDomain,
} from "@/content/front-page";

import { FrontSignInProvider, useFrontSignIn } from "./FrontSignInProvider";
import { HeroPreview } from "./HeroPreview";
import { ProfessionalSavingsLine } from "./ProfessionalSavingsLine";
import { HOME_WRAP, HomeFooter, HomeHeaderNav, SignedOutHeader } from "./SignedOutChrome";

const H2 = "m-0 font-brand text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] min-[760px]:text-[34px]";
const H3 = "m-0 font-brand text-[18px] font-semibold tracking-[-0.01em]";
const STEP_COLORS = ["bg-blue-deep", "bg-coral-deep", "bg-leaf-deep"] as const;

const BADGE_CLASS: Record<ResolvedHomeDomain["status"], string> = {
  ready: "bg-leaf-wash text-leaf-deep",
  coming: "bg-honey-wash text-honey-deep",
  any: "border border-line bg-paper text-ink",
};

function HowIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="h-[22px] w-[22px]"
    >
      {children}
    </svg>
  );
}

const HOW_MARKS: Record<
  (typeof FRONT_PAGE_COPY.how)[number]["title"],
  { square: string; icon: ReactNode }
> = {
  "Reads every page": {
    square: "bg-blue-wash text-blue-deep",
    icon: (
      <HowIcon>
        <path d="M7 3h7l4 4v14H7z" />
        <path d="M14 3v4h4" />
        <path d="M10 12h5M10 16h5" />
      </HowIcon>
    ),
  },
  "Finds what's missing": {
    square: "bg-coral-wash text-coral-deep",
    icon: (
      <HowIcon>
        <circle cx="11" cy="11" r="6.5" />
        <path d="m16 16 4 4" />
      </HowIcon>
    ),
  },
  "Tells you what to ask": {
    square: "bg-leaf-wash text-leaf-deep",
    icon: (
      <HowIcon>
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </HowIcon>
    ),
  },
  "Shows where it came from": {
    square: "bg-honey-wash text-honey-deep",
    icon: (
      <HowIcon>
        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
      </HowIcon>
    ),
  },
  "Shares it with your professional": {
    square: "border border-line bg-mist text-ink",
    icon: (
      <HowIcon>
        <circle cx="9" cy="8" r="3" />
        <path d="M3.8 19c.5-3 2.6-4.6 5.2-4.6s4.7 1.6 5.2 4.6" />
        <circle cx="17" cy="9.2" r="2.3" />
        <path d="M15.5 14.8c1.6.3 2.8 1.3 3.3 3.2" />
      </HowIcon>
    ),
  },
};

function SetupPracticeButton() {
  const { openProfessional } = useFrontSignIn();
  return (
    <button
      type="button"
      className="inline-flex min-h-11 items-center justify-center rounded-[12px] border border-white bg-transparent px-4 text-[15px] font-medium text-white hover:bg-white/10"
      onClick={openProfessional}
    >
      {FRONT_PAGE_COPY.setupPractice}
    </button>
  );
}

export function SignedOutHome({
  domains,
  showExampleCase,
  savingsMetric,
  initialPanel = "closed",
}: {
  domains: readonly ResolvedHomeDomain[];
  showExampleCase: boolean;
  savingsMetric: ProfessionalSavingsMetric | null;
  initialPanel?: "closed" | "email" | "code";
}) {
  return (
    <FrontSignInProvider initialPanel={initialPanel}>
      <div className="flex min-h-dvh flex-col bg-paper text-ink">
        <SignedOutHeader>
          <HomeHeaderNav />
        </SignedOutHeader>
        <main className="flex flex-1 flex-col">
          <section aria-labelledby="home-hero-title" className="bg-paper">
            <div className="mx-auto w-full max-w-[760px] px-4 pb-10 pt-10 text-center min-[1024px]:px-8 min-[1024px]:pt-16">
              <p className="m-0 text-center font-brand text-[17px] font-semibold text-ink-2">
                {FRONT_PAGE_COPY.eyebrowLead}
                <span className="text-ink underline decoration-honey decoration-[3px] underline-offset-[6px]">
                  {FRONT_PAGE_COPY.eyebrowMark}
                </span>
              </p>
              <h1
                id="home-hero-title"
                className="m-0 mt-2 text-center font-brand text-[clamp(36px,5vw,60px)] font-semibold leading-[1.05] tracking-[-0.025em] text-ink"
              >
                {FRONT_PAGE_COPY.heroTitle}
              </h1>
              <p className="m-0 mt-3 text-center text-[17px] leading-[1.55] text-ink-2">{FRONT_PAGE_COPY.heroLede}</p>
              <LandingStart />
              <p className="m-0 mt-4 text-center text-[14px] leading-[1.45] text-ink-2">
                <LockIcon className="mr-2 inline-block h-4 w-4 align-[-2px] text-leaf" />
                {FRONT_PAGE_COPY.trust}
              </p>
            </div>
          </section>

          <section aria-labelledby="home-return-title" className="bg-paper">
            <div className="mx-auto w-full max-w-[760px] px-4 pb-16 text-center min-[1024px]:px-8 min-[1024px]:pb-20">
              <h2 id="home-return-title" className="m-0 font-brand text-[15px] font-semibold text-ink-2">
                {FRONT_PAGE_COPY.returnTitle}
              </h2>
              <div className="mt-4 text-left">
                <HeroPreview />
              </div>
            </div>
          </section>

          <section id="how" aria-labelledby="home-how-title" className="bg-mist">
            <div className={`${HOME_WRAP} py-16 min-[1024px]:py-20`}>
              <h2 id="home-how-title" className={`${H2} text-ink`}>
                {FRONT_PAGE_COPY.howTitle}
              </h2>
              <div className="mt-8 grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]">
                {FRONT_PAGE_COPY.how.map((card) => {
                  const mark = HOW_MARKS[card.title];
                  return (
                    <article key={card.title} className="rounded-[22px] bg-paper p-5">
                      <div
                        className={`inline-flex h-[44px] w-[44px] items-center justify-center rounded-[12px] ${mark.square}`}
                      >
                        {mark.icon}
                      </div>
                      <h3 className={`${H3} mt-3 text-ink`}>{card.title}</h3>
                      <p className="m-0 mt-2 text-[15px] leading-[1.55] text-ink-2">{card.text}</p>
                    </article>
                  );
                })}
              </div>
              <div className="mt-4 rounded-[22px] bg-paper px-5 py-5">
                <p className="m-0 text-[15px] leading-[1.55] text-ink-2">
                  <b className="font-semibold text-ink">{FRONT_PAGE_COPY.whoTitle}</b> {FRONT_PAGE_COPY.whoText}
                </p>
              </div>
            </div>
          </section>

          <section aria-labelledby="home-reports-title" className="bg-paper">
            <div className={`${HOME_WRAP} py-16 min-[1024px]:py-20`}>
              <h2 id="home-reports-title" className={`${H2} text-ink`}>
                {FRONT_PAGE_COPY.reportsTitle}
              </h2>
              <p className="m-0 mt-3 max-w-[640px] text-[16px] leading-[1.6] text-ink-2">{FRONT_PAGE_COPY.reportsSub}</p>
              <div className="mt-8 grid gap-4 min-[760px]:grid-cols-2">
                <article className="rounded-[22px] border border-line p-6">
                  <h3 className={`${H3} text-ink`}>{FRONT_PAGE_COPY.forYouTitle}</h3>
                  <p className="m-0 mt-1 text-[15px] text-ink-2">{FRONT_PAGE_COPY.forYouSub}</p>
                  <ul className="m-0 mt-4 list-disc space-y-2 pl-5 text-[15px] leading-[1.5] text-ink">
                    {FRONT_PAGE_COPY.forYou.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </article>
                <article className="rounded-[22px] border border-line p-6">
                  <h3 className={`${H3} text-ink`}>{FRONT_PAGE_COPY.forProTitle}</h3>
                  <p className="m-0 mt-1 text-[15px] text-ink-2">{FRONT_PAGE_COPY.forProSub}</p>
                  <ul className="m-0 mt-4 list-disc space-y-2 pl-5 text-[15px] leading-[1.5] text-ink">
                    {FRONT_PAGE_COPY.forPro.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </article>
              </div>
            </div>
          </section>

          <section id="domains" aria-labelledby="home-domains-title" className="bg-mist">
            <div className={`${HOME_WRAP} py-16 min-[1024px]:py-20`}>
              <h2 id="home-domains-title" className={`${H2} text-ink`}>
                {FRONT_PAGE_COPY.domainsTitle}
              </h2>
              <p className="m-0 mt-3 max-w-[640px] text-[16px] leading-[1.6] text-ink-2">{FRONT_PAGE_COPY.domainsSub}</p>
              <div className="mt-8 grid gap-4 min-[760px]:grid-cols-2">
                {domains.map((domain) => (
                  <article key={domain.id} className="rounded-[22px] bg-paper p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <h3 className={`${H3} text-ink`}>{domain.title}</h3>
                      <span
                        className={`inline-flex min-h-7 items-center rounded-pill px-2.5 text-[12.5px] font-semibold ${BADGE_CLASS[domain.status]}`}
                      >
                        {DOMAIN_BADGE_LABEL[domain.status]}
                      </span>
                    </div>
                    <p className="m-0 mt-2 text-[15px] leading-[1.55] text-ink-2">{domain.text}</p>
                  </article>
                ))}
              </div>
            </div>
          </section>

          <section id="share" aria-labelledby="home-share-title" className="bg-paper">
            <div className={`${HOME_WRAP} py-16 min-[1024px]:py-20`}>
              <div className="rounded-[24px] bg-mist px-5 py-8 min-[760px]:px-8 min-[760px]:py-10">
                <h2 id="home-share-title" className={`${H2} text-ink`}>
                  {FRONT_PAGE_COPY.shareTitle}
                </h2>
                <p className="m-0 mt-3 max-w-[640px] text-[16px] leading-[1.6] text-ink-2">{FRONT_PAGE_COPY.shareText}</p>
                <ol className="m-0 mt-8 grid list-none gap-6 p-0 min-[760px]:grid-cols-3">
                  {FRONT_PAGE_COPY.shareSteps.map((step, index) => (
                    <li key={step.title} className="flex gap-3">
                      <span
                        className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[15px] font-semibold text-paper ${STEP_COLORS[index] ?? "bg-blue-deep"}`}
                        aria-hidden
                      >
                        {index + 1}
                      </span>
                      <div>
                        <h3 className={`${H3} text-ink`}>{step.title}</h3>
                        <p className="m-0 mt-1 text-[15px] leading-[1.5] text-ink-2">{step.text}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </section>

          <section id="pros" aria-labelledby="home-pros-title" className="bg-ink text-paper">
            <div className={`${HOME_WRAP} py-16 min-[1024px]:py-20`}>
              <p className="m-0 font-brand text-[15px] font-semibold text-honey">{FRONT_PAGE_COPY.prosEyebrow}</p>
              <h2 id="home-pros-title" className={`${H2} mt-2 text-paper`}>
                {FRONT_PAGE_COPY.prosTitle}
              </h2>
              <p className="m-0 mt-3 max-w-[680px] text-[16px] leading-[1.6] text-[#C9CED4]">{FRONT_PAGE_COPY.prosText}</p>
              <div className="mt-8 grid gap-4 min-[760px]:grid-cols-2">
                {FRONT_PAGE_COPY.prosCards.map((card) => (
                  <article key={card.title} className="rounded-[22px] border border-white/15 p-5">
                    <h3 className={`${H3} text-paper`}>{card.title}</h3>
                    <p className="m-0 mt-2 text-[15px] leading-[1.55] text-[#C9CED4]">{card.text}</p>
                  </article>
                ))}
              </div>
              <div className="mt-4 rounded-[22px] border border-white/15 p-5">
                <h3 className="m-0 font-brand text-[18px] font-semibold text-honey">{FRONT_PAGE_COPY.savingsTitle}</h3>
                <div className="mt-4 grid gap-4 min-[760px]:grid-cols-2">
                  {FRONT_PAGE_COPY.savings.map((item) => (
                    <div key={item.title}>
                      <p className="m-0 text-[15px] font-semibold text-paper">{item.title}</p>
                      <p className="m-0 mt-1 text-[15px] leading-[1.5] text-[#C9CED4]">{item.text}</p>
                    </div>
                  ))}
                </div>
                <ProfessionalSavingsLine metric={savingsMetric} />
              </div>
              <div className="mt-8 flex flex-wrap gap-3">
                {showExampleCase ? (
                  <Link
                    href={EXAMPLE_CASE_HREF}
                    className="inline-flex min-h-11 items-center justify-center rounded-[12px] border border-white bg-transparent px-4 text-[15px] font-medium text-white no-underline hover:bg-white/10"
                  >
                    {FRONT_PAGE_COPY.exampleCase}
                  </Link>
                ) : null}
                <SetupPracticeButton />
              </div>
            </div>
          </section>

          <section id="private" aria-labelledby="home-private-title" className="bg-paper">
            <div className={`${HOME_WRAP} py-16 min-[1024px]:py-20`}>
              <h2 id="home-private-title" className={`${H2} text-ink`}>
                {FRONT_PAGE_COPY.privateTitle}
              </h2>
              <p className="m-0 mt-3 max-w-[640px] text-[16px] leading-[1.6] text-ink-2">{FRONT_PAGE_COPY.privateText}</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link href="/privacy" className={SECONDARY_BUTTON_CLASS}>
                  {FRONT_PAGE_COPY.privacyLink}
                </Link>
                <Link href="/terms" className={SECONDARY_BUTTON_CLASS}>
                  {FRONT_PAGE_COPY.termsLink}
                </Link>
              </div>
            </div>
          </section>

          <section aria-labelledby="home-closing-title" className="bg-mist">
            <div className={`${HOME_WRAP} py-16 text-center min-[1024px]:py-20`}>
              <h2 id="home-closing-title" className={`${H2} text-ink`}>
                {FRONT_PAGE_COPY.closingTitle}
              </h2>
              <p className="m-0 mt-3 text-[16px] text-ink-2">{FRONT_PAGE_COPY.closingSub}</p>
              <div className="mt-6 flex justify-center">
                <FrontStartButton label={FRONT_PAGE_COPY.startAHive} />
              </div>
            </div>
          </section>
        </main>
        <HomeFooter />
      </div>
    </FrontSignInProvider>
  );
}
