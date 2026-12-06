import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { calculationFieldList, reviewCalculationTags } from "../calculation-fields";
import { compileDomainPack } from "../domain-pack-compiler";
import { evaluateDomainRules, VERIFIED_CASE_FACTS_SCHEMA, type VerifiedCaseFacts, type VerifiedFact, type VerifiedScalar } from "../domain-pack-rules";
import { prepareInvestigationStudy } from "../investigation-study-engine";
import { dropInvalidJudgments, judgmentRuleOutcome, type JudgmentBasisKind } from "../judgment-guard";
import type { DomainPackSource, PackDefinition } from "../domain-pack-source";
import type { DocExtraction, ExtractionFact } from "../extraction-contracts";

const ROOT = join(import.meta.dirname, "../../../../../");
const EDITION = join(ROOT, "packs/drafts/iep-us-federal/v0.6.0");

const BOTTOM =
  "narrative: if check T0 is not SHOWN, the first item states it with the dates. Then the four most important findings, ranked by note:N10, one sentence each, naming the record each rests on. Then one assessment sentence: the single most important issue and why, from note:N10's order. Then one assessment sentence on the overall state of the file. No legal conclusions.";
const POINTS =
  "narrative: every open issue, ranked by note:N10, most important first, at most eight, one paragraph each. Each paragraph: the finding and the record it rests on; what the record lacks, naming the check and its authority in plain terms; one assessment sentence on its weight against the other issues; and the specific written request or meeting ask that would resolve it. Keep documented, inferred and not in the record provided clearly apart. No legal conclusions.";
const GOAL =
  "block spine_table (goals) + block computed (C4, C8, C9) (question:professional:L5). narrative: for each goal, the written baseline, target, measurement, mastery rule and date (check:G2). If calculation:C8 and calculation:C9 have values, state the gap to the 50th percentile at the baseline and at the goal date, in words correct per minute with the grade and season used, and the planned gain per week (calculation:C4). Then one assessment sentence on whether the target closes, keeps or widens that gap, and what that means for how ambitious the goal is, as a point for the professional to raise. If either value is missing, say which input is not in the record and make no assessment. check:G2a is a review heuristic, not a federal requirement.";
const MEETING =
  "narrative: an ordered agenda for the next meeting, most important first by note:N10, at most eight items, one paragraph each: what to raise, the record behind it, and the exact written request. Then one paragraph of two to four sentences the family can use in a parent-concerns letter. Never repeat a check label or rule text word for word.";

function load(version: string): DomainPackSource {
  return JSON.parse(
    readFileSync(join(ROOT, `packs/drafts/iep-us-federal/v${version}/iep-domain-pack-source.v${version}.json`), "utf8"),
  ) as DomainPackSource;
}

function loadArtifact(name: string): unknown {
  return JSON.parse(readFileSync(join(EDITION, name), "utf8")) as unknown;
}

function report(source: DomainPackSource, audience: "customer" | "professional") {
  const found = source.definitions.find((row) => row.kind === "report" && row.audience === audience);
  if (found?.kind !== "report") throw new Error(audience);
  return found;
}

function section(source: DomainPackSource, audience: "customer" | "professional", id: string) {
  const found = report(source, audience).sections.find((row) => row.id === id);
  if (!found) throw new Error(id);
  return found;
}

function persona(source: DomainPackSource, audience: "customer" | "professional") {
  const found = source.definitions.find((row) => row.kind === "persona" && row.audience === audience);
  if (found?.kind !== "persona") throw new Error(audience);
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

function extraction(facts: ExtractionFact[]): DocExtraction {
  return {
    schema: "hive.doc-extraction/1",
    documentId: "08_initial_iep.pdf",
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
    facts,
    emptyFields: [],
    referencedDocuments: [],
    glossary: [],
    instructionsIgnored: [],
    coverage: { pageCount: 1, pagesRead: [1], pagesBlankOrUnreadable: [], truncated: false, lastPageCompleted: 1 },
  };
}

function scalar(value: string, valueType: VerifiedScalar["valueType"]): VerifiedScalar {
  if (valueType === "NUMBER") return { valueType: "NUMBER", value };
  if (valueType === "DATE") return { valueType: "DATE", value };
  return { valueType: "TEXT", value };
}

describe("pack 0.6.0", () => {
  const previous = load("0.5.9");
  const source = load("0.6.0");
  const compiled = compileDomainPack(source);
  if (!compiled.ok) throw new Error(compiled.issues.map((issue) => `${issue.path} ${issue.code} ${issue.message}`).join("; "));

  it("loads, is in the catalog, and is traced", () => {
    expect(compiled.value.identity.version).toBe("0.6.0");
    const catalog = JSON.parse(readFileSync(join(ROOT, "packs/published/domain-pack-catalog.json"), "utf8")) as {
      editions: { version: string; directory: string; publication: string; approval: string }[];
    };
    expect(catalog.editions.map((edition) => `${edition.version} ${edition.directory}`)).toContain("0.6.0 drafts/iep-us-federal/v0.6.0");
    expect(catalog.editions.find((edition) => edition.version === "0.6.0")).toMatchObject({
      publication: "PUBLISHED",
      approval: "APPROVED",
    });
    const prepared = prepareInvestigationStudy({
      packSource: source,
      artifacts: {
        ontology: loadArtifact("iep-domain-ontology-spec.json"),
        authorityRegister: loadArtifact("iep-domain-authority-register.json"),
        conflictPatterns: loadArtifact("iep-domain-conflict-patterns.v1.json"),
        stateOverlays: loadArtifact("iep-domain-state-overlays.v1.json"),
        factClasses: loadArtifact("iep-domain-fact-classes.v1.json"),
        workflowCoverage: loadArtifact("iep-domain-workflow-coverage.v1.json"),
        unsupportedOperators: loadArtifact("iep-domain-unsupported-operators.v1.json"),
      },
    });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(prepared.prepared.plan.pack.version).toBe("0.6.0");
  });

  it("puts the professional memo sections first and leaves the customer phrase as the only voice change", () => {
    const professional = report(source, "professional");
    const priorIds = report(previous, "professional").sections.map((row) => row.id);
    const listed = [
      "section:bottom-line",
      "section:points-to-raise",
      "section:goal-analysis",
      "section:alignment",
      "section:services-against-recommendations",
      "section:meeting-agenda",
      "section:coverage-and-caveats",
    ];
    expect(professional.sections.map((row) => row.id)).toEqual([...listed, ...priorIds.filter((id) => !listed.includes(id))]);
    expect(section(source, "professional", "section:bottom-line")).toMatchObject({
      heading: "Bottom line",
      blocks: [],
      paragraphStyle: "list",
      judgmentBasis: ["note:N10", "chain:CH1", "chain:CH2", "chain:CH3", "calculation:C8", "calculation:C9", "check:T0", "check:G1", "check:S3", "check:S4"],
      templateDescription: BOTTOM,
    });
    expect(section(source, "professional", "section:points-to-raise")).toMatchObject({
      heading: "Issues, ranked",
      blocks: [],
      paragraphStyle: "numbered",
      judgmentBasis: ["note:N10", "chain:CH1", "chain:CH2", "chain:CH3", "check:G1", "check:S3", "check:S4", "check:T0", "calculation:C8", "calculation:C9"],
      templateDescription: POINTS,
    });
    expect(section(source, "professional", "section:goal-analysis")).toMatchObject({
      heading: "Goal analysis",
      blocks: ["spine_table", "computed"],
      paragraphStyle: "plain",
      judgmentBasis: section(previous, "professional", "section:goal-analysis").judgmentBasis,
      templateDescription: GOAL,
    });
    expect(section(source, "professional", "section:alignment").heading).toBe("Alignment: evaluation to IEP");
    expect(section(source, "professional", "section:services-against-recommendations").heading).toBe("Evaluation recommendations vs the IEP");
    expect(section(source, "professional", "section:meeting-agenda")).toMatchObject({
      heading: "Meeting agenda",
      blocks: [],
      paragraphStyle: "numbered",
      judgmentBasis: ["note:N10"],
      templateDescription: MEETING,
    });
    expect(section(source, "professional", "section:coverage-and-caveats").blocks).toEqual(["unanswered"]);
    expect(section(source, "professional", "section:coverage-and-caveats").templateDescription).toBe(
      section(previous, "professional", "section:coverage-and-caveats").templateDescription,
    );
    expect(persona(source, "customer").voice?.preferPhrases).toContain("reading help in a special education room");
    expect(persona(source, "customer").voice?.preferPhrases).not.toContain("reading help from a special education teacher");
    expect(persona(source, "professional").voice).toEqual(persona(previous, "professional").voice);

    const restored: DomainPackSource = structuredClone(source);
    restored.identity = { ...restored.identity, version: previous.identity.version, description: previous.identity.description };
    restored.definitions = restored.definitions.map((row) => {
      if (row.id !== "persona:customer" && row.id !== "report:professional") return row;
      return previous.definitions.find((item) => item.id === row.id) as PackDefinition;
    });
    expect(restored).toEqual(previous);
  });

  it("computes Maya's gaps from a written baseline date and keeps the goal-analysis judgment", () => {
    const fields = calculationFieldList(compiled.value);
    const reviewed = reviewCalculationTags({
      fields,
      proposals: [
        { id: "F-grade", field: "entity:student.gradeAsWritten", instance: "student" },
        { id: "F-base", field: "entity:annual-goal.baselineValue", instance: "goal" },
        { id: "F-base-date", field: "entity:annual-goal.baselineDate", instance: "goal" },
        { id: "F-target", field: "entity:annual-goal.targetValue", instance: "goal" },
        { id: "F-goal-date", field: "entity:annual-goal.goalDate", instance: "goal" },
      ],
      extractions: [
        extraction([
          extractionFact("F-grade", "2", "Grade:\n2"),
          extractionFact("F-base", "42", "reading fluency baseline of 42 WCPM"),
          extractionFact("F-base-date", "10/18/2024", "10/18/2024"),
          extractionFact("F-target", "75", "Target:\n75 WCPM"),
          extractionFact("F-goal-date", "2025-11-11", "Target Date:\n2025-11-11"),
        ]),
      ],
      documents: [{ sourceDocumentId: "08_initial_iep.pdf", role: "ANCHOR", date: "2024-10-18" }],
    });
    expect(reviewed.accepted.find((row) => row.fieldId === "baselineDate")?.value).toBe("2024-10-18");
    const facts: VerifiedFact[] = reviewed.accepted.map((row) => ({
      id: row.factId,
      status: "VERIFIED",
      entityId: row.entityId,
      instanceId: row.instanceId,
      fieldId: row.fieldId,
      value: scalar(row.value, row.valueType),
      sourceRefs: [{ documentId: row.documentId, page: "1" }],
    }));
    const evidence: VerifiedCaseFacts = {
      schema: VERIFIED_CASE_FACTS_SCHEMA,
      coverage: "COMPLETE",
      facts,
      documents: [],
      relationships: [],
      conflicts: [],
    };
    const evaluation = evaluateDomainRules(compiled.value, evidence);
    if (!evaluation.ok) throw new Error(JSON.stringify(evaluation.issues));
    const valueOf = (id: string) => evaluation.results.find((row) => row.ruleId === id);
    expect(valueOf("calculation:C8")).toMatchObject({ outcome: "COMPUTED", computedValue: "8" });
    expect(valueOf("calculation:C9")).toMatchObject({ outcome: "COMPUTED", computedValue: "8" });
    const c4 = valueOf("calculation:C4")?.computedValue ?? "";
    expect(c4).not.toBe("");
    const rule = source.definitions.find((row) => row.id === "judgmentRule:gap-trend");
    if (rule?.kind !== "judgmentRule") throw new Error("missing rule");
    expect(judgmentRuleOutcome(rule, new Map([["calculation:C8", "8"], ["calculation:C9", "8"]]))?.label).toBe("keeps");

    const basis = section(source, "professional", "section:goal-analysis").judgmentBasis ?? [];
    const guarded = dropInvalidJudgments(
      [{ paragraphs: [{ sentences: [{ text: "The target keeps the gap.", factIds: ["F-base"], kind: "judgment" as const, basis }] }] }],
      {
        audience: "professional",
        judgmentBasis: [basis],
        facts: [{ id: "F-base", quote: "42", valueAsWritten: "42" }],
        calculations: [
          { id: "calculation:C4", value: c4 },
          { id: "calculation:C8", value: "8" },
          { id: "calculation:C9", value: "8" },
        ],
        checks: [],
        chains: [],
        basisKinds: basis.map((id) => ({ id, kind: id.slice(0, id.indexOf(":")) as JudgmentBasisKind })),
        rules: [],
        documentSettledCheckIds: [],
      },
    );
    expect(guarded.dropped).toEqual([]);
  });
});
