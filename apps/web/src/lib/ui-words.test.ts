import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { HIVE_MENU_NAV } from "./hive-menu-tabs";
import { checkedLine, readerName, sectionLabel, sectionRailLabel } from "./ui-words";

/** Parent and client screens. The scan reads the copy they render, not identifiers or comments. */
const PARENT_AND_CLIENT_COMPONENTS = [
  "src/components/hives/PersonalHiveBoard.tsx",
  "src/components/home/ClientHome.tsx",
  "src/components/hives/HiveBoardMessaging.tsx",
  "src/components/hives/MyWorkPanel.tsx",
  "src/components/hives/HiveConversation.tsx",
  "src/components/hives/AskChat.tsx",
  "src/components/hives/DocumentsPanel.tsx",
  "src/components/workspace/HiveHead.tsx",
  "src/lib/hives/board-head-copy.ts",
];

const BANNED = [/Study v\d/, /revision/i, /\bPro\b/, /\bAI\b/, /Hive Board/];

function renderedCopy(source: string): string[] {
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  const chunks: string[] = [];
  const quoted = /(?:'([^'\\]*(?:\\.[^'\\]*)*)'|"([^"\\]*(?:\\.[^"\\]*)*)"|`([^`\\]*(?:\\.[^`\\]*)*)`)/g;
  for (const match of stripped.matchAll(quoted)) {
    const raw = match[1] ?? match[2] ?? match[3] ?? "";
    for (const part of raw.split(/\$\{[^}]*\}/)) {
      if (part.trim()) chunks.push(part);
    }
  }
  const text = />([^<{]+)</g;
  for (const match of stripped.matchAll(text)) {
    const value = match[1]?.trim();
    if (value) chunks.push(value);
  }
  return chunks;
}

describe("ui-words", () => {
  it("names each menu section for a parent and a professional", () => {
    expect(HIVE_MENU_NAV.map((item) => sectionLabel(item.section, "parent"))).toEqual([
      "Overview",
      "Your papers",
      "What we found",
      "Timeline",
      "Report",
      "Tables",
      "Activity",
      "Team notes",
      "People",
    ]);
    expect(HIVE_MENU_NAV.map((item) => sectionLabel(item.section, "pro"))).toEqual([
      "Overview",
      "Documents",
      "Findings",
      "Timeline",
      "Report",
      "Tables",
      "Audit trail",
      "Team notes",
      "People",
    ]);
    expect(sectionLabel("documents", "client")).toBe("Your papers");
    expect(sectionLabel("audit", "client")).toBe("Activity");
  });

  it("uses short rail labels for the professional tablet column", () => {
    expect(sectionRailLabel("documents", "pro")).toBe("Docs");
    expect(sectionRailLabel("audit", "pro")).toBe("Audit");
    expect(sectionRailLabel("notes", "pro")).toBe("Notes");
    expect(sectionRailLabel("documents", "parent")).toBe("Papers");
    expect(sectionLabel("documents", "pro")).toBe("Documents");
    expect(sectionLabel("notes", "pro")).toBe("Team notes");
    expect(sectionLabel("audit", "pro")).toBe("Audit trail");
  });

  it("names the two readers in sentence case", () => {
    expect(readerName("customer")).toBe("Client");
    expect(readerName("CUSTOMER")).toBe("Client");
    expect(readerName("professional")).toBe("Professional");
    expect(readerName("pro")).toBe("Professional");
  });

  it("builds the checked line and drops a zero documents-since clause", () => {
    expect(checkedLine("parent", "Nov 2")).toBe("Checked Nov 2");
    expect(checkedLine("pro", "Nov 2", 0)).toBe("Checked Nov 2");
    expect(checkedLine("pro", "Nov 2", 3)).toBe("Checked Nov 2 · 3 documents since");
  });

  it("keeps study versions, revision, Pro, AI, and Hive Board out of parent and client copy", () => {
    const root = path.resolve(__dirname, "../..");
    const hits: string[] = [];
    for (const file of PARENT_AND_CLIENT_COMPONENTS) {
      const source = readFileSync(path.join(root, file), "utf8");
      for (const chunk of renderedCopy(source)) {
        for (const pattern of BANNED) {
          if (pattern.test(chunk)) hits.push(`${file}: ${chunk}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });
});
