"use client";

import type { Hive } from "@hiveforyou/contracts";

import type { StartingView } from "@/lib/auth/profile";
import type { HiveWorkspaceSection } from "@/lib/hive-routes";

import type { HiveSidebarCounts } from "./sidebar-counts";

type HiveWorkspaceHeadProps = {
  hive: Hive;
  startingView: StartingView;
  active: HiveWorkspaceSection;
  counts: HiveSidebarCounts;
  assigneeLabel: string | null;
  assistantName: string;
  /** Overview draws the one meta line itself, so the head does not repeat it. */
  hideSubline?: boolean;
};

export function HiveWorkspaceHead({ hive, hideSubline = false }: HiveWorkspaceHeadProps) {
  const ownHive = hive.kind === "own" || !hive.firmId;
  const purpose = hive.description?.trim();
  const subLine = ownHive
    ? purpose
      ? `${purpose} · your hive`
      : "your hive"
    : purpose
      ? `${purpose} · for ${hive.name}`
      : `for ${hive.name}`;

  return (
    <header className="hivehead flex flex-col gap-3 pb-1" data-testid="hive-workspace-head">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 font-brand text-title-sm font-semibold text-ink min-[760px]:text-title">{hive.name}</h1>
          {hideSubline ? null : <p className="m-0 mt-1 text-[13px] leading-[1.45] text-ink-3">{subLine}</p>}
        </div>
      </div>
    </header>
  );
}
