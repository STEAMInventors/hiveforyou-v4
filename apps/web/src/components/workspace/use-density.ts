"use client";

import { useUiAudience } from "@/components/workspace/workspace-context";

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
