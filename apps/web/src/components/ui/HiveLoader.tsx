"use client";

import { useEffect, useState } from "react";

const SHOW_AFTER_MS = 300;

/** The hive mark from docs/prototypes/hive-loader-v1.html. CSS lives in globals.css. */
export function HiveLoader({ label }: { label: string }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), SHOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (!visible) return null;
  return (
    <div className="hive-loader" role="status" aria-live="polite">
      <svg viewBox="16 1 68 98" aria-hidden="true">
        <polygon points="50,2.4 65.24,11.2 65.24,28.8 50,37.6 34.76,28.8 34.76,11.2" fill="#3B7CF6" />
        <polygon points="67.32,32.4 82.56,41.2 82.56,58.8 67.32,67.6 52.08,58.8 52.08,41.2" fill="#EF5143" />
        <polygon points="50,62.4 65.24,71.2 65.24,88.8 50,97.6 34.76,88.8 34.76,71.2" fill="#F6B826" />
        <polygon points="32.68,32.4 47.92,41.2 47.92,58.8 32.68,67.6 17.44,58.8 17.44,41.2" fill="#2FA35A" />
      </svg>
      <p>{label}</p>
    </div>
  );
}
