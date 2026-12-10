import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { selectPublishedDomainPack, type PublishedEditionCandidate } from "@hiveforyou/contracts";

const ROOT = resolve(import.meta.dirname, "..");

type CatalogEntry = {
  domain: string;
  packId: string;
  version: string;
  publication: string;
  approval: string;
  investigationPromptId: string;
  directory: string;
};

/**
 * Same candidate a published edition gets in domain-pack-selection.ts:
 * catalog rows that are PUBLISHED and APPROVED, with hints from that edition's source.
 */
function publishedCandidates(): PublishedEditionCandidate[] {
  const catalog = JSON.parse(readFileSync(join(ROOT, "packs/published/domain-pack-catalog.json"), "utf8")) as {
    editions: CatalogEntry[];
  };
  const candidates: PublishedEditionCandidate[] = [];
  for (const entry of catalog.editions) {
    if (entry.publication !== "PUBLISHED" || entry.approval !== "APPROVED") continue;
    const directory = join(ROOT, "packs", entry.directory);
    let hints = { intentHints: [] as string[], documentHints: [] as string[] };
    for (const name of readdirSync(directory)) {
      if (!name.endsWith(".json")) continue;
      const value = JSON.parse(readFileSync(join(directory, name), "utf8")) as {
        schema?: string;
        applicability?: { intentHints?: string[]; documentHints?: string[] };
      };
      if (typeof value.schema === "string" && value.schema.startsWith("hive.domain-pack-source/1")) {
        hints = {
          intentHints: value.applicability?.intentHints ?? [],
          documentHints: value.applicability?.documentHints ?? [],
        };
        break;
      }
    }
    candidates.push({
      domain: entry.domain,
      packId: entry.packId,
      version: entry.version,
      publication: entry.publication,
      approval: entry.approval,
      investigationPromptId: entry.investigationPromptId,
      intentHints: hints.intentHints,
      documentHints: hints.documentHints,
    });
  }
  return candidates;
}

const candidates = publishedCandidates();

function caseDocuments(caseId: string): { intentText: string; documents: string[] } {
  const directory = join(ROOT, "eval/corpora", caseId);
  const caseKey = JSON.parse(readFileSync(join(directory, "case.json"), "utf8")) as { intent: string; files: string[] };
  const titles = readdirSync(join(directory, "source"))
    .filter((name) => name.endsWith(".md"))
    .sort()
    .map((name) => readFileSync(join(directory, "source", name), "utf8").split(/\r?\n/)[0] ?? "");
  return { intentText: caseKey.intent, documents: [...caseKey.files, ...titles] };
}

describe("published pack selection for the bankruptcy cases", () => {
  const caseIds = readdirSync(join(ROOT, "eval/corpora"))
    .filter((name) => /^bk-0\d-/.test(name))
    .sort();

  it("selects the bankruptcy pack for each bk-0 case", () => {
    expect(caseIds).toEqual([
      "bk-01-okafor",
      "bk-02-linwood",
      "bk-03-pruitt",
      "bk-04-delgado",
      "bk-05-harrow",
      "bk-06-moreau",
    ]);
    for (const caseId of caseIds) {
      const selected = selectPublishedDomainPack(candidates, caseDocuments(caseId));
      expect(selected.status, caseId).toBe("selected");
      if (selected.status === "selected") expect(selected.edition.packId, caseId).toBe("bankruptcy-us-federal");
    }
  });

  it("selects the IEP pack for special-ed-l001 and never the bankruptcy pack", () => {
    const directory = join(ROOT, "eval/corpora/special-ed-l001");
    const documents = [
      ...readdirSync(join(directory, "docs")),
      ...readdirSync(join(directory, "reader-pages"))
        .filter((name) => name.endsWith(".txt"))
        .map((name) => readFileSync(join(directory, "reader-pages", name), "utf8")),
    ];
    const selected = selectPublishedDomainPack(candidates, { intentText: "", documents });
    expect(selected.status).toBe("selected");
    if (selected.status !== "selected") return;
    expect(selected.edition.packId).toBe("iep-us-federal");
    expect(selected.edition.packId).not.toBe("bankruptcy-us-federal");
  });

  it("selects no pack for an empty hive", () => {
    expect(selectPublishedDomainPack(candidates, { intentText: "", documents: [] })).toEqual({ status: "none" });
  });
});
