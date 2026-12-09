import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { compileDomainPack } from "../domain-pack-compiler";
import type { DomainPackSource } from "../domain-pack-source";
import { BANNED_READING_WORDS, readingGrade } from "../reading-grade";

const ROOT = join(import.meta.dirname, "../../../../../");
const MATCHED = ["term:abbr-pwn", "term:abbr-sld", "term:abbr-lre", "term:abbr-fape"] as const;
const BANNED = new RegExp(`\\b(?:${BANNED_READING_WORDS.join("|")})\\b`, "i");

function load(version: string): DomainPackSource {
  return JSON.parse(
    readFileSync(join(ROOT, `packs/drafts/iep-us-federal/v${version}/iep-domain-pack-source.v${version}.json`), "utf8"),
  ) as DomainPackSource;
}

function definition(source: DomainPackSource, id: string): DomainPackSource["definitions"][number] {
  const found = source.definitions.find((row) => row.id === id);
  if (!found) throw new Error(id);
  return found;
}

function wordsIn(text: string): string[] {
  return text.match(/[A-Za-z0-9]+(?:'[A-Za-z0-9]+)?/g) ?? [];
}

describe("pack 0.6.3", () => {
  const previous = load("0.6.2");
  const source = load("0.6.3");
  const additions = JSON.parse(readFileSync(join(ROOT, "docs/packs/iep-glossary-additions.json"), "utf8")) as {
    terms: DomainPackSource["definitions"];
  };
  const addedIds = new Set(additions.terms.map((row) => row.id));
  const compiled = compileDomainPack(source);
  if (!compiled.ok) throw new Error(compiled.issues.map((issue) => `${issue.path} ${issue.code} ${issue.message}`).join("; "));

  it("publishes 0.6.3 and leaves every other definition equal to 0.6.2", () => {
    expect(source.identity.version).toBe("0.6.3");
    expect(source.identity.description).toBe("Edition 0.6.3. Adds 71 plain-language term definitions for parents. Published.");
    const catalog = JSON.parse(readFileSync(join(ROOT, "packs/published/domain-pack-catalog.json"), "utf8")) as {
      editions: { domain: string; packId: string; version: string; publication: string; approval: string; investigationPromptId: string; directory: string }[];
    };
    expect(catalog.editions.find((edition) => edition.version === "0.6.3")).toEqual({
      domain: "special-education",
      packId: "iep-us-federal",
      version: "0.6.3",
      publication: "PUBLISHED",
      approval: "APPROVED",
      investigationPromptId: "hive.domain-investigation/2",
      directory: "drafts/iep-us-federal/v0.6.3",
    });
    const ontology = JSON.parse(readFileSync(join(ROOT, "packs/drafts/iep-us-federal/v0.6.3/iep-domain-ontology-spec.json"), "utf8")) as {
      packRef: { version: string };
    };
    expect(ontology.packRef.version).toBe("0.6.3");
    const restored = structuredClone(source);
    restored.identity.version = previous.identity.version;
    restored.identity.description = previous.identity.description;
    restored.definitions = restored.definitions
      .filter((row) => !addedIds.has(row.id))
      .map((row) => (MATCHED.includes(row.id as (typeof MATCHED)[number]) ? definition(previous, row.id) : row));
    expect(restored).toEqual(previous);
  });

  it("adds the glossary terms as written and recognises four spelled-out phrases", () => {
    expect(additions.terms).toHaveLength(71);
    expect(additions.terms.map((row) => definition(source, row.id))).toEqual(additions.terms);
    for (const id of MATCHED) {
      const current = definition(source, id);
      const prior = definition(previous, id);
      expect(current).toEqual({ ...prior, match: "expansion" });
    }
    for (const term of additions.terms) {
      if (term.kind !== "term") throw new Error(term.id);
      expect(readingGrade(term.meaning), term.id).toBeLessThanOrEqual(8);
      expect(BANNED.test(term.meaning), term.id).toBe(false);
      const sentences = term.meaning.split(/[.!?]+/).map((part) => part.trim()).filter((part) => part.length > 0);
      for (const sentence of sentences.length > 0 ? sentences : [term.meaning]) {
        expect(wordsIn(sentence).length, term.id).toBeLessThanOrEqual(25);
      }
    }
  });
});
