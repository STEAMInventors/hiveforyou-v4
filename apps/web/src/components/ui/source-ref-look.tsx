/** The `.ref` look (DESIGN §3 "Source reference"), shared by the interactive SourceRef and static previews. */
export const SOURCE_REF_CLASS =
  "inline-flex h-6 max-w-full min-w-0 items-center gap-1 rounded-ref border border-cite-ring bg-cite px-2 text-[12px] font-medium text-ink-2";

// Brand mark.
export function SourceRefIcon() {
  return (
    <svg width="10" height="14" viewBox="16 1 68 98" className="shrink-0" aria-hidden>
      <polygon points="50,2.4 65.24,11.2 65.24,28.8 50,37.6 34.76,28.8 34.76,11.2" fill="#3B7CF6" />
      <polygon points="67.32,32.4 82.56,41.2 82.56,58.8 67.32,67.6 52.08,58.8 52.08,41.2" fill="#EF5143" />
      <polygon points="50,62.4 65.24,71.2 65.24,88.8 50,97.6 34.76,88.8 34.76,71.2" fill="#F6B826" />
      <polygon points="32.68,32.4 47.92,41.2 47.92,58.8 32.68,67.6 17.44,58.8 17.44,41.2" fill="#2FA35A" />
    </svg>
  );
}
