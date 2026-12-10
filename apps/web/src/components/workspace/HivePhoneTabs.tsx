"use client";

import type { Hive } from "@hiveforyou/contracts";
import Link from "next/link";
import { useEffect, useState } from "react";

import type { StartingView } from "@/lib/auth/profile";
import { hiveMenuNavForHive, hiveMenuTabForSection, type HiveMenuNavItem } from "@/lib/hive-menu-tabs";
import { hiveSectionPath, type HiveWorkspaceSection } from "@/lib/hive-routes";
import { showsFirmThreePane } from "@/lib/hives/firm-board";
import { printReport } from "@/components/study/print-report";
import { MenuHex } from "@/components/ui/frame-marks";
import { phoneTabLabel, sectionShortLabel, uiAudienceForHive } from "@/lib/ui-words";

const PHONE_SLOTS: HiveWorkspaceSection[] = ["board", "documents", "study", "reports"];
const PHONE_SLOT_SET = new Set<HiveWorkspaceSection>(PHONE_SLOTS);

function sameSlot(section: HiveWorkspaceSection, active: HiveWorkspaceSection): boolean {
  if (section === "study") return active === "study" || active === "findings";
  return section === active;
}

type HiveMenuBits = {
  hive: Hive;
  startingView: StartingView;
  active: HiveWorkspaceSection;
};

function useMenu(hive: Hive, startingView: StartingView) {
  const staffClientHive = showsFirmThreePane(hive);
  const items = hiveMenuNavForHive({ staffClientHive, professional: startingView === "clients" });
  const audience = uiAudienceForHive(hive, startingView);
  return { items, audience };
}

export function HivePhoneTabs({ hive, startingView, active }: HiveMenuBits) {
  const { items, audience } = useMenu(hive, startingView);
  const [moreOpen, setMoreOpen] = useState(false);
  const slots = [...PHONE_SLOT_SET].map((section) => items.find((item) => item.section === section)).filter(
    (item): item is HiveMenuNavItem => Boolean(item),
  );
  const more = items.filter((item) => !PHONE_SLOT_SET.has(item.section) && item.section !== "findings");
  const moreCurrent = more.some((item) => sameSlot(item.section, active));

  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMoreOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moreOpen]);

  return (
    <div data-testid="hive-phone-tabs" data-print-chrome="" className="flex min-w-0 flex-col min-[760px]:hidden">
      <nav
        aria-label="Hive pages"
        className="grid shrink-0 grid-cols-5 border-t border-line bg-paper pb-[env(safe-area-inset-bottom)]"
      >
        {slots.map((item) => {
          const current = sameSlot(item.section, active);
          return (
            <Link
              key={item.section}
              href={hiveSectionPath(hive.id, item.section)}
              data-tab={item.tab}
              aria-current={current ? "page" : undefined}
              className={`flex min-h-14 flex-col items-center justify-center gap-[3px] px-1 text-[11.5px] leading-[1.15] no-underline ${
                current ? "font-semibold text-blue-deep" : "font-medium text-ink-2"
              }`}
            >
              <span aria-hidden className={`h-[3px] w-6 rounded-[2px] ${current ? "bg-blue-deep" : "bg-transparent"}`} />
              <span>{phoneTabLabel(item.section, audience)}</span>
            </Link>
          );
        })}
        <button
          type="button"
          data-testid="hive-phone-more"
          data-tab={moreCurrent ? hiveMenuTabForSection(active) : undefined}
          aria-current={moreCurrent ? "page" : undefined}
          aria-expanded={moreOpen}
          className={`flex min-h-14 flex-col items-center justify-center gap-[3px] border-0 bg-transparent px-1 text-[11.5px] leading-[1.15] ${
            moreCurrent ? "font-semibold text-blue-deep" : "font-medium text-ink-2"
          }`}
          onClick={() => setMoreOpen(true)}
        >
          <span aria-hidden className={`h-[3px] w-6 rounded-[2px] ${moreCurrent ? "bg-blue-deep" : "bg-transparent"}`} />
          <span>{phoneTabLabel("more", audience)}</span>
        </button>
      </nav>
      {moreOpen ? (
        <div className="fixed inset-0 z-[70] flex items-end min-[760px]:hidden" data-testid="hive-more-sheet">
          <button type="button" className="absolute inset-0 border-0 bg-ink/35" aria-label="Close" onClick={() => setMoreOpen(false)} />
          <div
            role="dialog"
            aria-label="More pages"
            className="relative flex max-h-[92dvh] w-full flex-col rounded-t-[14px] border border-line-strong bg-paper shadow-pop"
          >
            <div className="flex h-11 items-center justify-center" aria-hidden>
              <span className="h-1 w-10 rounded-full bg-line-strong" />
            </div>
            <ul className="m-0 flex list-none flex-col p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
              {active === "reports" ? (
                <>
                  <li>
                    <button
                      type="button"
                      className="flex min-h-11 w-full items-center rounded-[9px] border-0 bg-transparent px-3 text-left text-[15px] text-ink"
                      onClick={() => {
                        setMoreOpen(false);
                        document.querySelector<HTMLButtonElement>("[data-testid='generate-again']")?.click();
                      }}
                    >
                      Generate again
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="flex min-h-11 w-full items-center rounded-[9px] border-0 bg-transparent px-3 text-left text-[15px] text-ink"
                      onClick={() => {
                        setMoreOpen(false);
                        printReport();
                      }}
                    >
                      Print or save as PDF
                    </button>
                  </li>
                </>
              ) : null}
              {more.map((item) => (
                <li key={item.section}>
                  <Link
                    href={hiveSectionPath(hive.id, item.section)}
                    data-tab={item.tab}
                    aria-current={sameSlot(item.section, active) ? "page" : undefined}
                    className={`group flex min-h-11 items-center gap-2.5 rounded-[9px] px-3 text-[15px] no-underline ${
                      sameSlot(item.section, active) ? "bg-blue-deep font-semibold text-paper" : "font-medium text-ink-2 hover:bg-mist"
                    }`}
                    onClick={() => setMoreOpen(false)}
                  >
                    <MenuHex />
                    {sectionShortLabel(item.section, audience)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
    </div>
  );
}
