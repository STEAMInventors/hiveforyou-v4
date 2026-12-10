import type { Hive } from "@hiveforyou/contracts";

import type { StartingView } from "@/lib/auth/profile";
import type { HiveWorkspaceSection } from "@/lib/hive-routes";

/** parent = own personal hive; pro = firm staff or a professional starting view; client = invited client. */
export type UiAudience = "parent" | "pro" | "client";

export type MenuAudience = "parent" | "pro";

const SECTION_LABELS: Record<MenuAudience, Record<HiveWorkspaceSection, string>> = {
  parent: {
    board: "Overview",
    documents: "Your papers",
    study: "What we found",
    findings: "What we found",
    timeline: "Timeline",
    reports: "Report",
    tables: "Tables",
    notes: "Team notes",
    audit: "Activity",
    people: "People",
  },
  pro: {
    board: "Overview",
    documents: "Documents",
    study: "Findings",
    findings: "Findings",
    timeline: "Timeline",
    reports: "Report",
    tables: "Tables",
    notes: "Team notes",
    audit: "Audit trail",
    people: "People",
  },
};

export function menuAudience(audience: UiAudience): MenuAudience {
  return audience === "pro" ? "pro" : "parent";
}

export function uiAudienceForHive(hive: Pick<Hive, "kind" | "firmId" | "membershipRole">, startingView: StartingView): UiAudience {
  if (hive.membershipRole === "client") return "client";
  const staffOnClientHive = hive.kind === "client" && Boolean(hive.firmId);
  if (startingView === "clients" || staffOnClientHive) return "pro";
  return "parent";
}

export function sectionLabel(section: HiveWorkspaceSection, audience: UiAudience): string {
  return SECTION_LABELS[menuAudience(audience)][section];
}

/** Short names for the phone tab bar, the More sheet, and the tablet rail. */
const SECTION_SHORT: Record<MenuAudience, Record<HiveWorkspaceSection, string>> = {
  parent: {
    board: "Overview",
    documents: "Papers",
    study: "Found",
    findings: "Found",
    timeline: "Timeline",
    reports: "Report",
    tables: "Tables",
    notes: "Notes",
    audit: "Activity",
    people: "People",
  },
  pro: {
    board: "Overview",
    documents: "Documents",
    study: "Findings",
    findings: "Findings",
    timeline: "Timeline",
    reports: "Report",
    tables: "Tables",
    notes: "Notes",
    audit: "Audit",
    people: "People",
  },
};

export function sectionShortLabel(section: HiveWorkspaceSection, audience: UiAudience): string {
  return SECTION_SHORT[menuAudience(audience)][section];
}

/** Tablet rail. Shorter than the sidebar so a 72px column does not ellipsize. */
const PRO_RAIL: Partial<Record<HiveWorkspaceSection, string>> = {
  documents: "Docs",
  notes: "Notes",
  audit: "Audit",
};

export function sectionRailLabel(section: HiveWorkspaceSection, audience: UiAudience): string {
  if (menuAudience(audience) === "pro") return PRO_RAIL[section] ?? sectionShortLabel(section, audience);
  return sectionShortLabel(section, audience);
}

/** Phone tab bar: Overview, papers/documents, found/findings, report, and More. */
export function phoneTabLabel(section: HiveWorkspaceSection | "more", audience: UiAudience): string {
  if (section === "more") return "More";
  return sectionShortLabel(section, audience);
}

/** Who a study question is written for. Never the raw id "customer". */
export function readerName(audience: string): string {
  const key = audience.trim().toLowerCase();
  if (key === "customer" || key === "client" || key === "parent") return "Client";
  if (key === "professional" || key === "pro") return "Professional";
  const words = audience.trim().replace(/[_-]+/g, " ");
  if (words === "") return "Reader";
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
}

/** First name when we know it, otherwise the plain fallback a parent or client can read. */
export function professionalName(firstName: string | null | undefined): string {
  const name = firstName?.trim();
  return name ? name : "your professional";
}

export function askAboutLabel(audience: UiAudience): string {
  return audience === "pro" ? "Ask about this hive" : "Ask about your papers";
}

export function messagesWithLabel(audience: UiAudience, firstName: string | null | undefined): string {
  const name = firstName?.trim();
  if (audience === "pro") return name ? `Messages with ${name}` : "Messages with the client";
  return name ? `Messages with ${name}` : "Messages with your professional";
}

/** Parent and client: "Checked Nov 2". Pro adds "· n documents since" when n is greater than 0. */
export function checkedLine(audience: UiAudience, acceptedLabel: string, documentsSince = 0): string {
  const base = `Checked ${acceptedLabel}`;
  if (audience === "pro" && documentsSince > 0) return `${base} · ${documentsSince} documents since`;
  return base;
}

export function answerDisclosure(audience: UiAudience): string {
  const papers = audience === "pro" ? "documents" : "papers";
  return `Answers come only from the ${papers} in this hive and can be wrong. Check the page chips.`;
}

export const UI_WORDS = {
  section: SECTION_LABELS,
  askAboutLabel,
  messagesWithLabel,
  checkedLine,
  answerDisclosure,
  professionalName,
};
