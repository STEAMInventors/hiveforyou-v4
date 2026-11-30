"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

type Audience = "CUSTOMER" | "PRO";

const ShowSourcesContext = createContext(true);

export function useShowSources(): boolean {
  return useContext(ShowSourcesContext);
}

function storageKey(audience: Audience): string {
  return `hiveforyou.report-sources.${audience}`;
}

function defaultOn(audience: Audience): boolean {
  return audience !== "CUSTOMER";
}

/** Customer starts off. Professional starts on. The choice is stored per audience. */
export function useShowSourcesPreference(audience: Audience): { show: boolean; toggle: () => void } {
  const [show, setShow] = useState(() => defaultOn(audience));
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(storageKey(audience));
      if (stored === "on" || stored === "off") setShow(stored === "on");
      else setShow(defaultOn(audience));
    } catch {
      setShow(defaultOn(audience));
    }
  }, [audience]);
  const toggle = useCallback(() => {
    setShow((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(storageKey(audience), next ? "on" : "off");
      } catch {
        // A blocked store cannot keep the choice. This visit still follows the click.
      }
      return next;
    });
  }, [audience]);
  return { show, toggle };
}

export function ShowSourcesProvider({ show, children }: { show: boolean; children: ReactNode }) {
  return <ShowSourcesContext.Provider value={show}>{children}</ShowSourcesContext.Provider>;
}
