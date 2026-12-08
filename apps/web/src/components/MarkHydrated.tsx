"use client";

import { useEffect } from "react";

/** Lets the screenshot check wait until the client has mounted. */
export function MarkHydrated() {
  useEffect(() => {
    document.documentElement.dataset.hydrated = "1";
  }, []);
  return null;
}
