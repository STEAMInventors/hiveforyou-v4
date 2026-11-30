"use client";

import { useRef, useState } from "react";

import { HERO_PREVIEW, type HeroPreviewPoint, type HeroPreviewTone } from "@/content/front-page";

const TONE_TEXT: Record<HeroPreviewTone, string> = {
  coral: "text-coral-deep",
  leaf: "text-leaf-deep",
  blue: "text-blue-deep",
};

const TONE_DOT: Record<HeroPreviewTone, string> = {
  coral: "bg-coral",
  leaf: "bg-leaf",
  blue: "bg-blue",
};

const VIEWS = {
  parent: HERO_PREVIEW.parent,
  professional: HERO_PREVIEW.professional,
} as const;

function PreviewTags({ point }: { point: HeroPreviewPoint }) {
  if (point.sources.length === 0 && (point.rules?.length ?? 0) === 0) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {point.sources.map((source) => (
        <span
          key={source}
          className="inline-flex min-h-7 items-center rounded-tag bg-honey-wash px-2 font-mono text-[12px] leading-none text-ink"
        >
          {source}
        </span>
      ))}
      {point.rules?.map((rule) => (
        <span
          key={rule}
          className="inline-flex min-h-7 items-center rounded-tag bg-blue-wash px-2 font-mono text-[12px] leading-none text-blue-deep"
        >
          {rule}
        </span>
      ))}
    </div>
  );
}

/** Live preview of a synthetic review. Source tags are display only. */
export function HeroPreview() {
  const [index, setIndex] = useState(0);
  const tabsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const tab = HERO_PREVIEW.tabs[index] ?? HERO_PREVIEW.tabs[0];
  const points = VIEWS[tab.id];

  function move(next: number) {
    const count = HERO_PREVIEW.tabs.length;
    const wrapped = (next + count) % count;
    setIndex(wrapped);
    tabsRef.current[wrapped]?.focus();
  }

  return (
    <article className="rounded-[24px] border border-line bg-paper p-5 shadow-rest min-[1024px]:p-6">
      <p className="m-0 font-brand text-[20px] font-semibold tracking-[-0.02em] text-ink">{HERO_PREVIEW.title}</p>
      <p className="m-0 mt-1 text-[13.5px] text-ink-2">{HERO_PREVIEW.sub}</p>
      <div role="tablist" aria-label="Report view" className="mt-4 flex gap-2">
        {HERO_PREVIEW.tabs.map((item, itemIndex) => {
          const selected = itemIndex === index;
          return (
            <button
              key={item.id}
              ref={(node) => {
                tabsRef.current[itemIndex] = node;
              }}
              type="button"
              role="tab"
              id={`hero-preview-tab-${item.id}`}
              aria-selected={selected}
              aria-controls={`hero-preview-panel-${item.id}`}
              tabIndex={selected ? 0 : -1}
              className={`inline-flex min-h-11 items-center rounded-pill border bg-transparent px-3 text-[14px] font-medium ${
                selected ? "border-ink text-ink" : "border-line text-ink-2 hover:bg-mist"
              }`}
              onClick={() => setIndex(itemIndex)}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight") {
                  event.preventDefault();
                  move(itemIndex + 1);
                } else if (event.key === "ArrowLeft") {
                  event.preventDefault();
                  move(itemIndex - 1);
                }
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id={`hero-preview-panel-${tab.id}`}
        aria-labelledby={`hero-preview-tab-${tab.id}`}
        className="mt-4 flex flex-col gap-4"
      >
        {points.map((point) => (
          <div key={point.label}>
            <div className="flex items-start gap-2">
              <span className={`mt-[7px] h-2 w-2 shrink-0 rounded-full ${TONE_DOT[point.tone]}`} aria-hidden />
              <p className={`m-0 text-[13px] font-semibold ${TONE_TEXT[point.tone]}`}>{point.label}</p>
            </div>
            <p className="m-0 mt-1 pl-4 text-[15px] leading-[1.5] text-ink">{point.text}</p>
            <div className="pl-4">
              <PreviewTags point={point} />
            </div>
          </div>
        ))}
      </div>
      <p className="m-0 mt-5 text-[13px] text-ink-3">{HERO_PREVIEW.footer}</p>
    </article>
  );
}
