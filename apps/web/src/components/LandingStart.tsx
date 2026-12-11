"use client";

import { useEffect } from "react";

import { HiveComposer } from "@/components/HiveComposer";
import { useHiveComposer } from "@/components/hives/useCreateHive";
import { HomeDomainCards } from "@/components/home/HomeDomainCards";
import { useFrontSignIn } from "@/components/home/FrontSignInProvider";
import { FRONT_PAGE_COPY, type ResolvedHomeDomain } from "@/content/front-page";

/**
 * The front-page composer for everyone. `?for=self` still opens this page.
 * Start opens the sign-up question over this page. The draft stays.
 */
export function LandingStart({ domains }: { domains: readonly ResolvedHomeDomain[] }) {
  const { openFromDraft, openProfessional, setLiveDraft } = useFrontSignIn();
  const guestComposer = useHiveComposer(openFromDraft);
  const { composerProps } = guestComposer;

  useEffect(() => {
    setLiveDraft({ intentText: composerProps.intentText, fileCount: composerProps.files.length });
  }, [composerProps.files.length, composerProps.intentText, setLiveDraft]);

  return (
    <div className="mt-6 flex w-full flex-col items-stretch text-left">
      <div className="mx-auto w-full max-w-[760px]">
        <HiveComposer
          {...composerProps}
          presentation="landing"
          clientsLink={{ label: FRONT_PAGE_COPY.clientsPrompt, onClick: openProfessional }}
        />
      </div>
      <HomeDomainCards
        domains={domains}
        onPick={(text) => {
          composerProps.onIntentTextChange(text);
          document.querySelector<HTMLTextAreaElement>("[data-front-start] textarea")?.focus();
        }}
      />
    </div>
  );
}
