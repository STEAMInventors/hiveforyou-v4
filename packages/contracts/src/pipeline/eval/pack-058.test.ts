import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { CANONICAL_STUDY_SCHEMA, type CanonicalStudy } from "../canonical-study-contracts";
import { compileDomainPack } from "../domain-pack-compiler";
import { domainPackToLegacyPack } from "../domain-pack-legacy-adapter";
import type { DomainPackSource, PackDefinition } from "../domain-pack-source";
import { assemblePackReportSections } from "../pack-report-view";
import { emptyNarrativeSectionIds, enforcePackWriteOrder, sectionAsksForNarrative } from "../pack-write";
import { readingGrade } from "../reading-grade";

const ROOT = join(import.meta.dirname, "../../../../../");
const CHANGED = {
  customer: [
    "section:the-short-answer",
    "section:what-first-name-will-get",
    "section:whats-missing",
    "section:questions-to-ask-before-you-sign",
  ],
  professional: [
    "section:bottom-line",
    "section:points-to-raise",
    "section:goal-analysis",
    "section:services-against-recommendations",
  ],
} as const;

function load(version: string): DomainPackSource {
  return JSON.parse(
    readFileSync(join(ROOT, `packs/drafts/iep-us-federal/v${version}/iep-domain-pack-source.v${version}.json`), "utf8"),
  ) as DomainPackSource;
}

function report(source: DomainPackSource, audience: "customer" | "professional") {
  const found = source.definitions.find((row) => row.kind === "report" && row.audience === audience);
  if (found?.kind !== "report") throw new Error(audience);
  return found;
}

describe("pack 0.5.8", () => {
  const previous = load("0.5.7");
  const source = load("0.5.8");
  const compiled = compileDomainPack(source);
  if (!compiled.ok) throw new Error(compiled.issues.map((issue) => `${issue.path} ${issue.code} ${issue.message}`).join("; "));
  const pack = domainPackToLegacyPack(source);

  it("loads, is in the catalog, and is traced by the drafts glob", () => {
    expect(compiled.value.identity.version).toBe("0.5.8");
    const catalog = JSON.parse(readFileSync(join(ROOT, "packs/published/domain-pack-catalog.json"), "utf8")) as {
      editions: { version: string; directory: string }[];
    };
    expect(catalog.editions.map((edition) => `${edition.version} ${edition.directory}`)).toContain("0.5.8 drafts/iep-us-federal/v0.5.8");
    const nextConfig = readFileSync(join(ROOT, "apps/web/next.config.ts"), "utf8");
    expect(nextConfig).toContain("packs/drafts/*/v*/**/*");
  });

  it("changes only the judgment sections and keeps every other section and both voices", () => {
    for (const audience of ["customer", "professional"] as const) {
      const before = report(previous, audience).sections;
      const after = report(source, audience).sections;
      expect(after.map((section) => section.id)).toEqual(before.map((section) => section.id));
      for (const section of after) {
        const prior = before.find((item) => item.id === section.id);
        if ((CHANGED[audience] as readonly string[]).includes(section.id)) expect(section).not.toEqual(prior);
        else expect(section).toEqual(prior);
      }
    }
    const voice = (edition: DomainPackSource, audience: string) =>
      edition.definitions.find((row): row is Extract<PackDefinition, { kind: "persona" }> => row.kind === "persona" && row.id === `persona:${audience}`)?.voice;
    expect(voice(source, "customer")).toEqual(voice(previous, "customer"));
    expect(voice(source, "professional")).toEqual(voice(previous, "professional"));
  });

  it("carries the judgment basis and the gap rule into the writer pack", () => {
    const customer = report(source, "customer");
    expect(customer.sections.find((section) => section.id === "section:the-short-answer")?.judgmentBasis).toEqual([
      "chain:CH2",
      "calculation:C8",
      "calculation:C9",
      "check:T0",
      "check:G1",
    ]);
    const questions = customer.sections.find((section) => section.id === "section:questions-to-ask-before-you-sign");
    expect(questions?.blocks).toEqual([]);
    expect(questions?.paragraphStyle).toBe("numbered");
    expect(questions?.templateDescription?.startsWith("narrative:")).toBe(true);
    expect(questions?.templateDescription).toContain("question menu");
    const goal = report(source, "professional").sections.find((section) => section.id === "section:goal-analysis");
    expect(goal?.templateDescription).toContain(" narrative: for each goal with C8 and C9 values");
    const rule = source.definitions.find((row) => row.kind === "judgmentRule");
    expect(rule).toMatchObject({
      id: "judgmentRule:gap-trend",
      basis: ["calculation:C9", "calculation:C8"],
      compute: "DIFFERENCE(calculation:C9, calculation:C8)",
    });
    expect(pack.judgmentRules?.[0]?.id).toBe("judgmentRule:gap-trend");
    expect(pack.basisLabels?.some((row) => row.id === "referenceTable:oral-reading-fluency-norms" && row.label === "Oral reading fluency norms")).toBe(true);
    expect(pack.customerReport?.sections.find((section) => section.heading === "The short version")?.judgmentBasis).toEqual([
      "chain:CH2",
      "calculation:C8",
      "calculation:C9",
      "check:T0",
      "check:G1",
    ]);
  });

  it("rejects a judgment basis id that is not a definition", () => {
    const broken = structuredClone(source);
    const customer = broken.definitions.find((row) => row.kind === "report" && row.audience === "customer");
    if (customer?.kind !== "report") throw new Error("customer");
    customer.sections[0]?.judgmentBasis?.push("calculation:missing");
    const result = compileDomainPack(broken);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.some((issue) => issue.code === "judgment_basis_unknown")).toBe(true);
  });

  it("records the reading grade of the new parent-facing templates", () => {
    const customer = report(source, "customer");
    const graded = ["section:the-short-answer", "section:what-first-name-will-get", "section:whats-missing", "section:questions-to-ask-before-you-sign"].map(
      (id) => {
        const text = customer.sections.find((section) => section.id === id)?.templateDescription ?? "";
        return { id, grade: readingGrade(text.replace(/\{first name\}/gi, "Maya")) };
      },
    );
    expect(graded.every((row) => Number.isFinite(row.grade))).toBe(true);
    const over = graded.filter((row) => row.grade > 8).map((row) => row.id);
    expect(over).toEqual(["section:what-first-name-will-get", "section:whats-missing", "section:questions-to-ask-before-you-sign"]);
    expect(graded.map((row) => row.id)).toEqual([
      "section:the-short-answer",
      "section:what-first-name-will-get",
      "section:whats-missing",
      "section:questions-to-ask-before-you-sign",
    ]);
  });

  it("keeps every narrative section when the writer fills in the person's name", () => {
    const study: CanonicalStudy = {
      schema: CANONICAL_STUDY_SCHEMA,
      documents: [],
      spineSource: null,
      spine: [],
      outsideSpine: [],
      conflicts: [],
      timeline: [],
      gaps: [],
      domainLabel: "",
    };
    const template = pack.customerReport?.sections ?? [];
    const narrative = template.filter((section) => sectionAsksForNarrative(section));
    const written = narrative.map((section) => ({
      heading: section.heading.replace(/\{first name\}/gi, "Maya"),
      paragraphs: [{ sentences: [{ text: "The papers list it.", factIds: ["F1"] }] }],
    }));
    const ordered = enforcePackWriteOrder({ sections: written, blocks: [] }, pack, "customer", "Maya");
    expect(emptyNarrativeSectionIds(template, ordered.output.sections, "Maya")).toEqual([]);
    const assembled = assemblePackReportSections({
      pack,
      audience: "customer",
      study,
      facts: [{ id: "F1", subject: "Fee", attribute: "amount", valueAsWritten: "$10", sourceDocumentId: "d1", pageNumber: 1, quote: "Fee $10" }],
      writeSections: ordered.output.sections,
      prebuilt: new Map(),
      context: { pack, reportAudience: "customer" },
      firstName: "Maya",
    });
    const headings = assembled.sections.map((section) => section.heading);
    for (const section of narrative) {
      expect(headings).toContain(section.heading.replace(/\{first name\}/gi, "Maya"));
    }
    expect(headings).toContain("What the plan gives Maya");
    expect(narrative.map((section) => section.id)).toContain("section:what-first-name-will-get");
  });
});
