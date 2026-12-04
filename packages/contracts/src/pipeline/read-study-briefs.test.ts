import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { domainPackToLegacyPack } from "./domain-pack-legacy-adapter";
import type { DomainPackSource } from "./domain-pack-source";
import { PACK_STANDING_QUESTIONS_INSTRUCTION } from "./pack-canonicalize";
import { mergeReadStudyReaderOutputs, readStudyCaseBrief, readStudyReaderBrief } from "./read-study-briefs";

const SOURCE_PATH = resolve(
  import.meta.dirname,
  "../../../../packs/drafts/iep-us-federal/v0.5.1/iep-domain-pack-source.v0.5.1.json",
);

function pack() {
  return domainPackToLegacyPack(JSON.parse(readFileSync(SOURCE_PATH, "utf8")) as DomainPackSource);
}

describe("read-study briefs", () => {
  const loaded = pack();

  it("builds a case brief from the pack rules, documents, and terms", () => {
    const brief = readStudyCaseBrief(loaded, "2026-11-29");
    expect(brief.studyDate).toBe("2026-11-29");
    expect(brief.domain).toBe(loaded.meta.title);
    expect(brief.packRules).toEqual(loaded.rules);
    expect(brief.packRules.some((rule) => rule.includes(" reader — "))).toBe(false);
    expect(brief.documentsUsuallyNeeded.length).toBe(loaded.documentsUsuallyNeeded.length);
    expect(brief.documentsUsuallyNeeded[0]).toEqual({
      document: loaded.documentsUsuallyNeeded[0]?.document,
      when: loaded.documentsUsuallyNeeded[0]?.when,
      appliesWhen: loaded.documentsUsuallyNeeded[0]?.appliesWhen ?? "",
    });
    expect(brief.terms).toEqual(loaded.terms);
  });

  it("builds a customer brief with that reader's questions, checks, and report", () => {
    const brief = readStudyReaderBrief(loaded, "customer", "2026-11-29");
    const l2 = brief.questions.find((question) => question.id === "question:customer:L2");
    expect(brief.audience).toBe("customer");
    expect(brief.reader.who).toBe(loaded.personas.find((persona) => persona.audience === "customer")?.who);
    expect(l2?.rationale).toEqual(expect.stringMatching(/frequency/i));
    expect(l2?.rationale).toEqual(expect.stringMatching(/minutes/i));
    expect(l2?.objectives.length).toBeGreaterThan(0);
    expect(l2?.objectives[0]).toEqual(
      expect.objectContaining({
        description: expect.any(String),
        expected: expect.any(String),
        limits: expect.any(String),
        checkIds: expect.any(Array),
        reportSectionHeadings: expect.any(Array),
      }),
    );
    expect(brief.checks).toHaveLength(25);
    expect(brief.checks.every((check) => loaded.checks.find((item) => item.id === check.id)?.audiences?.includes("customer"))).toBe(true);
    expect(brief.standingQuestions.map((question) => question.id)).toEqual(
      loaded.standingQuestions.filter((question) => question.audience === "customer" || question.audience === "all").map((question) => question.id),
    );
    expect(brief.standingQuestionsInstruction).toBe(PACK_STANDING_QUESTIONS_INSTRUCTION);
    expect(brief.chains).toEqual([]);
    expect(brief.documentsUsuallyNeeded).toEqual([]);
    expect(brief.report.sections[0]?.heading).toBe("The short answer");
    expect(brief.outputs).toEqual(["personaCoverage", "checklist", "standingQuestions", "questionOrder", "facts"]);
    expect(brief.calculationFields).toEqual([]);
    expect(brief.packRules).toEqual(loaded.rules);
  });

  it("builds a professional brief with every check, the chains, and the document names", () => {
    const brief = readStudyReaderBrief(loaded, "professional", "2026-11-29");
    expect(brief.questions).toHaveLength(7);
    expect(brief.checks).toHaveLength(67);
    expect(brief.chains).toHaveLength(loaded.chains.length);
    expect(brief.documentsUsuallyNeeded).toEqual(loaded.documentsUsuallyNeeded.map((row) => row.document));
    expect(brief.standingQuestions.every((question) => {
      const audience = loaded.standingQuestions.find((item) => item.id === question.id)?.audience;
      return audience === "professional";
    })).toBe(true);
    expect(brief.outputs).toEqual([
      "personaCoverage",
      "checklist",
      "chains",
      "standingQuestions",
      "questionOrder",
      "uploadSatisfaction",
      "facts",
    ]);
    expect(brief.calculationFields).toEqual([]);
    expect(brief.report.sections.length).toBeGreaterThan(0);
  });
});

describe("mergeReadStudyReaderOutputs", () => {
  const loaded = pack();

  it("keeps each reader's rows and fills checklist gaps from the customer", () => {
    const merged = mergeReadStudyReaderOutputs(
      {
        customer: {
          personaCoverage: [
            { audience: "customer", questionId: "question:customer:L1" },
            { audience: "professional", questionId: "question:professional:extra" },
          ],
          checklist: [
            { checkId: "check:T0", verdict: "SHOWN" },
            { checkId: "check:customer-only", verdict: "NOT_SHOWN" },
          ],
          standingQuestions: [
            { id: "question:SQ1", applies: true },
            { id: "question:not-standing", applies: true },
          ],
          questionOrder: ["check:T0"],
          chains: [{ chainId: "ignored" }],
        },
        professional: {
          personaCoverage: [
            { audience: "professional", questionId: "question:professional:P1" },
            { audience: "customer", questionId: "question:customer:L1" },
          ],
          checklist: [{ checkId: "check:T0", verdict: "NOT_SHOWN" }],
          chains: [{ chainId: "chain:CH1", rows: [] }],
          standingQuestions: [{ id: "question:SQ1", applies: false }],
          uploadSatisfaction: [{ document: "A file", parts: [] }],
          questionOrder: ["ignored"],
        },
      },
      loaded,
    );
    expect(merged.raw.personaCoverage).toEqual([
      { audience: "customer", questionId: "question:customer:L1" },
      { audience: "professional", questionId: "question:professional:P1" },
    ]);
    expect(merged.counts.personaCoverageDropped).toBe(2);
    expect(merged.raw.checklist).toEqual([
      { checkId: "check:T0", verdict: "NOT_SHOWN" },
      { checkId: "check:customer-only", verdict: "NOT_SHOWN" },
    ]);
    expect(merged.counts.checklistFromCustomer).toBe(1);
    expect(merged.raw.chains).toEqual([{ chainId: "chain:CH1", rows: [] }]);
    expect(merged.raw.uploadSatisfaction).toEqual([{ document: "A file", parts: [] }]);
    expect(merged.raw.questionOrder).toEqual(["check:T0"]);
    expect(merged.raw.professionalQuestionOrder).toEqual(["ignored"]);
    expect(merged.raw.standingQuestions).toEqual([{ id: "question:SQ1", applies: true }]);
    expect(merged.counts.standingQuestionsDropped).toBe(2);
  });

  it("uses the side that answered when the other is null", () => {
    const customerOnly = mergeReadStudyReaderOutputs(
      {
        customer: {
          personaCoverage: [{ audience: "customer", questionId: "question:customer:L1" }],
          checklist: [{ checkId: "check:T0", verdict: "NOT_SHOWN" }],
          standingQuestions: [{ id: "question:SQ1", applies: false }],
          questionOrder: ["check:T0"],
        },
        professional: null,
      },
      loaded,
    );
    expect(customerOnly.raw.checklist).toEqual([{ checkId: "check:T0", verdict: "NOT_SHOWN" }]);
    expect(customerOnly.raw.chains).toEqual([]);
    expect(customerOnly.raw.uploadSatisfaction).toEqual([]);
    expect(customerOnly.raw.questionOrder).toEqual(["check:T0"]);
    expect(customerOnly.counts.checklistFromCustomer).toBe(1);

    const professionalOnly = mergeReadStudyReaderOutputs(
      {
        customer: null,
        professional: {
          personaCoverage: [{ audience: "professional", questionId: "question:professional:P1" }],
          checklist: [{ checkId: "check:T0", verdict: "SHOWN" }],
          chains: [],
          standingQuestions: [],
          uploadSatisfaction: [],
        },
      },
      loaded,
    );
    expect(professionalOnly.raw.personaCoverage).toEqual([
      { audience: "professional", questionId: "question:professional:P1" },
    ]);
    expect(professionalOnly.raw.questionOrder).toEqual([]);
    expect(professionalOnly.raw.checklist).toEqual([{ checkId: "check:T0", verdict: "SHOWN" }]);
    expect(professionalOnly.counts.checklistFromCustomer).toBe(0);
  });
});
