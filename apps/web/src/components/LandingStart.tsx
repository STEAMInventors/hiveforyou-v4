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
      <HiveComposer {...composerProps} presentation="landing" />
      <TryPrompts
        onPick={(text) => {
          composerProps.onIntentTextChange(text);
          document.querySelector<HTMLTextAreaElement>("[data-front-start] textarea")?.focus();
        }}
      />
      <p className="m-0 mt-4 flex justify-center text-[13.5px] leading-[1.5] text-ink-3">
        <button
          type="button"
          className="inline-flex min-h-11 items-center border-0 bg-transparent p-0 text-left font-medium text-ink-2 underline decoration-line underline-offset-2 hover:text-ink"
          onClick={openProfessional}
        >
          {FRONT_PAGE_COPY.clientsPrompt}
        </button>
      </p>
    </div>
  );
}
