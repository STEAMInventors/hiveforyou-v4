"use client";

import { useEffect, useState } from "react";

import { HiveMark } from "./HiveMark";

function printedStamp(now: Date): string {
  const date = new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(now);
  const time = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(now);
  const zone =
    new Intl.DateTimeFormat("en-US", { timeZoneName: "short" })
      .formatToParts(now)
      .find((part) => part.type === "timeZoneName")?.value ?? "";
  return `${date}, ${time}${zone ? ` ${zone}` : ""}`;
}

/** Print-only header and footer. Hidden on screen. The stamp refreshes on beforeprint. */
export function ReportPrintChrome({ title }: { title: string }) {
  const [stamp, setStamp] = useState("");

  useEffect(() => {
    const write = () => setStamp(printedStamp(new Date()));
    write();
    window.addEventListener("beforeprint", write);
    return () => window.removeEventListener("beforeprint", write);
  }, []);

  return (
    <>
      <header className="report-print-only report-print-header" data-testid="report-print-header">
        <span className="inline-flex items-center gap-2">
          <HiveMark className="h-[18px] w-[18px]" />
          <span className="font-brand text-[18px] font-semibold tracking-[-0.03em] text-ink">HiveForYou</span>
        </span>
        <span className="min-w-0 truncate text-right text-[11px] text-ink-2">{title}</span>
      </header>
      <footer className="report-print-only report-print-footer" data-testid="report-print-footer">
        <span>
          Prepared with HiveForYou · hiveforyou.com · Printed {stamp || "…"}
        </span>
        <span className="report-print-page" aria-hidden />
      </footer>
    </>
  );
}
