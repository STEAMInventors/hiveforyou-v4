import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { compileDomainPack } from "../domain-pack-compiler";
import { domainPackToLegacyPack } from "../domain-pack-legacy-adapter";
import type { DomainPackSource } from "../domain-pack-source";
import { readingGrade } from "../reading-grade";
import { validateReaderVoice } from "../writer-voice";

const ROOT = join(import.meta.dirname, "../../../../../");
const source = JSON.parse(
  readFileSync(join(ROOT, "packs/drafts/iep-us-federal/v0.5.5/iep-domain-pack-source.v0.5.5.json"), "utf8"),
) as DomainPackSource;

describe("pack 0.5.5", () => {
  const compiled = compileDomainPack(source);
  if (!compiled.ok) throw new Error(compiled.issues.map((issue) => `${issue.path} ${issue.message}`).join("; "));
  const pack = domainPackToLegacyPack(source);

  it("is published beside 0.5.4 and keeps the quick version free of the unanswered block", () => {
    expect(compiled.value.identity.version).toBe("0.5.5");
    const catalog = JSON.parse(readFileSync(join(ROOT, "packs/published/domain-pack-catalog.json"), "utf8")) as {
      editions: { version: string; directory: string }[];
    };
    expect(catalog.editions.map((edition) => edition.version)).toContain("0.5.5");
    expect(pack.customerReport?.sections[0]).toMatchObject({ heading: "The quick version", blocks: [] });
    expect(pack.professionalReport?.sections[0]?.blocks.map((block) => block.name)).toContain("unanswered");
  });

  it("marks every listed document as a customer request and gives both personas a voice", () => {
    expect(pack.documentsUsuallyNeeded.length).toBeGreaterThan(0);
    expect(pack.documentsUsuallyNeeded.every((document) => document.customerRequest === true)).toBe(true);
    for (const audience of ["customer", "professional"] as const) {
      const persona = pack.personas.find((row) => row.audience === audience);
      expect(validateReaderVoice(persona?.voice)).toEqual([]);
      for (const line of persona?.voice?.reassurances ?? []) {
        expect(line).not.toMatch(/\d/);
        expect(readingGrade(line.replace(/\{first name\}/g, "Maya")), line).toBeLessThanOrEqual(8);
      }
    }
  });

  it("keeps term meanings and short-form meanings at grade 8 or below", () => {
    for (const term of pack.terms) expect(readingGrade(term.plainMeaning), term.term).toBeLessThanOrEqual(8);
    for (const row of pack.abbreviations) expect(readingGrade(row.meaning), row.short).toBeLessThanOrEqual(8);
  });
});
