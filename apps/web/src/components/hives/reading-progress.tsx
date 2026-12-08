"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { DOCUMENT_READ_POLL_INTERVAL_MS } from "@/components/hives/document-read-progress";
import { WarningIcon } from "@/components/ui/status-marks";
import { useStatusAudience } from "@/components/workspace/use-density";

import type { ReadingProgressModel } from "./reading-progress-model";

export type { ReadingDocument, ReadingProgressModel } from "./reading-progress-model";

/** Refresh the page on the same interval the documents screen uses while a read is running. */
export function useRefreshWhileReading(active: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => router.refresh(), DOCUMENT_READ_POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [active, router]);
}

export function ReadingProgress({ done, total, documents }: Omit<ReadingProgressModel, "active">) {
  const fill = useStatusAudience() === "parent" ? "bg-blue" : "bg-ink";
  const width = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return (
    <div className="mt-4" data-testid="reading-progress">
      <p className="m-0 text-[13px] text-ink-2">
        {done} of {total}
      </p>
      <div
        className="mt-2 h-1 overflow-hidden rounded-full bg-line"
        role="progressbar"
        aria-valuenow={done}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-label={`${done} of ${total}`}
      >
        <div className={`h-full ${fill}`} style={{ width: `${width}%` }} />
      </div>
      {documents.length > 0 ? (
        <ul className="m-0 mt-3 list-none p-0">
          {documents.map((document) => (
            <li key={`${document.state}-${document.fileName}`} className="flex items-center justify-between gap-3 border-b border-line py-2 text-[14px]">
              <span className="min-w-0 truncate text-ink">{document.fileName}</span>
              <span className={`inline-flex shrink-0 items-center gap-1 ${document.status === "Could not read" ? "font-semibold text-error-fg" : "text-ink-3"}`}>
                {document.status === "Could not read" ? <WarningIcon /> : null}
                {document.status}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
