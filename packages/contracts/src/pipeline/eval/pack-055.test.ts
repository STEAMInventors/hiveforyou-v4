import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { compileDomainPack } from "../domain-pack-compiler";
import { domainPackToLegacyPack } from "../domain-pack-legacy-adapter";
import type { DomainPackSource, PackDefinition } from "../domain-pack-source";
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

  it("carries the written customer requests and both personas' voices", () => {
    const documents = source.definitions.filter((row): row is Extract<PackDefinition, { kind: "document" }> => row.kind === "document");
    expect(documents).toHaveLength(35);
    const byId = new Map(documents.map((document) => [document.id, document.customerRequest]));
    expect(byId.get("document:revocation-of-consent")).toEqual({ mode: "never" });
    expect(byId.get("document:enrollment-record")).toEqual({ mode: "never" });
    expect(byId.get("document:review-of-existing-data")).toEqual({ mode: "never" });
    expect(byId.get("document:consent-to-reevaluate")).toEqual({ mode: "never" });
    expect(byId.get("document:iep")).toEqual({ mode: "ask", priority: 1, why: "This is the plan itself." });
    expect(byId.get("document:private-evaluations")).toMatchObject({ mode: "ifYouHaveIt", priority: 2 });
    const customer = pack.personas.find((row) => row.audience === "customer")?.voice;
    const professional = pack.personas.find((row) => row.audience === "professional")?.voice;
    expect(validateReaderVoice(customer)).toEqual([]);
    expect(validateReaderVoice(professional)).toEqual([]);
    expect(customer?.reassurances).toHaveLength(5);
    expect(customer?.examples).toHaveLength(5);
    expect(professional?.examples).toHaveLength(3);
    expect(professional?.reassurances).toEqual([]);
    const named = "Your notes about {first name} at home count, and the team has to consider them.";
    expect(customer?.reassurances).toContain(named);
    for (const line of customer?.reassurances ?? []) {
      if (line !== named) expect(line).not.toContain("{first name}");
      expect(line).not.toMatch(/\d/);
    }
    const customerReport = source.definitions.find((row) => row.kind === "report" && row.audience === "customer");
    const quick = customerReport?.kind === "report" ? customerReport.sections.find((section) => section.heading === "The quick version") : undefined;
    expect(quick?.blocks).toEqual([]);
    expect(quick?.templateDescription).toBe(
      "narrative: if check T0 is not SHOWN, start with one sentence that this plan's dates have passed and the parent may need the newer one. Then three short paragraphs. 1) What is in place: the decision and the main help, in two sentences at most. 2) What to look at: the two or three most important open items from question:customer:L1 to question:customer:L3, each in one sentence that says what to ask or ask for. 3) What to do first: one sentence. Include the person's worries (question:Q4) if given. Do not repeat scores, minutes or dates that later sections give; point to the section instead. Do not advise a signature.",
    );
    const labels = pack.terms.map((term) => term.term);
    for (const label of [
      "Annual goal",
      "Baseline",
      "Mastery",
      "Probe",
      "Accuracy",
      "Modification",
      "Push-in",
      "Eligibility",
      "Consent",
      "Procedural safeguards",
      "Grade equivalent",
      "Age equivalent",
      "Service minutes",
    ]) {
      expect(labels).toContain(label);
    }
    expect(labels).not.toContain("Extended school year");
    expect(labels).not.toContain("Least restrictive environment");
    expect(labels).not.toContain("Prior written notice");
    expect(pack.abbreviations.map((row) => row.short)).toEqual(expect.arrayContaining(["ESY", "LRE", "PWN"]));
    const sorted = [...labels].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
    expect(labels).toEqual(sorted);
  });

  it("keeps term meanings, short-form meanings, and document whys at grade 8 or below", () => {
    const written = new Map<string, string>([
      ["Related services", "Extra help besides teaching, like speech therapy, help with hand skills, or counseling."],
      ["Push-in", "Help your child gets inside their usual class."],
      ["Eligibility", "The team's decision about whether your child can get this kind of help at school."],
      ["ED", "A category for feelings or behavior that make school hard."],
      ["prior-written-notice why", "The school has to explain each decision in writing. That includes anything it said no to."],
    ]);
    for (const term of pack.terms) {
      expect(readingGrade(term.plainMeaning), term.term).toBeLessThanOrEqual(8);
    }
    for (const row of pack.abbreviations) {
      expect(readingGrade(row.meaning), row.short).toBeLessThanOrEqual(8);
    }
    const documents = source.definitions.filter((row): row is Extract<PackDefinition, { kind: "document" }> => row.kind === "document");
    const notice = documents.find((document) => document.id === "document:prior-written-notice-for-evaluation-eligibility-and-placement");
    for (const document of documents) {
      const why = document.customerRequest?.why;
      if (!why) continue;
      expect(readingGrade(why), `${document.id} why`).toBeLessThanOrEqual(8);
    }
    const customer = pack.personas.find((row) => row.audience === "customer");
    for (const line of customer?.voice?.reassurances ?? []) {
      expect(readingGrade(line.replace(/\{first name\}/g, "Maya")), line).toBeLessThanOrEqual(8);
    }
    expect(notice?.customerRequest?.why).toBe(written.get("prior-written-notice why"));
    expect(pack.terms.find((term) => term.term === "Related services")?.plainMeaning).toBe(written.get("Related services"));
    expect(pack.terms.find((term) => term.term === "Push-in")?.plainMeaning).toBe(written.get("Push-in"));
    expect(pack.terms.find((term) => term.term === "Eligibility")?.plainMeaning).toBe(written.get("Eligibility"));
    expect(pack.abbreviations.find((row) => row.short === "ED")?.meaning).toBe(written.get("ED"));
  });
});
