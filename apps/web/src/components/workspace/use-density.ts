"use client";

import { useUiAudience, useWorkspaceChrome } from "@/components/workspace/workspace-context";

/** Pro lists are denser. Parent lists keep the reading size. */
export function useDensity() {
  const audience = useUiAudience();
  const pro = audience === "pro";
  return {
    pro,
    rowClass: pro ? "min-h-10 text-[13.5px]" : "min-h-12 text-[15px]",
    bodyClass: pro ? "text-[13.5px]" : "text-[15px]",
  };
}

/**
 * Parent and client hives use the parent status colours. Outside a hive workspace the
 * default stays professional, so a list that is not inside the shell does not turn coral into honey.
 */
export function useStatusAudience(): "parent" | "pro" {
  const inWorkspace = useWorkspaceChrome();
  const audience = useUiAudience();
  if (!inWorkspace) return "pro";
  return audience === "pro" ? "pro" : "parent";
}
