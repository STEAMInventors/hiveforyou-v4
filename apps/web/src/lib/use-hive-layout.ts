"use client";

import { useEffect, useState } from "react";

/** Phone under 760, tablet through 1099, desktop from 1100. */
export type HiveBreakpoint = "phone" | "tablet" | "desktop";

/**
 * Desktop until matchMedia runs, so the server render and the first client render match.
 * A missing matchMedia stays on the desktop menu.
 */
export function useHiveLayout(): HiveBreakpoint {
  const [layout, setLayout] = useState<HiveBreakpoint>("desktop");

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const desktop = window.matchMedia("(min-width: 1100px)");
    const phone = window.matchMedia("(max-width: 759px)");
    const tablet = window.matchMedia("(min-width: 760px) and (max-width: 1099px)");
    const apply = () => {
      const next: HiveBreakpoint = desktop.matches ? "desktop" : phone.matches ? "phone" : tablet.matches ? "tablet" : "desktop";
      setLayout((current) => (current === next ? current : next));
    };
    apply();
    desktop.addEventListener("change", apply);
    phone.addEventListener("change", apply);
    tablet.addEventListener("change", apply);
    return () => {
      desktop.removeEventListener("change", apply);
      phone.removeEventListener("change", apply);
      tablet.removeEventListener("change", apply);
    };
  }, []);

  return layout;
}
