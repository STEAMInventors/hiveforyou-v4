"use client";

import type { Hive } from "@hiveforyou/contracts";

import { HiveBoardPeople } from "@/components/hives/HiveBoardPeople";
import type { StartingView } from "@/lib/auth/profile";
import type { HiveWorkspaceSection } from "@/lib/hive-routes";

import { HiveHeaderAskSlot, useHiveHeaderSlots } from "./hive-header-actions";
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
  currentUserId?: string | null;
};

export function HiveWorkspaceHead({ hive, hideSubline = false, currentUserId = null }: HiveWorkspaceHeadProps) {
  const slots = useHiveHeaderSlots();
  const ownHive = hive.kind === "own" || !hive.firmId;
  const purpose = hive.description?.trim();
  const subLine = ownHive
    ? purpose
      ? `${purpose} · Your hive`
      : "Your hive"
    : purpose
      ? `${purpose} · for ${hive.name}`
      : `for ${hive.name}`;
  const meta = slots?.meta ?? (hideSubline ? null : subLine);

  return (
    <header className="hivehead flex flex-col gap-3 pb-1" data-testid="hive-workspace-head">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="m-0 font-brand text-title-sm font-semibold text-ink min-[760px]:text-title">{hive.name}</h1>
          {meta ? <div className="mt-1 text-[13px] leading-[1.45] text-ink-3">{meta}</div> : null}
        </div>
        <div className="mt-1 hidden shrink-0 items-center gap-2 min-[760px]:flex" data-testid="hive-header-actions">
          {currentUserId ? (
            <HiveBoardPeople
              hive={hive}
              currentUserId={currentUserId}
              appearance="avatars"
              showInviteButton={false}
              canInvite={false}
            />
          ) : null}
          <HiveHeaderAskSlot className="flex items-center" />
        </div>
      </div>
    </header>
  );
}
