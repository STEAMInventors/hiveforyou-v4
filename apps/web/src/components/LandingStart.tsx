"use client";

import { useCallback, useState } from "react";

import { HiveComposer } from "@/components/HiveComposer";
import { AddFilesButton } from "@/components/hives/SourceFilePicker";
import { QUIET_BUTTON_CLASS } from "@/components/button-classes";
import { useHiveComposer } from "@/components/hives/useCreateHive";
import { SignInPanel } from "@/components/auth/SignInPanel";
import { FRONT_PAGE_COPY } from "@/content/front-page";
import { saveGuestDraft, type GuestDraft } from "@/lib/guest-draft";
import { MY_HIVES_CREATE_PATH, MY_HIVES_PATH } from "@/lib/hive-routes";

type PanelState = {
  open: boolean;
  startClients: boolean;
  nextPath: string;
  intentText: string;
};

/**
 * The front-page composer for everyone. `?for=self` still opens this page.
 * Continue and the clients line open sign-in over this page. The draft stays.
 */
export function LandingStart({ initialPanel = "closed" }: { initialPanel?: "closed" | "email" | "code" }) {
  const [panel, setPanel] = useState<PanelState>({
    open: initialPanel !== "closed",
    startClients: false,
    nextPath: MY_HIVES_CREATE_PATH,
    intentText: "",
  });

  const saveDraftAndSignIn = useCallback(async (draft: GuestDraft) => {
    try {
      await saveGuestDraft(draft);
    } catch {
      // Without browser storage the visitor re-selects files after sign-in.
    }
    setPanel({
      open: true,
      startClients: false,
      nextPath: MY_HIVES_CREATE_PATH,
      intentText: draft.intentText,
    });
  }, []);
  const guestComposer = useHiveComposer(saveDraftAndSignIn);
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
        <button
          type="button"
          className="border-0 bg-transparent p-0 font-medium text-ink-2 underline decoration-line underline-offset-2 hover:text-ink"
          onClick={() =>
            setPanel({
              open: true,
              startClients: true,
              nextPath: MY_HIVES_PATH,
              intentText: "",
            })
          }
        >
          {FRONT_PAGE_COPY.clientsPrompt}
        </button>
      </p>

      <SignInPanel
        open={panel.open}
        nextPath={panel.nextPath}
        startClients={panel.startClients}
        createAccount={panel.startClients}
        intentText={panel.intentText}
        initialStep={initialPanel === "code" ? "code" : "email"}
        initialEmail={initialPanel === "code" ? "ada@example.com" : undefined}
        onClose={() => setPanel((current) => ({ ...current, open: false }))}
      />
    </div>
  );
}
