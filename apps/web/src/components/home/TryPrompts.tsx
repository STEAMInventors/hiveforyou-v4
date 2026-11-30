"use client";

import { FRONT_PAGE_COPY } from "@/content/front-page";

/** Suggestion chips. Each one fills the composer and focuses it. */
export function TryPrompts({ onPick }: { onPick: (text: string) => void }) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
      <span className="text-[14px] font-medium text-ink-2">{FRONT_PAGE_COPY.tryLabel}</span>
      {FRONT_PAGE_COPY.tryPrompts.map((chip) => (
        <button
          key={chip.label}
          type="button"
          className="inline-flex min-h-11 items-center rounded-pill border border-line bg-paper px-3 text-left text-[14px] font-medium text-ink hover:bg-mist"
          onClick={() => onPick(chip.text)}
        >
          {chip.label}
        </button>
      ))}
    </div>
  );
}
