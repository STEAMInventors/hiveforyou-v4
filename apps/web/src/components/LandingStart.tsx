"use client";

import { useEffect, type ReactNode } from "react";

import { HiveComposer } from "@/components/HiveComposer";
import { useHiveComposer } from "@/components/hives/useCreateHive";
import { HomeDomainCards } from "@/components/home/HomeDomainCards";
import { useFrontSignIn } from "@/components/home/FrontSignInProvider";
import { FRONT_PAGE_COPY, type ResolvedHomeDomain } from "@/content/front-page";

/**
 * The front-page composer for everyone. `?for=self` still opens this page.
 * Start opens the sign-up question over this page. The draft stays.
 */
export function LandingStart({
  domains,
  children,
}: {
  domains: readonly ResolvedHomeDomain[];
  children?: ReactNode;
}) {
  const { openFromDraft, openProfessional, setLiveDraft } = useFrontSignIn();
  const guestComposer = useHiveComposer(openFromDraft);
  const { composerProps } = guestComposer;

  useEffect(() => {
    setLiveDraft({ intentText: composerProps.intentText, fileCount: composerProps.files.length });
  }, [composerProps.files.length, composerProps.intentText, setLiveDraft]);

  return (
    <>
      <section aria-labelledby="home-hero-title" className="home-hero">
        <div className="mx-auto w-full max-w-[1100px] px-4 pb-[26px] pt-10 min-[1024px]:px-8 min-[1024px]:pt-16">
          {children}
          <div className="mx-auto mt-[26px] w-full max-w-[760px] text-left">
            <HiveComposer
              {...composerProps}
              presentation="landing"
              clientsLink={{ label: FRONT_PAGE_COPY.clientsPrompt, onClick: openProfessional }}
            />
          </div>
        </div>
      </section>
      <div className="mx-auto w-full max-w-[1100px] px-4 min-[1024px]:px-8">
        <HomeDomainCards
          domains={domains}
          onPick={(text) => {
            composerProps.onIntentTextChange(text);
            document.querySelector<HTMLTextAreaElement>("[data-front-start] textarea")?.focus();
          }}
        />
      </div>
    </>
  );
}
