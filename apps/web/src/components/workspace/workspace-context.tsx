"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { UiAudience } from "@/lib/ui-words";

const WorkspaceChromeContext = createContext(false);
const UiAudienceContext = createContext<UiAudience>("parent");

export function WorkspaceChromeProvider({
  children,
  audience = "parent",
}: {
  children: ReactNode;
  audience?: UiAudience;
}) {
  return (
    <WorkspaceChromeContext.Provider value={true}>
      <UiAudienceContext.Provider value={audience}>{children}</UiAudienceContext.Provider>
    </WorkspaceChromeContext.Provider>
  );
}

export function useWorkspaceChrome(): boolean {
  return useContext(WorkspaceChromeContext);
}

export function useUiAudience(): UiAudience {
  return useContext(UiAudienceContext);
}
