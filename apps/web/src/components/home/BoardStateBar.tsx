"use client";

import Link from "next/link";

import { StatusDot, type StatusDotState } from "@/components/ui/StatusDot";
import { useStatusAudience } from "@/components/workspace/use-density";

export type BoardStateCounts = {
  needs: number;
  changed: number;
  missing: number;
  checked: number;
};

const ORDER: readonly { key: keyof BoardStateCounts; state: StatusDotState; word: string }[] = [
  { key: "needs", state: "needs", word: "to review" },
  { key: "changed", state: "changed", word: "changed" },
  { key: "missing", state: "missing", word: "missing" },
  { key: "checked", state: "checked", word: "checked" },
];

/** Brand-guide order: to review, changed, missing, checked. Zero counts are left out. */
export function BoardStateBar({
  counts,
  hrefs,
}: {
  counts: BoardStateCounts;
  hrefs?: Partial<Record<keyof BoardStateCounts, string>>;
}) {
  const audience = useStatusAudience();
  const shown = ORDER.filter((item) => counts[item.key] > 0);
  if (shown.length === 0) return null;
  return (
    <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-2 p-0" aria-label="Hive status" data-testid="board-state-bar">
      {shown.map((item) => {
        const label = `${counts[item.key]} ${item.word}`;
        const href = hrefs?.[item.key];
        const dot = <StatusDot state={item.state} label={label} audience={audience} linked={Boolean(href)} />;
        return (
          <li key={item.key}>
            {href ? (
              <Link href={href} data-hit="44" className="text-ink no-underline hover:underline">
                {dot}
              </Link>
            ) : (
              dot
            )}
          </li>
        );
      })}
    </ul>
  );
}
