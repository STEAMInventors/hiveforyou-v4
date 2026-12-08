"use client";

import { HiveComposer } from "@/components/HiveComposer";
import { useHiveComposer } from "@/components/hives/useCreateHive";
import { TryPrompts } from "@/components/home/TryPrompts";
import { useFrontSignIn } from "@/components/home/FrontSignInProvider";
import { FRONT_PAGE_COPY } from "@/content/front-page";

/**
 * The front-page composer for everyone. `?for=self` still opens this page.
 * Continue and the clients line open sign-in over this page. The draft stays.
 */
export function LandingStart() {
  const { openFromDraft, openProfessional } = useFrontSignIn();
  const guestComposer = useHiveComposer(openFromDraft);
  const { composerProps } = guestComposer;

  return (
    <div className="mt-6 flex w-full flex-col items-stretch">
      <HiveComposer
        {...composerProps}
        presentation="landing"
        clientsLink={{ label: FRONT_PAGE_COPY.clientsPrompt, onClick: openProfessional }}
      />
      <TryPrompts
        onPick={(text) => {
          composerProps.onIntentTextChange(text);
          document.querySelector<HTMLTextAreaElement>("[data-front-start] textarea")?.focus();
        }}
      />
    </div>
  );
}
