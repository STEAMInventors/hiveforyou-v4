"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

import { SignInPanel } from "@/components/auth/SignInPanel";
import { suggestWho, WHO_PRACTICE_REASON, type WhoChoice } from "@/content/front-page";
import { saveGuestDraft, type GuestDraft } from "@/lib/guest-draft";
import { MY_HIVES_CREATE_PATH, MY_HIVES_PATH } from "@/lib/hive-routes";

type LiveDraft = {
  intentText: string;
  fileCount: number;
};

type PanelState = {
  open: boolean;
  showWho: boolean;
  whoChoice: WhoChoice | null;
  whoReason: string | null;
  fileCount: number;
  startClients: boolean;
  createAccount: boolean;
  nextPath: string;
  intentText: string;
  initialStep: "email" | "code";
  initialEmail?: string;
};

export type FrontPanelStart = "closed" | "email" | "code" | "who-family" | "who-clients";

type FrontSignInContextValue = {
  openProfessional: () => void;
  openSignUp: () => void;
  openSignIn: () => void;
  openFromDraft: (draft: GuestDraft) => Promise<void>;
  setLiveDraft: (draft: LiveDraft) => void;
};

const FrontSignInContext = createContext<FrontSignInContextValue | null>(null);

const FAMILY_SAMPLE = "My son's school sent his plan and I want to know what to ask before the meeting.";
const CLIENTS_SAMPLE = "I am writing on behalf of a client about a notice.";

function nextForDraft(draft: LiveDraft): string {
  return draft.intentText.trim() || draft.fileCount > 0 ? MY_HIVES_CREATE_PATH : MY_HIVES_PATH;
}

function whoFromText(draft: LiveDraft): Pick<PanelState, "whoChoice" | "whoReason" | "fileCount" | "intentText" | "nextPath"> {
  const suggested = suggestWho(draft.intentText);
  return {
    whoChoice: suggested?.choice ?? null,
    whoReason: suggested?.reason ?? null,
    fileCount: draft.fileCount,
    intentText: draft.intentText,
    nextPath: nextForDraft(draft),
  };
}

function whoForPractice(draft: LiveDraft): Pick<PanelState, "whoChoice" | "whoReason" | "fileCount" | "intentText" | "nextPath"> {
  return {
    whoChoice: "clients",
    whoReason: WHO_PRACTICE_REASON,
    fileCount: draft.fileCount,
    intentText: draft.intentText,
    nextPath: nextForDraft(draft),
  };
}

function closedPanel(initialPanel: FrontPanelStart): PanelState {
  if (initialPanel === "who-family" || initialPanel === "who-clients") {
    const clients = initialPanel === "who-clients";
    const intentText = clients ? CLIENTS_SAMPLE : FAMILY_SAMPLE;
    const suggested = clients ? { choice: "clients" as const, reason: WHO_PRACTICE_REASON } : suggestWho(intentText);
    return {
      open: true,
      showWho: true,
      whoChoice: suggested?.choice ?? null,
      whoReason: suggested?.reason ?? null,
      fileCount: clients ? 0 : 1,
      startClients: false,
      createAccount: true,
      nextPath: MY_HIVES_CREATE_PATH,
      intentText,
      initialStep: "email",
    };
  }
  return {
    open: initialPanel !== "closed",
    showWho: false,
    whoChoice: null,
    whoReason: null,
    fileCount: 0,
    startClients: false,
    createAccount: false,
    nextPath: MY_HIVES_CREATE_PATH,
    intentText: "",
    initialStep: initialPanel === "code" ? "code" : "email",
    initialEmail: initialPanel === "code" ? "ada@example.com" : undefined,
  };
}

/** Owns the front-page sign-in sheet so the composer, header, and professionals band open the same panel. */
export function FrontSignInProvider({
  children,
  initialPanel = "closed",
}: {
  children: ReactNode;
  initialPanel?: FrontPanelStart;
}) {
  const [panel, setPanel] = useState<PanelState>(() => closedPanel(initialPanel));
  const draftRef = useRef<LiveDraft>({ intentText: "", fileCount: 0 });

  const setLiveDraft = useCallback((draft: LiveDraft) => {
    draftRef.current = draft;
  }, []);

  const openWho = useCallback((draft: LiveDraft, practice: boolean) => {
    setPanel({
      open: true,
      showWho: true,
      startClients: false,
      createAccount: true,
      initialStep: "email",
      initialEmail: undefined,
      ...(practice ? whoForPractice(draft) : whoFromText(draft)),
    });
  }, []);

  const openProfessional = useCallback(() => {
    openWho(draftRef.current, true);
  }, [openWho]);

  const openSignUp = useCallback(() => {
    openWho(draftRef.current, false);
  }, [openWho]);

  const openSignIn = useCallback(() => {
    const draft = draftRef.current;
    setPanel({
      open: true,
      showWho: false,
      whoChoice: null,
      whoReason: null,
      fileCount: draft.fileCount,
      startClients: false,
      createAccount: false,
      nextPath: MY_HIVES_PATH,
      intentText: draft.intentText,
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
    openWho({ intentText: draft.intentText, fileCount: draft.files.length }, false);
  }, [openWho]);

  const close = useCallback(() => {
    setPanel((current) => ({ ...current, open: false }));
  }, []);

  const continueWho = useCallback((choice: WhoChoice) => {
    setPanel((current) => ({
      ...current,
      showWho: false,
      whoChoice: choice,
      startClients: choice === "clients",
      createAccount: true,
    }));
  }, []);

  const signInInstead = useCallback(() => {
    setPanel((current) => ({
      ...current,
      showWho: false,
      createAccount: false,
      startClients: false,
    }));
  }, []);

  const value = useMemo(
    () => ({ openProfessional, openSignUp, openSignIn, openFromDraft, setLiveDraft }),
    [openFromDraft, openProfessional, openSignIn, openSignUp, setLiveDraft],
  );

  return (
    <FrontSignInContext.Provider value={value}>
      {children}
      <SignInPanel
        open={panel.open}
        nextPath={panel.nextPath}
        startClients={panel.startClients}
        createAccount={panel.createAccount}
        intentText={panel.intentText}
        fileCount={panel.fileCount}
        showWho={panel.showWho}
        whoChoice={panel.whoChoice}
        whoReason={panel.whoReason}
        initialStep={panel.initialStep}
        initialEmail={panel.initialEmail}
        onContinueWho={continueWho}
        onSignInInstead={signInInstead}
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
