"use client";

import type { Hive } from "@hiveforyou/contracts";
import Link from "next/link";

import { ProgressMeter } from "@/components/ui/ProgressMeter";
import { StatusDot, type StatusAudience, type StatusDotState } from "@/components/ui/StatusDot";
import { useDensity } from "@/components/workspace/use-density";
import { hiveHomePath } from "@/lib/hive-routes";
import { hiveBadgeInitials } from "@/lib/hives/hive-badge-initials";
import { hiveRowStatuses, type HiveRowStatus } from "@/lib/hives/hive-list-copy";
import { formatHiveUpdated, hiveRowSubline } from "@/lib/hives/hive-row-copy";
import type { HiveSummary } from "@/server/hives/hive-summary";

import { HiveCardMenu } from "./HiveCardMenu";

const DOT_STATE: Record<HiveRowStatus["state"], StatusDotState> = {
  needs: "needs",
  changed: "changed",
  missing: "missing",
  unreadable: "missing",
  grey: "grey",
  leaf: "checked",
};

function MiniMeter({ received, total, fill }: { received: number; total: number; fill: "ink" | "blue" }) {
  return (
    <span className="block w-[120px] max-w-full" data-testid="row-meter">
      <ProgressMeter received={received} total={total} caption={false} fill={fill} ariaLabel={`${received} of ${total} documents in`} />
    </span>
  );
}

/**
 * One hive in Your hives. The whole row is a link to the hive; the options menu sits after it,
 * outside the link, as a quiet icon button.
 */
export function HivesListRow({
  hive,
  summary,
  viewerUserId,
  lastActivityAt,
  onRequestDelete,
  onKindChanged,
  audience = "pro",
}: {
  hive: Hive;
  summary: HiveSummary | undefined;
  viewerUserId: string | null;
  lastActivityAt: string;
  onRequestDelete: (hive: Hive) => void;
  onKindChanged: () => void | Promise<void>;
  audience?: StatusAudience;
}) {
  const density = useDensity();
  const sub = hiveRowSubline(hive, viewerUserId);
  const statuses = hiveRowStatuses(summary?.attention);
  const intake = summary?.intake;
  const showIntake = intake !== undefined && intake.total > 0;
  const updated = formatHiveUpdated(lastActivityAt);

  return (
    <li
      className={`flex list-none items-center gap-2 border-b border-line hover:bg-mist hover:shadow-[-10px_0_0_var(--mist),10px_0_0_var(--mist)] ${density.rowClass}`}
      data-testid="clients-home-row"
    >
      <Link
        href={hiveHomePath(hive.id)}
        className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-3.5 text-ink no-underline min-[760px]:grid-cols-[minmax(0,1.6fr)_150px_170px_minmax(0,1fr)] min-[760px]:gap-x-5"
      >
        <span className="flex min-w-0 items-center gap-3 max-[759px]:col-start-1 max-[759px]:row-start-1">
          <span
            aria-hidden
            className="inline-grid size-9 shrink-0 place-items-center rounded-[8px] bg-mist text-[12.5px] font-semibold text-ink-2"
          >
            {hiveBadgeInitials(hive.name)}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-semibold leading-[1.35]">{hive.name}</span>
            {sub ? <span className="block truncate text-[13px] leading-[1.4] text-ink-3">{sub}</span> : null}
          </span>
        </span>
        <span className="flex min-w-0 flex-col gap-[5px] max-[759px]:col-start-1 max-[759px]:row-start-2">
          {showIntake ? (
            <>
              <MiniMeter received={intake.received} total={intake.total} fill={audience === "parent" ? "blue" : "ink"} />
              <span className="text-meta tabular-nums text-ink-3">
                {intake.received} of {intake.total} documents in
              </span>
            </>
          ) : null}
        </span>
        <span className="flex flex-col gap-[3px] max-[759px]:col-start-2 max-[759px]:row-start-1 max-[759px]:items-end">
          {statuses.map((status) => (
            <StatusDot key={status.label} state={DOT_STATE[status.state]} label={status.label} audience={audience} />
          ))}
        </span>
        <span
          className="text-[13px] text-ink-3 min-[760px]:text-right max-[759px]:col-start-2 max-[759px]:row-start-2 max-[759px]:text-right"
          suppressHydrationWarning
        >
          {updated}
        </span>
      </Link>
      <HiveCardMenu
        hiveId={hive.id}
        hiveName={hive.name}
        hiveKind={hive.kind}
        allowLifeActions={hive.membershipRole !== "member" && hive.membershipRole !== "client" && hive.membershipRole !== "professional"}
        onDeleteHive={() => onRequestDelete(hive)}
        onKindChanged={onKindChanged}
        triggerClassName="flex size-11 shrink-0 items-center justify-center rounded-control text-ink-3 transition-colors hover:bg-hover hover:text-ink min-[760px]:size-8"
      />
    </li>
  );
}
