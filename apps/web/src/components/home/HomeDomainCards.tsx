"use client";

import {
  DOMAIN_BADGE_LABEL,
  firstSentence,
  type ResolvedHomeDomain,
} from "@/content/front-page";

const BADGE_CLASS: Record<ResolvedHomeDomain["status"], string> = {
  ready: "bg-leaf-wash text-leaf-deep",
  coming: "bg-mist text-ink-3",
  any: "bg-blue-wash text-blue-deep",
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
      className="mx-auto mt-4 grid w-full max-w-[1100px] grid-cols-1 gap-3 min-[600px]:grid-cols-2 min-[1100px]:grid-cols-4"
    >
      {domains.map((domain) => (
        <button
          key={domain.id}
          type="button"
          className="rounded-[14px] border border-line bg-paper p-4 text-left hover:bg-mist"
          onClick={() => onPick(domain.prompt)}
        >
          <span
            className={`inline-flex min-h-7 items-center rounded-pill px-2.5 text-[12.5px] font-semibold ${BADGE_CLASS[domain.status]}`}
          >
            {DOMAIN_BADGE_LABEL[domain.status]}
          </span>
          <span className="mt-2 block font-brand text-[16px] font-semibold text-ink">{domain.title}</span>
          <span className="mt-1 block text-[13.5px] leading-[1.45] text-ink-3">{firstSentence(domain.text)}</span>
        </button>
      ))}
    </div>
  );
}
