import type { HiveWorkspaceSection } from "@/lib/hive-routes";

/** Concept v5 `data-tab` keys for the hive left menu and tabs. */
export type HiveMenuTab = "home" | "documents" | "study" | "timeline" | "report" | "tables" | "audit" | "notes";

export type HiveMenuNavItem = {
  tab: HiveMenuTab;
  section: HiveWorkspaceSection;
  staffOnly?: boolean;
  proOnly?: boolean;
};

export const HIVE_MENU_NAV: readonly HiveMenuNavItem[] = [
  { tab: "home", section: "board" },
  { tab: "documents", section: "documents" },
  { tab: "study", section: "study" },
  { tab: "timeline", section: "timeline" },
  { tab: "report", section: "reports" },
  { tab: "tables", section: "tables", proOnly: true },
  { tab: "audit", section: "audit" },
  { tab: "notes", section: "notes", staffOnly: true },
];

export function hiveMenuTabForSection(section: HiveWorkspaceSection): HiveMenuTab {
  const row = HIVE_MENU_NAV.find((item) => item.section === section);
  return row?.tab ?? "home";
}

export function hiveMenuNavForHive(input: { staffClientHive: boolean; professional: boolean }): readonly HiveMenuNavItem[] {
  return HIVE_MENU_NAV.filter((item) => {
    if (item.staffOnly && !input.staffClientHive) return false;
    if (item.proOnly && !(input.staffClientHive || input.professional)) return false;
    return true;
  });
}
