"use client";

import type { Hive } from "@hiveforyou/contracts";
import Link from "next/link";
import { useEffect, useState } from "react";

import type { StartingView } from "@/lib/auth/profile";
import { hiveMenuNavForHive } from "@/lib/hive-menu-tabs";
import { hiveSectionPath, type HiveWorkspaceSection } from "@/lib/hive-routes";
import { showsFirmThreePane } from "@/lib/hives/firm-board";
import { sectionLabel, sectionRailLabel, uiAudienceForHive } from "@/lib/ui-words";

import { HiveSidebar } from "./HiveSidebar";
import type { HiveSidebarCounts } from "./sidebar-counts";
import {
  NavIconAudit,
  NavIconBarChart,
  NavIconFile,
  NavIconFindings,
  NavIconHome,
  NavIconNote,
  NavIconPeople,
  NavIconTable,
  NavIconTimeline,
} from "./workspace-nav-icons";

const ICONS = {
  board: NavIconHome,
  documents: NavIconFile,
  study: NavIconFindings,
  findings: NavIconFindings,
  timeline: NavIconTimeline,
  reports: NavIconBarChart,
  tables: NavIconTable,
  notes: NavIconNote,
  audit: NavIconAudit,
  people: NavIconPeople,
} as const;

type HiveMenuRailProps = {
  hive: Hive;
  startingView: StartingView;
  active: HiveWorkspaceSection;
  counts: HiveSidebarCounts;
  assigneeLabel: string | null;
  assistantName: string;
};

/** 72px icon rail from 760px to 1099px. The toggle opens the full menu over the panel. */
export function HiveMenuRail(props: HiveMenuRailProps) {
  const { hive, startingView, active } = props;
  const [open, setOpen] = useState(false);
  const staffClientHive = showsFirmThreePane(hive);
  const items = hiveMenuNavForHive({ staffClientHive, professional: startingView === "clients" });
  const audience = uiAudienceForHive(hive, startingView);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div data-testid="hive-menu-rail" data-print-chrome="" className="hidden h-full w-[72px] shrink-0 min-[760px]:flex min-[1100px]:hidden">
      <nav
        aria-label="Hive pages"
        className="flex h-full w-full flex-col gap-0.5 overflow-y-auto bg-canvas px-1.5 py-3"
      >
        {items.map((item) => {
          const current = item.section === active || (item.section === "study" && active === "findings");
          const Icon = ICONS[item.section];
          const full = sectionLabel(item.section, audience);
          return (
            <Link
              key={item.section}
              href={hiveSectionPath(hive.id, item.section)}
              data-tab={item.tab}
              aria-label={full}
              title={full}
              aria-current={current ? "page" : undefined}
              className={`flex min-h-11 w-full flex-col items-center justify-center gap-0.5 rounded-[9px] px-0.5 py-1 text-center text-[11px] font-medium leading-[1.15] no-underline ${
                current ? "bg-blue-wash text-blue-deep" : "text-ink-2 hover:bg-hover"
              }`}
            >
              {Icon ? <Icon /> : null}
              <span className="max-w-full whitespace-normal">{sectionRailLabel(item.section, audience)}</span>
            </Link>
          );
        })}
        <button
          type="button"
          data-testid="hive-rail-toggle"
          aria-expanded={open}
          aria-label={open ? "Close menu" : "Open menu"}
          className="mt-auto flex h-11 w-full items-center justify-center rounded-[9px] border-0 bg-transparent text-ink-2 hover:bg-hover"
          onClick={() => setOpen(true)}
        >
          <span aria-hidden className="text-[18px] leading-none">
            »
          </span>
        </button>
      </nav>
      {open ? (
        <div className="fixed inset-0 z-[55]" data-testid="hive-menu-overlay">
          <button type="button" className="absolute inset-0 border-0 bg-ink/35" aria-label="Close menu" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-[232px] bg-canvas shadow-pop [&_aside]:!flex">
            <HiveSidebar {...props} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
