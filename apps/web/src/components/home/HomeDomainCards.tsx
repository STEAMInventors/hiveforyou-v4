"use client";

import {
  DOMAIN_BADGE_LABEL,
  firstSentence,
  type HomeCardTone,
  type ResolvedHomeDomain,
} from "@/content/front-page";

const BADGE_CLASS: Record<ResolvedHomeDomain["status"], string> = {
  ready: "bg-leaf-wash text-leaf-deep",
  coming: "bg-mist text-ink-3",
  any: "bg-blue-wash text-blue-deep",
};

const TONE_CLASS: Record<HomeCardTone, { edge: string; square: string }> = {
  blue: { edge: "bg-blue", square: "bg-blue-wash text-blue-deep" },
  coral: { edge: "bg-coral", square: "bg-coral-wash text-coral-deep" },
  honey: { edge: "bg-honey", square: "bg-honey-wash text-honey-deep" },
  leaf: { edge: "bg-leaf", square: "bg-leaf-wash text-leaf-deep" },
};

/** The four cards under the composer. Each one fills the box and focuses it. */
export function HomeDomainCards({
  domains,
  onPick,
}: {
  domains: readonly ResolvedHomeDomain[];
  onPick: (text: string) => void;
}) {
  return (
    <div
      id="domains"
      className="mx-auto mt-[22px] grid w-full max-w-[1060px] grid-cols-1 gap-3.5 min-[600px]:grid-cols-2 min-[1100px]:grid-cols-4"
    >
      {domains.map((domain) => {
        const tone = TONE_CLASS[domain.tone];
        return (
          <button
            key={domain.id}
            type="button"
            className="relative overflow-hidden rounded-[20px] border border-line bg-paper p-[18px] text-left hover:shadow-lift"
            onClick={() => onPick(domain.prompt)}
          >
            <span className={`absolute inset-x-0 top-0 h-1 ${tone.edge}`} aria-hidden />
            <span
              className={`absolute right-[18px] top-[22px] inline-flex min-h-7 items-center rounded-pill px-2.5 text-[12px] font-semibold ${BADGE_CLASS[domain.status]}`}
            >
              {DOMAIN_BADGE_LABEL[domain.status]}
            </span>
            <span
              className={`mb-2.5 grid h-9 w-9 place-items-center rounded-[10px] font-brand text-[16px] font-semibold ${tone.square}`}
              aria-hidden
            >
              {domain.mark}
            </span>
            <span className="mt-0 block font-brand text-[17px] font-semibold text-ink">{domain.title}</span>
            <span className="mt-1 block text-[14px] leading-[1.45] text-ink-3">{firstSentence(domain.text)}</span>
          </button>
        );
      })}
    </div>
  );
}
