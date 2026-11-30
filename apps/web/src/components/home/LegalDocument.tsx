import type { ReactNode } from "react";

import { LEGAL_CONTACT_EMAIL, LEGAL_UPDATED, legalContactSentence } from "@/content/legal";

import { HomeFooter, LegalHeaderNav, SignedOutHeader } from "./SignedOutChrome";

const H2 = "m-0 mt-8 font-brand text-[22px] font-semibold tracking-[-0.02em] text-ink";

function sectionId(title: string): string {
  return `legal-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
}

export function LegalDocument({
  title,
  otherHref,
  otherLabel,
  intro,
  sections,
  questionsFollow,
}: {
  title: string;
  otherHref: string;
  otherLabel: string;
  intro: ReactNode;
  sections: readonly { title: string; text: string }[];
  questionsFollow: string;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <SignedOutHeader>
        <LegalHeaderNav otherHref={otherHref} otherLabel={otherLabel} />
      </SignedOutHeader>
      <main className="flex-1">
        <article className="mx-auto w-full max-w-[760px] px-4 py-12 min-[1024px]:px-8 min-[1024px]:py-16">
          <h1 className="m-0 font-brand text-[clamp(32px,4vw,44px)] font-semibold leading-[1.15] tracking-[-0.03em] text-ink">
            {title}
          </h1>
          <p className="m-0 mt-3 text-[14px] text-ink-2">
            Last updated {LEGAL_UPDATED}
          </p>
          {intro}
          {sections.map((section) => (
            <section key={section.title} aria-labelledby={sectionId(section.title)} className="mt-2">
              <h2 id={sectionId(section.title)} className={H2}>
                {section.title}
              </h2>
              <p className="m-0 mt-2 text-[16px] leading-[1.6] text-ink-2">{section.text}</p>
            </section>
          ))}
          <section aria-labelledby="legal-questions">
            <h2 id="legal-questions" className={H2}>
              Questions
            </h2>
            <p className="m-0 mt-2 text-[16px] leading-[1.6] text-ink-2">
              {legalContactSentence(LEGAL_CONTACT_EMAIL)} {questionsFollow}
            </p>
          </section>
        </article>
      </main>
      <HomeFooter />
    </div>
  );
}
