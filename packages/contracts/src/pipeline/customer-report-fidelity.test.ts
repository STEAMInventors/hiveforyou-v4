import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { CANONICAL_STUDY_SCHEMA, type CanonicalGap, type CanonicalStudy } from "./canonical-study-contracts";
import { domainPackToLegacyPack } from "./domain-pack-legacy-adapter";
import type { DomainPackSource } from "./domain-pack-source";
import { customerDocumentRequestGaps } from "./document-gap-reconcile";
import { truncateAtWordBoundary } from "./pack-canonicalize";
import { parsePackMarkdown } from "./pack-contracts";
import { assemblePackReportSections } from "./pack-report-view";
import { redactCustomerPackBlockRows } from "./pack-study-view";
import { formatIsoDatesAsWords } from "./pack-write";
import type { StudyViewRow, WriteFactRecord } from "./study-view-contracts";

const ROOT = resolve(import.meta.dirname, "../../../..");
const PACK_051 = resolve(ROOT, `packs/drafts/${"i"}ep-us-federal/v0.5.1/${"i"}ep-domain-pack-source.v0.5.1.json`);

const fact = (id: string): WriteFactRecord => ({
  id,
  sourceDocumentId: "d1",
  pageNumber: 1,
  quote: "q",
  valueAsWritten: "x",
  subject: "Maya",
  attribute: "name",
});

const ref = { sourceDocumentId: "d1", pageNumber: 1, quote: "q" };

function study(overrides: Partial<CanonicalStudy> = {}): CanonicalStudy {
  return {
    schema: CANONICAL_STUDY_SCHEMA,
    domainLabel: "case",
    spineSource: "ANCHOR",
    documents: [
      {
        sourceDocumentId: "d1",
        role: "ANCHOR",
        typeInPlainWords: "Plan",
        date: "2024-11-12",
        version: null,
        chainPosition: 1,
      },
    ],
    spine: [
      {
        id: "S1",
        label: "Started 2024-11-12",
        kind: "goal",
        status: "CURRENT",
        supportingFactIds: ["F1"],
        contradictingFactIds: [],
        updatingFactIds: [],
        missing: [],
      },
      {
        id: "S2",
        label: "Unrelated row",
        kind: "goal",
        status: "CURRENT",
        supportingFactIds: ["F9"],
        contradictingFactIds: [],
        updatingFactIds: [],
        missing: [],
      },
    ],
    outsideSpine: [],
    conflicts: [],
    timeline: [],
    gaps: [],
    chains: [{ chainId: "CH1", rows: [{ label: "Concern", links: [{ missing: true }] }] }],
    personaCoverage: [
      { audience: "customer", questionId: "L1", status: "NOT_ANSWERABLE", factIds: [], checkIds: [], missing: "" },
      { audience: "customer", questionId: "L2", status: "ANSWERABLE", factIds: ["F1"], checkIds: [], missing: "" },
      { audience: "customer", questionId: "L3", status: "NOT_ANSWERABLE", factIds: [], checkIds: [], missing: "" },
    ],
    ...overrides,
  };
}

describe("customer report fidelity", () => {
  it("cuts a missing note on a word boundary", () => {
    const text = "The evaluation never names the person who watched class that morning and wrote it down";
    const cut = truncateAtWordBoundary(text, 40);
    expect(cut.endsWith("…")).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(41);
    expect(cut.includes("morn")).toBe(false);
    expect(truncateAtWordBoundary("short note", 240)).toBe("short note");
  });

  it("drops verdict tokens and pack ids from customer rows and writes dates as words", () => {
    const pack = parsePackMarkdown(readFileSync(join(ROOT, "packages/contracts/src/testing/fixtures/widget-review-pack.md"), "utf8"));
    if (!pack.ok) throw new Error("pack");
    const rows: StudyViewRow[] = [
      { id: "a", statement: "SHOWN", label: null, kind: "NOT_SHOWN", values: [] },
      { id: "b", statement: "Due 2024-11-12", label: "check:E6", kind: null, values: [] },
    ];
    const redacted = redactCustomerPackBlockRows("outside_spine", rows, pack.value);
    expect(redacted).toHaveLength(1);
    expect(redacted[0]?.statement).toBe("Due November 12, 2024");
    expect(redacted[0]?.label).toBeNull();
    expect(formatIsoDatesAsWords("2024-13-12")).toBe("2024-13-12");
  });

  it("keeps customer spine rows for the section questions, hides chains, and caps questions", () => {
    const parsed = parsePackMarkdown(readFileSync(join(ROOT, "packages/contracts/src/testing/fixtures/widget-review-pack.md"), "utf8"));
    if (!parsed.ok) throw new Error("pack");
    const pack = parsed.value;
    const customerReport = pack.customerReport;
    if (!customerReport) throw new Error("pack");
    const narrativeQuestions = Array.from({ length: 6 }, (_, index) => `Ask about file ${index + 1}?`);
    pack.customerReport = {
      title: customerReport.title,
      voice: customerReport.voice,
      subjectNoun: "your child",
      sections: [
        {
          order: 1,
          heading: "What {first name} will get",
          blocks: [
            { name: "spine_table", args: [] },
            { name: "questions", args: [] },
            { name: "chains", args: [] },
          ],
          narrative: null,
          questionIds: ["L1", "L2", "L3"],
          builtFromRaw: "",
        },
      ],
    };
    const canonical = study({
      questionOrder: ["T1", "S1", "SQ2"],
      checklist: [
        { checkId: "T1", verdict: "NOT_SHOWN", factIds: [], note: "" },
        { checkId: "S1", verdict: "NOT_SHOWN", factIds: ["F1"], note: "" },
      ],
      standingQuestions: [{ id: "SQ2", applies: true, factIds: [] }],
    });
    const facts = [fact("F1")];
    const prebuilt = new Map([
      [
        "spine_table" as const,
        [
          { id: "S1", label: "Started 2024-11-12", statement: null, values: [{ factId: "F1", valueAsWritten: "x", sourceRef: ref, relation: "supporting" as const }] },
          { id: "S2", label: "Unrelated row", statement: null, values: [{ factId: "F9", valueAsWritten: "y", sourceRef: ref, relation: "supporting" as const }] },
        ],
      ],
    ]);
    const write = [
      {
        heading: "What your child will get",
        paragraphs: [{ sentences: narrativeQuestions.map((text) => ({ text, factIds: ["F1"] })) }],
      },
    ];
    const customer = assemblePackReportSections({
      pack,
      audience: "customer",
      study: canonical,
      facts,
      writeSections: write,
      prebuilt,
      context: { pack, reportAudience: "customer" },
      firstName: null,
    });
    expect(customer.sections[0]?.heading).toBe("What your child will get");
    const blocks = customer.sections[0]?.blocks ?? [];
    const spine = blocks.find((block) => block.name === "spine_table");
    expect(spine?.rows.map((row) => row.statement)).toEqual(["Started November 12, 2024"]);
    expect(blocks.find((block) => block.name === "chains")?.rows).toEqual([]);
    expect(customer.sections[0]?.paragraphs).toEqual([]);
    const questions = blocks.find((block) => block.name === "questions");
    expect(questions?.rows.map((row) => row.statement)).toEqual([
      "When did we approve testing, and can we have a copy?",
      "Which units are missing from the log?",
      "Which spec lines should I double-check before accepting?",
    ]);
    expect(questions?.rows[1]?.values.length).toBeGreaterThan(0);

    const professionalPack = {
      ...pack,
      professionalReport: pack.customerReport,
    };
    const professional = assemblePackReportSections({
      pack: professionalPack,
      audience: "professional",
      study: canonical,
      facts,
      writeSections: [],
      prebuilt,
      context: { pack: professionalPack, reportAudience: "professional" },
      firstName: "Maya",
    });
    expect(professional.sections[0]?.blocks.find((block) => block.name === "chains")?.rows.length).toBeGreaterThan(0);
  });

  it("lists only this case's missing documents, with the matched row's reasons and the anchor issuer", () => {
    const pack = domainPackToLegacyPack(JSON.parse(readFileSync(PACK_051, "utf8")) as DomainPackSource);
    const byCheck = (checkId: string) => pack.documentsUsuallyNeeded.find((row) => row.settlesCheckIds.includes(checkId));
    const observed = byCheck("check:E6");
    const parentRecord = pack.documentsUsuallyNeeded.find((row) => row.settlesCheckIds.includes("check:P3") && row.settlesCheckIds.includes("check:E1"));
    const notice = byCheck("check:T4");
    if (!observed || !parentRecord || !notice) throw new Error("pack rows");
    const gap = (title: string, settles: string[]): CanonicalGap => ({
      id: title,
      statement: "",
      relatedSpineIds: [],
      kind: "REQUESTABLE_DOCUMENT",
      title,
      why: "These documents don't show the wrong check.",
      holder: "",
      holderType: null,
      when: null,
      basisType: "USUALLY_EXPECTED",
      relatedFactIds: [],
      settlesCheckIds: settles,
    });
    const canonical = study({
      checklist: [
        { checkId: "check:E6", verdict: "NOT_SHOWN", factIds: [], note: "" },
        { checkId: "check:P3", verdict: "NOT_SHOWN", factIds: [], note: "" },
        { checkId: "check:E1", verdict: "CONFLICT", factIds: ["F1"], note: "" },
        { checkId: "check:T4", verdict: "PARTLY_SHOWN", factIds: [], note: "" },
      ],
      personaCoverage: [
        {
          audience: "customer",
          questionId: "question:customer:L1",
          status: "PARTLY",
          factIds: ["F1"],
          checkIds: ["check:E6", "check:P3", "check:E1", "check:T4"],
          missing: "",
        },
      ],
      gaps: [
        gap(observed.document, ["check:P3"]),
        gap(parentRecord.document, ["check:E6"]),
      ],
    });
    const rows = customerDocumentRequestGaps(canonical, pack, "Oakridge Unified School District");
    const classroom = rows.find((row) => row.title === observed.document);
    const parent = rows.find((row) => row.title === parentRecord.document);
    const e6 = pack.checks.find((check) => check.id === "check:E6")?.question ?? "";
    const p3 = pack.checks.find((check) => check.id === "check:P3")?.question ?? "";
    const e1 = pack.checks.find((check) => check.id === "check:E1")?.question ?? "";
    expect(classroom?.why).toContain(e6);
    expect(classroom?.why).not.toContain(p3);
    expect(parent?.why).toContain(p3);
    expect(parent?.why).toContain(e1);
    expect(rows.some((row) => row.settlesCheckIds?.includes("check:T2"))).toBe(false);
    expect(rows.some((row) => row.title === notice.document)).toBe(false);
    expect(classroom?.holder).toBe("Oakridge Unified School District");
    expect(classroom?.holderType).toBe("THIRD_PARTY");
    const omitted = customerDocumentRequestGaps(canonical, pack, null);
    expect(omitted.find((row) => row.title === observed.document)?.holder).toBe("");
    expect(omitted.find((row) => row.title === observed.document)?.holderType).toBeNull();
  });
});
