"use client";

import { HiveComposer } from "@/components/HiveComposer";
import { AddFilesButton } from "@/components/hives/SourceFilePicker";
import { QUIET_BUTTON_CLASS } from "@/components/button-classes";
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
    <div className="flex w-full flex-col items-stretch">
      <div className="mt-6 w-full">
        <HiveComposer
          {...composerProps}
          presentation="landing"
          placeholder={FRONT_PAGE_COPY.composerPlaceholder}
        />
        <TryPrompts
          onPick={(text) => {
            composerProps.onIntentTextChange(text);
            document.querySelector<HTMLTextAreaElement>("[data-front-start] textarea")?.focus();
          }}
        />
        <div className="mt-3 flex">
          <AddFilesButton
            label={FRONT_PAGE_COPY.addDocuments}
            showLabel
            disabled={composerProps.busy}
            onAdd={composerProps.onAddFiles}
            className={QUIET_BUTTON_CLASS}
          />
        </div>
      </div>

      <p className="m-0 mt-4 text-[13.5px] leading-[1.5] text-ink-3">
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
