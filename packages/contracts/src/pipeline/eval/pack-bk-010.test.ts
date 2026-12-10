import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { compileDomainPack } from "../domain-pack-compiler";
import type { DomainPackSource, PackDefinition } from "../domain-pack-source";
import { prepareInvestigationStudy } from "../investigation-study-engine";
import type { SupplementalArtifacts } from "../domain-investigation-plan";
import { parsePackMarkdown } from "../pack-contracts";
import { BANNED_READING_WORDS, readingGrade } from "../reading-grade";

const ROOT = join(import.meta.dirname, "../../../../../");
const DIR = join(ROOT, "packs/drafts/bankruptcy-us-federal/v0.1.0");
const BANNED = new RegExp(`\\b(?:${BANNED_READING_WORDS.join("|")})\\b`, "i");
const ALLOWED_AUTHORITY = new Set(["REFERENCE", "PROFESSIONAL_PRACTICE", "OBSERVATION"]);
const COUNTS = {
  entity: 22,
  relationship: 13,
  check: 59,
  document: 50,
  calculation: 18,
  chain: 4,
  question: 35,
  report: 2,
  persona: 2,
  workflow: 5,
  term: 43,
  note: 10,
  guideline: 9,
  ranking: 1,
  signal: 2,
} as const;

const SCHEMAS = {
  source: "hive.domain-pack-source/1",
  ontology: "hive.domain-ontology-spec/1",
  authorityRegister: "hive.domain-authority-register/1",
  conflictPatterns: "hive.domain-conflict-pattern-spec/1",
  stateOverlays: "hive.domain-state-overlay-spec/1",
  factClasses: "hive.domain-fact-class-spec/1",
  workflowCoverage: "hive.domain-workflow-coverage-spec/1",
  unsupportedOperators: "hive.domain-unsupported-operator-spec/1",
} as const;

function jsonFiles(directory: string): { schema: string; value: unknown }[] {
  return readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .map((name) => {
      const value = JSON.parse(readFileSync(join(directory, name), "utf8")) as unknown;
      const schema =
        value && typeof value === "object" && !Array.isArray(value) && typeof (value as { schema?: unknown }).schema === "string"
          ? (value as { schema: string }).schema.trim()
          : "";
      return { schema, value };
    });
}

function findBySchema(files: readonly { schema: string; value: unknown }[], schema: string): unknown {
  const matches = files.filter((file) => file.schema.startsWith(schema));
  if (matches.length !== 1) throw new Error(`expected one ${schema}, found ${matches.length}`);
  return matches[0]!.value;
}

const files = jsonFiles(DIR);
const source = findBySchema(files, SCHEMAS.source) as DomainPackSource;
const artifacts = {
  ontology: findBySchema(files, SCHEMAS.ontology),
  authorityRegister: findBySchema(files, SCHEMAS.authorityRegister),
  conflictPatterns: findBySchema(files, SCHEMAS.conflictPatterns),
  stateOverlays: findBySchema(files, SCHEMAS.stateOverlays),
  factClasses: findBySchema(files, SCHEMAS.factClasses),
  workflowCoverage: findBySchema(files, SCHEMAS.workflowCoverage),
  unsupportedOperators: findBySchema(files, SCHEMAS.unsupportedOperators),
} satisfies SupplementalArtifacts;

function ofKind<K extends PackDefinition["kind"]>(kind: K): Extract<PackDefinition, { kind: K }>[] {
  return source.definitions.filter((row): row is Extract<PackDefinition, { kind: K }> => row.kind === kind);
}

describe("bankruptcy edition 0.1.0", () => {
  const compiled = compileDomainPack(source);

  it("compiles with zero issues and can be prepared from the folder", () => {
    expect(compiled.ok, compiled.ok ? "" : compiled.issues.map((issue) => `${issue.path} ${issue.code} ${issue.message}`).join("; ")).toBe(true);
    const prepared = prepareInvestigationStudy({ packSource: source, artifacts });
    expect(prepared.ok).toBe(true);
  });

  it("is catalogued unpublished after the last IEP edition", () => {
    const catalog = JSON.parse(readFileSync(join(ROOT, "packs/published/domain-pack-catalog.json"), "utf8")) as {
      editions: { domain: string; packId: string; version: string; publication: string; approval: string; investigationPromptId: string; directory: string }[];
    };
    expect(catalog.editions.at(-2)).toMatchObject({ packId: "iep-us-federal", version: "0.6.3" });
    expect(catalog.editions.at(-1)).toEqual({
      domain: "bankruptcy",
      packId: "bankruptcy-us-federal",
      version: "0.1.0",
      publication: "UNPUBLISHED",
      approval: "NOT_APPROVED",
      investigationPromptId: "hive.domain-investigation/2",
      directory: "drafts/bankruptcy-us-federal/v0.1.0",
    });
  });

  it("has the edition counts", () => {
    expect(source.definitions).toHaveLength(275);
    const counts: Record<string, number> = {};
    for (const definition of source.definitions) counts[definition.kind] = (counts[definition.kind] ?? 0) + 1;
    expect(counts).toEqual(COUNTS);
  });

  it("keeps customer-facing pack text at grade 8 or below", () => {
    for (const document of ofKind("document")) {
      const why = document.customerRequest?.why;
      if (!why) continue;
      expect(readingGrade(why), `${document.id} why`).toBeLessThanOrEqual(8);
    }
    for (const term of ofKind("term")) {
      expect(readingGrade(term.meaning), term.id).toBeLessThanOrEqual(8);
      expect(BANNED.test(term.meaning), term.id).toBe(false);
    }
    for (const note of ofKind("note")) expect(readingGrade(note.text), note.id).toBeLessThanOrEqual(8);
    for (const question of ofKind("question")) {
      if (question.audience === "professional") continue;
      expect(readingGrade(question.text), question.id).toBeLessThanOrEqual(8);
    }
    const customer = ofKind("persona").find((persona) => persona.audience === "customer");
    for (const line of customer?.voice?.reassurances ?? []) {
      expect(readingGrade(line), line).toBeLessThanOrEqual(8);
    }
  });

  it("keeps a chapter name off the client view until one is recorded", () => {
    for (const check of ofKind("check")) {
      if (!check.id.startsWith("check:TR")) continue;
      if (check.id === "check:TR8") {
        expect(check.audiences).toBeUndefined();
        continue;
      }
      expect(check.audiences, check.id).toEqual(["professional"]);
    }
    expect(source.definitions.some((definition) => definition.id === "guideline:no-chapter-before-recorded" && definition.kind === "guideline")).toBe(true);
    const report = ofKind("report").find((row) => row.audience === "customer");
    const opening = report?.sections[0]?.templateDescription ?? "";
    expect(opening).toContain("chapter");
    expect(opening).toContain("recorded");
  });

  it("uses reference, practice, or observation authority, and leaves the register unreviewed", () => {
    for (const definition of source.definitions) {
      const kind = definition.authority?.kind;
      if (!kind) continue;
      expect(ALLOWED_AUTHORITY.has(kind), `${definition.id} ${kind}`).toBe(true);
    }
    expect(source.definitions.some((definition) => definition.authority?.kind === "REGULATION" || definition.authority?.kind === "CASE_LAW")).toBe(false);
    const register = artifacts.authorityRegister as { authorities: { humanReview: string }[] };
    expect(register.authorities).toHaveLength(39);
    expect(register.authorities.every((authority) => authority.humanReview === "NOT_REVIEWED")).toBe(true);
  });

  it("matches the markdown document names and check ids in order", () => {
    const parsed = parsePackMarkdown(readFileSync(join(ROOT, "packs/HiveForYou-Pack-bankruptcy-intake.md"), "utf8"));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.documentsUsuallyNeeded.map((row) => row.document)).toEqual(ofKind("document").map((row) => row.label));
    expect(parsed.value.checks.map((row) => row.id)).toEqual(ofKind("check").map((row) => row.id.slice("check:".length)));
  });
});
