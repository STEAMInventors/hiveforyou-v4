"use client";

import { useStatusAudience } from "@/components/workspace/use-density";

export function ProgressMeter({
  received,
  total,
  fullWidth = false,
  labelled = false,
  caption = true,
  ariaLabel,
  fill,
}: {
  received: number;
  total: number;
  fullWidth?: boolean;
  labelled?: boolean;
  /** Shows "<done> of <total>" when the caller does not already print that sentence. */
  caption?: boolean;
  /** Overrides the default "N of M documents in" label. */
  ariaLabel?: string;
  /** Ink in a professional view, blue in a parent view. */
  fill?: "ink" | "blue";
}) {
  const audience = useStatusAudience();
  if (total <= 0) return null;
  const filled = Math.max(0, Math.min(received, total));
  const width = Math.min(100, Math.round((filled / total) * 100));
  const tone = fill ?? (audience === "parent" ? "blue" : "ink");
  const label = ariaLabel ?? (labelled ? `${filled} of ${total} documents in` : `${filled} of ${total}`);
  return (
    <div>
      {labelled ? (
        <p className="m-0 text-meta tabular-nums text-ink-2">
          {filled} of {total} documents in
        </p>
      ) : caption ? (
        <p className="m-0 text-[13px] tabular-nums text-ink-2">
          {filled} of {total}
        </p>
      ) : null}
      <div
        className={`mt-2 h-1 overflow-hidden rounded-full bg-line ${fullWidth ? "max-w-none" : "max-w-[420px]"}`}
        role="progressbar"
        aria-valuenow={filled}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-label={label}
        data-testid="progress-meter"
        data-fill={tone}
      >
        <div className={`h-full ${tone === "blue" ? "bg-blue" : "bg-ink"}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}
