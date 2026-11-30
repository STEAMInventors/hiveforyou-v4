"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { SignInPanel } from "@/components/auth/SignInPanel";
import { saveGuestDraft, type GuestDraft } from "@/lib/guest-draft";
import { MY_HIVES_CREATE_PATH, MY_HIVES_PATH } from "@/lib/hive-routes";

type PanelState = {
  open: boolean;
  startClients: boolean;
  createAccount: boolean;
  nextPath: string;
  intentText: string;
  initialStep: "email" | "code";
  initialEmail?: string;
};

type FrontSignInContextValue = {
  openProfessional: () => void;
  openFromDraft: (draft: GuestDraft) => Promise<void>;
};

const FrontSignInContext = createContext<FrontSignInContextValue | null>(null);

function closedPanel(initialPanel: "closed" | "email" | "code"): PanelState {
  return {
    open: initialPanel !== "closed",
    startClients: false,
    createAccount: false,
    nextPath: MY_HIVES_CREATE_PATH,
    intentText: "",
    initialStep: initialPanel === "code" ? "code" : "email",
    initialEmail: initialPanel === "code" ? "ada@example.com" : undefined,
  };
}

/** Owns the front-page sign-in sheet so the composer and the professionals band open the same panel. */
export function FrontSignInProvider({
  children,
  initialPanel = "closed",
}: {
  children: ReactNode;
  initialPanel?: "closed" | "email" | "code";
}) {
  const [panel, setPanel] = useState<PanelState>(() => closedPanel(initialPanel));

  const openProfessional = useCallback(() => {
    setPanel({
      open: true,
      startClients: true,
      createAccount: true,
      nextPath: MY_HIVES_PATH,
      intentText: "",
      initialStep: "email",
      initialEmail: undefined,
    });
  }, []);

  const openFromDraft = useCallback(async (draft: GuestDraft) => {
    try {
      await saveGuestDraft(draft);
    } catch {
      // Without browser storage the visitor re-selects files after sign-in.
    }
    setPanel({
      open: true,
      startClients: false,
      createAccount: false,
      nextPath: MY_HIVES_CREATE_PATH,
      intentText: draft.intentText,
      initialStep: "email",
      initialEmail: undefined,
    });
  }, []);

  const close = useCallback(() => {
    setPanel((current) => ({ ...current, open: false }));
  }, []);

  const value = useMemo(() => ({ openProfessional, openFromDraft }), [openFromDraft, openProfessional]);

  return (
    <FrontSignInContext.Provider value={value}>
      {children}
      <SignInPanel
        open={panel.open}
        nextPath={panel.nextPath}
        startClients={panel.startClients}
        createAccount={panel.createAccount}
        intentText={panel.intentText}
        initialStep={panel.initialStep}
        initialEmail={panel.initialEmail}
        onClose={close}
      />
    </FrontSignInContext.Provider>
  );
}

export function useFrontSignIn(): FrontSignInContextValue {
  const value = useContext(FrontSignInContext);
  if (!value) {
    throw new Error("useFrontSignIn must be used inside FrontSignInProvider");
  }
  return value;
}
