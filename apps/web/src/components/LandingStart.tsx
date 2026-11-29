"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback } from "react";

import { HiveComposer } from "@/components/HiveComposer";
import { AddFilesButton } from "@/components/hives/SourceFilePicker";
import { QUIET_BUTTON_CLASS } from "@/components/button-classes";
import { useHiveComposer } from "@/components/hives/useCreateHive";
import { FRONT_PAGE_COPY } from "@/content/front-page";
import { saveGuestDraft, type GuestDraft } from "@/lib/guest-draft";
import { CREATE_HIVE_AFTER_SIGN_UP_PATH, clientsSignInPath } from "@/lib/hive-routes";

/**
 * The front-page composer for everyone. `?for=self` still opens this page.
 * A quiet line leads professionals to the existing clients sign-in path.
 */
export function LandingStart() {
  const router = useRouter();

  const saveDraftAndSignUp = useCallback(
    async (draft: GuestDraft) => {
      try {
        await saveGuestDraft(draft);
      } catch {
        // Without browser storage the visitor re-selects files after sign-up.
      }
      router.push(CREATE_HIVE_AFTER_SIGN_UP_PATH);
    },
    [router],
  );
  const guestComposer = useHiveComposer(saveDraftAndSignUp);
  const { composerProps } = guestComposer;

  return (
    <div className="flex w-full flex-col items-center">
      <div className="mt-8 w-full">
        <HiveComposer {...composerProps} presentation="landing" />
        <div className="mt-3 flex justify-center">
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
        {FRONT_PAGE_COPY.clientsPrompt}{" "}
        <Link href={clientsSignInPath()} className="font-medium text-ink-2 underline decoration-line underline-offset-2 hover:text-ink">
          {FRONT_PAGE_COPY.clientsStart}
        </Link>
      </p>
    </div>
  );
}
