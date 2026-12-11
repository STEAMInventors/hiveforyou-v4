import type { PublishedEditionCandidate } from "@hiveforyou/contracts";
import { describe, expect, it } from "vitest";

import { HOME_DOMAINS } from "@/content/front-page";

import { matchPublishedPack, personalHiveStarterFromMatch, usualPapers } from "./personal-hive-starter";
import type { ParentPackDocument } from "./parent-overview";

function edition(overrides: Partial<PublishedEditionCandidate> = {}): PublishedEditionCandidate {
  return {
    domain: "alpha",
    packId: "pack-alpha",
    version: "1.0.0",
    publication: "PUBLISHED",
    approval: "APPROVED",
    investigationPromptId: "hive.domain-investigation/2",
    intentHints: ["alpha-signal"],
    documentHints: ["alpha-record"],
    ...overrides,
  };
}

function paper(overrides: Partial<ParentPackDocument> = {}): ParentPackDocument {
  return {
    id: "notice",
    document: "Written notice",
    plainLabel: "The written notice",
    aliases: [],
    holder: null,
    mode: "ask",
    priority: 2,
    why: "It explains the decision.",
    packOrder: 1,
    ...overrides,
  };
}

describe("matchPublishedPack", () => {
  it("keeps a pack with one hint hit on the request text alone", () => {
    expect(matchPublishedPack([edition()], "Please review the alpha-signal")?.packId).toBe("pack-alpha");
    expect(matchPublishedPack([edition({ intentHints: [] })], "The alpha-record is attached")?.packId).toBe("pack-alpha");
    expect(matchPublishedPack([edition()], "")).toBeNull();
    expect(matchPublishedPack([edition()], "Nothing matches here")).toBeNull();
  });
});

describe("personalHiveStarterFromMatch", () => {
  it("uses the home card title when the pack has one, and drops papers that are never asked for", () => {
    const packId = HOME_DOMAINS[0]!.packIds[0]!;
    const starter = personalHiveStarterFromMatch({
      packId,
      packTitle: "Long catalog title",
      papers: [
        paper({ id: "later", priority: 3, packOrder: 2 }),
        paper({ id: "never", mode: "never", plainLabel: "Skip this" }),
        paper({ id: "sooner", priority: 1, packOrder: 3, plainLabel: "The current plan", why: "It says what happens next." }),
      ],
    });
    expect(starter.label).toBe(HOME_DOMAINS[0]!.title);
    expect(starter.papers.map((item) => item.id)).toEqual(["sooner", "later"]);
    expect(starter.papers[0]).toMatchObject({ label: "The current plan", why: "It says what happens next." });
  });

  it("falls back to the pack title when no home card names the pack", () => {
    const starter = personalHiveStarterFromMatch({
      packId: "pack-alpha",
      packTitle: "Long catalog title",
      papers: [],
    });
    expect(starter.label).toBe("Long catalog title");
    expect(starter.papers).toEqual([]);
  });
});

describe("usualPapers", () => {
  it("keeps a paper the person may already have", () => {
    expect(usualPapers([paper({ mode: "ifYouHaveIt", plainLabel: null, why: "  " })])).toEqual([
      { id: "notice", label: "Written notice", why: "" },
    ]);
  });
});
