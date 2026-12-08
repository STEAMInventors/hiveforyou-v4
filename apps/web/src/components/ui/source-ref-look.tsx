/** The `.ref` look (DESIGN §3 "Source reference"), shared by the interactive SourceRef and static previews. */
export const SOURCE_REF_CLASS =
  "inline-flex h-6 max-w-full min-w-0 items-center gap-1 rounded-ref border border-cite-ring bg-cite px-2 text-[12px] font-medium text-ink-2";

export function SourceRefIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" className="shrink-0" aria-hidden>
      <path
        fill="currentColor"
        d="M3.15 1.6L4.41 2.33L4.41 3.77L3.15 4.5L1.89 3.77L1.89 2.32ZM6.85 1.6L8.11 2.33L8.11 3.77L6.85 4.5L5.59 3.77L5.59 2.32ZM5 4.4L6.26 5.13L6.26 6.57L5 7.3L3.74 6.57L3.74 5.13Z"
      />
    </svg>
  );
}
