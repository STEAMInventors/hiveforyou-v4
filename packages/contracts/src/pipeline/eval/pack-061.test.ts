import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { applyReadStudyCalculations, calculationFieldList } from "../calculation-fields";
import { CANONICAL_STUDY_SCHEMA, type CanonicalStudy } from "../canonical-study-contracts";
import { compileDomainPack } from "../domain-pack-compiler";
import type { DomainPackSource } from "../domain-pack-source";
import type { DocExtraction, ExtractionFact } from "../extraction-contracts";

const ROOT = join(import.meta.dirname, "../../../../../");
const CHANGED = new Set([
  "persona:professional",
  "persona:customer",
  "calculation:C4",
  "calculation:C8",
  "calculation:C9",
  "report:professional",
  "report:customer",
]);

const PROFESSIONAL_AVOID = [
  "violation", "violated", "violates", "denied FAPE", "denial of FAPE", "noncompliant", "non-compliant",
  "unlawful", "illegal", "invalid", "entitled to", "owed", "compensatory",
];
const PROFESSIONAL_GUIDANCE = [
  "Judge the record and weigh the issues the way a senior colleague would: which point is strongest, which matters most, and what would settle it. Never state a legal conclusion. Do not say a law was violated, that FAPE was denied, that a decision is invalid, or what the family is owed. That call belongs to the reader.",
  "A paper that is not in the file is missing from the file, not proven never done. Say it is not in the record provided and, where it matters, what follows if the district cannot produce it.",
  "Give every calculated number its unit as the computed values state it. A gap to typical readers is in words correct per minute, never in percentile points.",
];
const CUSTOMER_GUIDANCE = [
  "A paper that is not in what the parent shared may simply not have been handed over yet. Say it is not in the papers you shared, and suggest asking for it. Never say the school failed to do it.",
  "Give every calculated number its unit as the computed values state it. A gap to typical readers is in words read correctly per minute, never in percentile points.",
];
const BOTTOM =
  "narrative: if check T0 is not SHOWN and the request calls the plan new, proposed, a draft, or not yet signed, the first item says that the plan in the file is dated with its written date, that its dates ended on the written end date, and that the reader should confirm which plan the family is being asked to sign. Otherwise, if check T0 is not SHOWN, the first item states it with the dates. Then the four most important findings, ranked by note:N10, one sentence each, naming the record each rests on. Then one assessment sentence: the single most important issue and why, from note:N10's order. Then one assessment sentence on the overall state of the file. Judge the record, not the school, and make no legal conclusions.";
const SHORT_ANSWER_START =
  "narrative: if check T0 is not SHOWN and the request calls the plan new, proposed, a draft, or not yet signed, start with one gentle sentence that the plan in the papers you shared is dated with its written date and its dates ended on the written end date, so it is worth checking this is the plan you are being asked to sign. Otherwise, if check T0 is not SHOWN, start with one sentence that this plan's dates have passed and the parent may need the newer one.";
const SHORT_ANSWER_OLD =
  "narrative: if check T0 is not SHOWN, start with one sentence that this plan's dates have passed and the parent may need the newer one.";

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

function extractionFact(id: string, written: string, quote: string): ExtractionFact {
  return {
    id,
    modelId: id,
    category: "record",
    subject: "record",
    attribute: "value",
    value: written,
    valueAsWritten: written,
    unit: null,
    per: null,
    timeframe: { from: null, to: null, asWritten: null },
    modality: "stated",
    attributedTo: null,
    aboutPersonRef: null,
    tableContext: null,
    evidence: [{ page: 1, printedPageLabel: null, quote }],
    confidence: "high",
  };
}

describe("pack 0.6.1", () => {
  const previous = load("0.6.0");
  const source = load("0.6.1");
  const compiled = compileDomainPack(source);
  if (!compiled.ok) throw new Error(compiled.issues.map((issue) => `${issue.path} ${issue.code} ${issue.message}`).join("; "));

  it("publishes 0.6.1 and leaves every other definition equal to 0.6.0", () => {
    expect(source.identity.version).toBe("0.6.1");
    const catalog = JSON.parse(readFileSync(join(ROOT, "packs/published/domain-pack-catalog.json"), "utf8")) as {
      editions: { domain: string; packId: string; version: string; publication: string; approval: string; investigationPromptId: string; directory: string }[];
    };
    expect(catalog.editions.find((edition) => edition.version === "0.6.1")).toEqual({
      domain: "special-education",
      packId: "iep-us-federal",
      version: "0.6.1",
      publication: "PUBLISHED",
      approval: "APPROVED",
      investigationPromptId: "hive.domain-investigation/2",
      directory: "drafts/iep-us-federal/v0.6.1",
    });
    const restored = structuredClone(source);
    restored.identity.version = previous.identity.version;
    restored.identity.description = previous.identity.description;
    restored.definitions = restored.definitions.map((row) => (CHANGED.has(row.id) ? definition(previous, row.id) : row));
    expect(restored).toEqual(previous);
  });

  it("gives both voices record phrases and the stated guidance", () => {
    const professional = definition(source, "persona:professional");
    const customer = definition(source, "persona:customer");
    const previousProfessional = definition(previous, "persona:professional");
    const previousCustomer = definition(previous, "persona:customer");
    if (professional.kind !== "persona" || customer.kind !== "persona") throw new Error("persona");
    if (previousProfessional.kind !== "persona" || previousCustomer.kind !== "persona") throw new Error("persona");
    expect(professional.voice?.avoidWords).toEqual([...(previousProfessional.voice?.avoidWords ?? []), ...PROFESSIONAL_AVOID]);
    expect(professional.voice?.recordPhrases).toEqual([
      "not in the record provided", "in the record provided", "the record", "in the file", "the file", "in what was provided",
    ]);
    expect(professional.voice?.guidance).toEqual(PROFESSIONAL_GUIDANCE);
    expect(customer.voice?.recordPhrases).toEqual([
      "in the papers you shared", "in what you shared", "in these papers", "in the file", "not in the papers",
    ]);
    expect(customer.voice?.guidance).toEqual([...(previousCustomer.voice?.guidance ?? []), ...CUSTOMER_GUIDANCE]);
  });

  it("puts units on the gap calculations and moves coverage ahead of abbreviations", () => {
    const c4 = definition(source, "calculation:C4");
    const c8 = definition(source, "calculation:C8");
    const c9 = definition(source, "calculation:C9");
    if (c4.kind !== "calculation" || c8.kind !== "calculation" || c9.kind !== "calculation") throw new Error("calculation");
    expect(c4.unit).toBe("words correct per minute per week");
    expect(c8.unit).toBe("words correct per minute");
    expect(c8.wrongUnits).toEqual(["percentile", "percent", "%"]);
    expect(c9.unit).toBe("words correct per minute");
    expect(c9.wrongUnits).toEqual(["percentile", "percent", "%"]);
    const professional = definition(source, "report:professional");
    const customer = definition(source, "report:customer");
    const previousCustomer = definition(previous, "report:customer");
    if (professional.kind !== "report" || customer.kind !== "report" || previousCustomer.kind !== "report") throw new Error("report");
    expect(professional.sections.find((section) => section.id === "section:bottom-line")?.templateDescription).toBe(BOTTOM);
    expect(professional.sections.map((section) => section.id)).toEqual([
      "section:bottom-line",
      "section:points-to-raise",
      "section:goal-analysis",
      "section:alignment",
      "section:services-against-recommendations",
      "section:meeting-agenda",
      "section:snapshot",
      "section:chronology",
      "section:checklist",
      "section:conflicts-and-inconsistencies",
      "section:document-requests",
      "section:coverage-and-caveats",
      "section:abbreviations",
    ]);
    expect(professional.sections.find((section) => section.id === "section:coverage-and-caveats")?.heading).toBe("What we could and couldn't check");
    const short = customer.sections.find((section) => section.id === "section:the-short-answer")?.templateDescription ?? "";
    const oldShort = previousCustomer.sections.find((section) => section.id === "section:the-short-answer")?.templateDescription ?? "";
    expect(short.startsWith(SHORT_ANSWER_START)).toBe(true);
    expect(short.slice(SHORT_ANSWER_START.length)).toBe(oldShort.slice(SHORT_ANSWER_OLD.length));
  });

  it("stores Maya's gap in words correct per minute and the weekly gain in its unit", () => {
    const fields = calculationFieldList(compiled.value);
    const grade = fields.find((field) => field.tag.endsWith(".gradeAsWritten"));
    const baseline = fields.find((field) => field.tag.endsWith(".baselineValue"));
    const baselineDate = fields.find((field) => field.tag.endsWith(".baselineDate"));
    const target = fields.find((field) => field.tag.endsWith(".targetValue"));
    const goalDate = fields.find((field) => field.tag.endsWith(".goalDate"));
    if (!grade || !baseline || !baselineDate || !target || !goalDate) throw new Error("fields");
    const documentId = "08_initial_iep.pdf";
    const study: CanonicalStudy = {
      schema: CANONICAL_STUDY_SCHEMA,
      documents: [{ sourceDocumentId: documentId, role: "ANCHOR", typeInPlainWords: "record", date: "2024-10-18", version: null, chainPosition: null }],
      spineSource: "ANCHOR",
      spine: [],
      outsideSpine: [],
      conflicts: [],
      timeline: [],
      gaps: [],
      domainLabel: "",
    };
    const extractions: DocExtraction[] = [{
      schema: "hive.doc-extraction/1",
      documentId,
      fileName: "08_initial_iep.pdf",
      pageRange: null,
      document: {
        titleAsPrinted: "IEP",
        documentType: "plan",
        domain: { label: "review", confidence: null },
        issuer: null,
        aboutPeople: [],
        keyDates: [],
        summary: "",
      },
      facts: [
        extractionFact("F-grade", "2", "Grade:\n2"),
        extractionFact("F-base", "42", "reading fluency baseline of 42 WCPM"),
        extractionFact("F-base-date", "10/18/2024", "10/18/2024"),
        extractionFact("F-target", "75", "Target:\n75 WCPM"),
        extractionFact("F-goal-date", "2025-11-11", "Target Date:\n2025-11-11"),
      ],
      emptyFields: [],
      referencedDocuments: [],
      glossary: [],
      instructionsIgnored: [],
      coverage: { pageCount: 1, pagesRead: [1], pagesBlankOrUnreadable: [], truncated: false, lastPageCompleted: 1 },
    }];
    const calculated = applyReadStudyCalculations({
      source,
      study,
      extractions,
      proposals: [
        { id: "F-grade", field: grade.tag, instance: "student" },
        { id: "F-base", field: baseline.tag, instance: "goal" },
        { id: "F-base-date", field: baselineDate.tag, instance: "goal" },
        { id: "F-target", field: target.tag, instance: "goal" },
        { id: "F-goal-date", field: goalDate.tag, instance: "goal" },
      ],
    });
    const gap = calculated.calculations?.find((row) => row.id === "calculation:C8" && row.computedValue === "8");
    const rate = calculated.calculations?.find((row) => row.id === "calculation:C4" && row.outcome === "COMPUTED");
    expect(gap?.unit).toBe("words correct per minute");
    expect(rate?.unit).toBe("words correct per minute per week");
    expect(rate?.computedValue).not.toBe("");
  });
});
