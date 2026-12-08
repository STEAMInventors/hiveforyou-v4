"use client";

import { useEffect, useState } from "react";

/** Phones offer the camera first. Wider screens keep the file picker only. */
export function useImageCapture(): "environment" | undefined {
  const [capture, setCapture] = useState<"environment" | undefined>(undefined);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const phone = window.matchMedia("(max-width: 759px)");
    const apply = () => setCapture(phone.matches ? "environment" : undefined);
    apply();
    phone.addEventListener("change", apply);
    return () => phone.removeEventListener("change", apply);
  }, []);

  return capture;
}
