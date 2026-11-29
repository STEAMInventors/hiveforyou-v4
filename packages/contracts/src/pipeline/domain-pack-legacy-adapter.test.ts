import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { CANONICAL_STUDY_SCHEMA, type CanonicalStudy } from "./canonical-study-contracts";
import { DOMAIN_PACK_SOURCE_SCHEMA, type DomainPackSource, type PackDefinition } from "./domain-pack-source";
import { compileDomainPack } from "./domain-pack-compiler";
import { domainPackToLegacyPack } from "./domain-pack-legacy-adapter";
import { PACK_SCHEMA, type Pack } from "./pack-contracts";
import { packCanonicalizeInput } from "./pack-canonicalize";
import { packWriteInput } from "./pack-write";

const SOURCE_PATH = resolve(
  import.meta.dirname,
  "../../../../packs/drafts/iep-us-federal/v0.5.1/iep-domain-pack-source.v0.5.1.json",
);

function loadSource(): DomainPackSource {
  return JSON.parse(readFileSync(SOURCE_PATH, "utf8")) as DomainPackSource;
}

function emptyStudy(): CanonicalStudy {
  return {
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
}

function assertPackShape(pack: Pack): void {
  expect(pack.schema).toBe(PACK_SCHEMA);
  expect(pack.meta).toEqual(
    expect.objectContaining({
      pack: expect.any(String),
      version: expect.any(Number),
      title: expect.any(String),
      description: expect.any(String),
      jurisdiction: expect.any(String),
      verified: expect.any(String),
      status: expect.any(String),
    }),
  );
  expect(Array.isArray(pack.meta.matches.intent)).toBe(true);
  expect(Array.isArray(pack.meta.matches.documents)).toBe(true);
  expect(typeof pack.briefOnly).toBe("boolean");
  expect(Array.isArray(pack.rules)).toBe(true);
  expect(Array.isArray(pack.personas)).toBe(true);
  expect(Array.isArray(pack.askThePerson)).toBe(true);
  expect(Array.isArray(pack.checks)).toBe(true);
  expect(Array.isArray(pack.standingQuestions)).toBe(true);
  expect(Array.isArray(pack.chains)).toBe(true);
  expect(Array.isArray(pack.computedValues)).toBe(true);
  expect(Array.isArray(pack.referenceTables)).toBe(true);
  expect(Array.isArray(pack.documentsUsuallyNeeded)).toBe(true);
  expect(Array.isArray(pack.terms)).toBe(true);
  expect(Array.isArray(pack.generalNotes)).toBe(true);
  expect(pack.customerReport === null || Array.isArray(pack.customerReport.sections)).toBe(true);
  expect(pack.professionalReport === null || Array.isArray(pack.professionalReport.sections)).toBe(true);
  expect(Array.isArray(pack.sources)).toBe(true);
}

describe("domainPackToLegacyPack", () => {
  const source = loadSource();
  const pack = domainPackToLegacyPack(source);
  const definitions = source.definitions;
  const ofKind = (kind: PackDefinition["kind"]) => definitions.filter((definition) => definition.kind === kind);
  const personas = ofKind("persona");

  it("maps the published draft onto the pack shape canonicalize and write already read", () => {
    assertPackShape(pack);
    expect(source.schema).toBe(DOMAIN_PACK_SOURCE_SCHEMA);
    expect(pack.meta).toMatchObject({
      pack: source.identity.packId,
      version: 1,
      title: source.identity.title,
      description: source.identity.description,
      jurisdiction: source.applicability.jurisdiction,
      verified: source.applicability.verification,
      status: source.review.status,
    });
    expect(pack.meta.matches.intent).toEqual(source.applicability.intentHints);
    expect(pack.meta.matches.documents).toEqual(source.applicability.documentHints);
    expect(pack.briefOnly).toBe(false);
    expect(pack.sources).toEqual([]);
    expect(pack.askThePerson.map((question) => question.id)).toEqual([
      "question:Q1",
      "question:Q2",
      "question:Q3",
      "question:Q4",
      "question:Q5",
      "question:Q6",
      "question:Q7",
    ]);
    expect(pack.standingQuestions.map((question) => question.id)).toEqual([
      "question:SQ1",
      "question:SQ2",
      "question:SQ3",
      "question:SQ4",
      "question:SQ5",
      "question:SQ6",
      "question:SQ7",
      "question:SQ8",
    ]);
    const customer = pack.personas.find((persona) => persona.audience === "customer");
    const professional = pack.personas.find((persona) => persona.audience === "professional");
    const l2 = customer?.lookingFor.find((question) => question.id === "question:customer:L2");
    expect(l2?.rationale).toEqual(expect.stringMatching(/frequency/i));
    expect(l2?.rationale).toEqual(expect.stringMatching(/minutes/i));
    expect(customer?.objectives).toHaveLength(11);
    expect(professional?.objectives).toHaveLength(14);
    const bothAudiences = pack.checks.filter(
      (check) => check.audiences?.includes("customer") && check.audiences?.includes("professional"),
    );
    const professionalOnly = pack.checks.filter(
      (check) => check.audiences?.length === 1 && check.audiences[0] === "professional",
    );
    expect(bothAudiences).toHaveLength(25);
    expect(professionalOnly).toHaveLength(42);
    expect(pack.personas.map((persona) => persona.lookingFor.length)).toEqual([5, 7]);
    expect(pack.personas.map((persona) => persona.lookingFor.map((question) => question.id))).toEqual(
      personas.map((persona) => (persona.kind === "persona" ? persona.questionIds : [])),
    );
    expect(pack.checks).toHaveLength(67);
    expect(pack.checks.every((check) => check.group === "")).toBe(true);
    expect(pack.chains).toHaveLength(7);
    expect(pack.customerReport?.sections[0]?.heading).toBe("The short answer");
    expect(pack.customerReport?.sections[0]?.questionIds).toEqual([
      "question:customer:L1",
      "question:customer:L2",
      "question:customer:L3",
      "question:Q4",
    ]);
    expect(pack.customerReport?.voice).toBe("");
    expect(pack.customerReport?.sections[0]?.blocks).toEqual([{ name: "unanswered", args: [] }]);
    expect(pack.customerReport?.sections[0]?.builtFromRaw).toBe("");
    expect(pack.professionalReport?.sections.length).toBeGreaterThan(0);
    const personaQuestionIds = new Set(pack.personas.flatMap((persona) => persona.lookingFor.map((question) => question.id)));
    for (const id of personaQuestionIds) expect(pack.standingQuestions.map((question) => question.id)).not.toContain(id);
    for (const id of pack.askThePerson.map((question) => question.id)) {
      expect(pack.standingQuestions.map((question) => question.id)).not.toContain(id);
    }
    expect(pack.terms).toHaveLength(ofKind("term").length);
    expect(pack.generalNotes).toHaveLength(ofKind("note").length);
    expect(pack.computedValues).toHaveLength(ofKind("calculation").length);
    expect(pack.referenceTables).toHaveLength(ofKind("referenceTable").length);
    expect(pack.documentsUsuallyNeeded).toHaveLength(ofKind("document").length);
    expect(pack.documentsUsuallyNeeded.every((row) => row.gapKind === "REQUESTABLE_DOCUMENT" && row.holder === "" && row.holderType === null)).toBe(true);
    expect(pack.documentsUsuallyNeeded.some((row) => row.document.includes("(also called:"))).toBe(true);
    expect(pack.rules).toHaveLength(ofKind("guideline").length);
    expect(pack.rules.some((rule) => rule.includes(" reader — "))).toBe(false);
    expect(() => packCanonicalizeInput(pack, "2026-11-28")).not.toThrow();
    expect(() => packWriteInput(pack, "customer", emptyStudy())).not.toThrow();
    expect(() => packWriteInput(pack, "professional", emptyStudy())).not.toThrow();
    const customerWrite = packWriteInput(pack, "customer", emptyStudy());
    expect(customerWrite.reader?.lookingFor).toHaveLength(5);
    expect(customerWrite.report?.sections[0]?.heading).toBe("The short answer");
  });

  it("skips entity, relationship, workflow, and unknown kinds without throwing", () => {
    const tiny: DomainPackSource = {
      schema: DOMAIN_PACK_SOURCE_SCHEMA,
      identity: { packId: "sample-pack", version: "0.1.0", title: "Sample" },
      ownership: { scope: "PLATFORM", ownerId: "owner", authoredBy: "owner" },
      applicability: { jurisdiction: "unspecified", verification: "UNVERIFIED" },
      definitions: [
        { id: "entity:one", kind: "entity", label: "One", fields: [] },
        {
          id: "relationship:one",
          kind: "relationship",
          label: "Link",
          fromEntityId: "entity:one",
          toEntityId: "entity:one",
          evidenceRequired: false,
        },
        { id: "workflow:one", kind: "workflow", label: "Flow", steps: [] },
        { id: "x", kind: "not-a-kind", label: "Skipped" } as unknown as PackDefinition,
        { id: "term:word", kind: "term", label: "Word", meaning: "A word." },
      ],
      changes: [],
      review: { status: "DRAFT" },
    };
    const mapped = domainPackToLegacyPack(tiny);
    expect(mapped.terms).toEqual([{ term: "Word", plainMeaning: "A word." }]);
    expect(mapped.checks).toEqual([]);
    expect(mapped.personas).toEqual([]);
    expect(mapped.rules).toEqual([]);
    expect(mapped.askThePerson).toEqual([]);
    expect(mapped.meta.version).toBe(1);
    expect(mapped.meta.pack).toBe("sample-pack");
  });

  it("expands a same-prefix question range and leaves a mismatched range as two ids", () => {
    const question = (id: string): PackDefinition => ({
      id,
      kind: "question",
      label: id,
      text: id,
      audience: "customer",
      appliesWhen: { op: "REVIEW_REQUIRED" },
    });
    const tiny: DomainPackSource = {
      schema: DOMAIN_PACK_SOURCE_SCHEMA,
      identity: { packId: "range-pack", version: "0.1.0", title: "Ranges" },
      ownership: { scope: "PLATFORM", ownerId: "owner", authoredBy: "owner" },
      applicability: { jurisdiction: "unspecified", verification: "UNVERIFIED" },
      definitions: [
        question("question:customer:L1"),
        question("question:customer:L3"),
        {
          id: "report:customer",
          kind: "report",
          label: "Customer",
          audience: "customer",
          sections: [
            {
              id: "section:gap",
              heading: "Missing middle",
              blocks: [],
              templateDescription: "question:customer:L1 to question:customer:L3 then question:customer:L1",
            },
            {
              id: "section:mixed",
              heading: "Mixed prefix",
              blocks: [],
              templateDescription: "question:A1 to question:B3",
            },
            {
              id: "section:backward",
              heading: "Backward",
              blocks: [],
              templateDescription: "question:customer:L3 to question:customer:L1",
            },
          ],
        },
      ],
      changes: [],
      review: { status: "DRAFT" },
    };
    const mapped = domainPackToLegacyPack(tiny);
    expect(mapped.customerReport?.sections.map((section) => section.questionIds)).toEqual([
      ["question:customer:L1", "question:customer:L3"],
      ["question:A1", "question:B3"],
      ["question:customer:L3", "question:customer:L1"],
    ]);
  });

  it("accepts optional audiences on a check and copies them onto the pack", () => {
    const tiny: DomainPackSource = {
      schema: DOMAIN_PACK_SOURCE_SCHEMA,
      identity: { packId: "audience-pack", version: "0.1.0", title: "Audiences" },
      ownership: { scope: "PLATFORM", ownerId: "owner", authoredBy: "owner" },
      applicability: { jurisdiction: "unspecified", verification: "UNVERIFIED" },
      definitions: [
        {
          id: "check:named",
          kind: "check",
          label: "Named audiences",
          criterion: { op: "REVIEW_REQUIRED" },
          audiences: ["customer"],
        },
        {
          id: "check:asked",
          kind: "check",
          label: "Asked",
          criterion: { op: "REVIEW_REQUIRED" },
          question: "What is missing?",
        },
        {
          id: "check:quiet",
          kind: "check",
          label: "Quiet",
          criterion: { op: "REVIEW_REQUIRED" },
        },
      ],
      changes: [],
      review: { status: "DRAFT" },
    };
    expect(compileDomainPack(tiny).ok).toBe(true);
    const mapped = domainPackToLegacyPack(tiny);
    expect(mapped.checks.map((check) => check.audiences)).toEqual([
      ["customer"],
      ["customer", "professional"],
      ["professional"],
    ]);
  });
});
