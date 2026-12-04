import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { CANONICAL_STUDY_SCHEMA, type CanonicalStudy } from "../canonical-study-contracts";
import { compileDomainPack } from "../domain-pack-compiler";
import { customerDocumentRequestGaps, otherUsefulPackRecords } from "../document-gap-reconcile";
import { domainPackToLegacyPack } from "../domain-pack-legacy-adapter";
import type { DomainPackSource } from "../domain-pack-source";
import { assemblePackReportSections, emptySectionFallback } from "../pack-report-view";
import { buildChecklistRows, buildQuestionRows, buildUnansweredRows } from "../pack-study-view";
import { PROFESSIONAL_QUESTION_CAP } from "../pack-write";
import type { WriteFactRecord } from "../study-view-contracts";

const ROOT = join(import.meta.dirname, "../../../../../");
const source053 = JSON.parse(
  readFileSync(join(ROOT, "packs/drafts/iep-us-federal/v0.5.3/iep-domain-pack-source.v0.5.3.json"), "utf8"),
) as DomainPackSource;
const source052 = JSON.parse(
  readFileSync(join(ROOT, "packs/drafts/iep-us-federal/v0.5.2/iep-domain-pack-source.v0.5.2.json"), "utf8"),
) as DomainPackSource;

const CHAIN_LABELS = [
  "Concern → testing",
  "Need → goal → service → progress",
  "Tester's suggestion → plan",
  "Steps and dates",
  "Progress over time",
  "Changes between plans",
  "Parent taking part",
];

function study(overrides: Partial<CanonicalStudy> = {}): CanonicalStudy {
  return {
    schema: CANONICAL_STUDY_SCHEMA,
    domainLabel: "",
    spineSource: "ANCHOR",
    documents: [],
    spine: [],
    outsideSpine: [],
    conflicts: [],
    timeline: [],
    gaps: [],
    ...overrides,
  };
}

describe("pack 0.5.3", () => {
  const compiled = compileDomainPack(source053);
  if (!compiled.ok) throw new Error(compiled.issues.map((issue) => issue.message).join("; "));
  const pack = domainPackToLegacyPack(source053);

  it("loads with a plain title, a holder on every document, and plain chain labels", () => {
    expect(compiled.value.identity.title).toBe("IEP review (US federal, IDEA Part B)");
    expect(compiled.value.identity.title.toLowerCase()).not.toContain("profile");
    expect(compiled.value.identity.title.toLowerCase()).not.toContain("draft");
    const documents = compiled.value.definitions.filter((definition) => definition.kind === "document");
    expect(documents.length).toBeGreaterThan(0);
    expect(
      documents.every(
        (definition) =>
          definition.kind === "document" &&
          (definition.holder === "The school" || definition.holder === "You") &&
          (definition.holderType === "THIRD_PARTY" || definition.holderType === "ASKER_OR_CLIENT"),
      ),
    ).toBe(true);
    const chains = compiled.value.definitions.filter((definition) => definition.kind === "chain");
    expect(chains.map((definition) => (definition.kind === "chain" ? definition.label : ""))).toEqual(CHAIN_LABELS);
    expect(pack.documentsUsuallyNeeded.every((row) => row.holder === "The school" || row.holder === "You")).toBe(true);
    const catalog = JSON.parse(readFileSync(join(ROOT, "packs/published/domain-pack-catalog.json"), "utf8")) as {
      editions: { version: string }[];
    };
    expect(catalog.editions.map((edition) => edition.version)).toContain("0.5.3");
    expect(catalog.editions.map((edition) => edition.version)).toContain("0.5.2");
  });

  it("parses template block arguments on 0.5.2", () => {
    const older = domainPackToLegacyPack(source052);
    const goals = older.professionalReport?.sections.find((section) => section.heading === "A closer look at the goals");
    const services = older.professionalReport?.sections.find(
      (section) => section.heading === "Did the plan include what the testers suggested?",
    );
    expect(goals?.blocks.find((block) => block.name === "spine_table")?.args).toEqual(["goals"]);
    expect(services?.blocks.find((block) => block.name === "spine_table")?.args).toEqual(["services"]);
  });

  it("lists only gap-named documents and keeps customer reasons to the question", () => {
    const named = pack.documentsUsuallyNeeded.find((row) => /progress report/i.test(row.document));
    const forbidden = [/revocation/i, /assistive technology/i, /\bIEE\b/, /enrollment/i];
    if (!named) throw new Error("progress report row");
    const checkId = named.settlesCheckIds[0] ?? pack.checks[0]!.id;
    const check = pack.checks.find((item) => item.id === checkId);
    const canonical = study({
      checklist: [{ checkId, verdict: "NOT_SHOWN", factIds: [], note: "Reader note" }],
      gaps: [
        {
          id: "G1",
          statement: named.document,
          relatedSpineIds: [],
          kind: "REQUESTABLE_DOCUMENT",
          title: named.document,
          why: "Because the file is missing.",
          holder: "client",
          holderType: "ASKER_OR_CLIENT",
          when: null,
          basisType: "USUALLY_EXPECTED",
          relatedFactIds: [],
        },
      ],
    });
    const customer = customerDocumentRequestGaps(canonical, pack, "A school office");
    expect(customer.map((row) => row.title)).toEqual([named.document]);
    expect(customer[0]?.holder).toBe("The school");
    for (const pattern of forbidden) {
      expect(customer.some((row) => pattern.test(row.title))).toBe(false);
    }
    if (check?.question) {
      expect(customer[0]?.why).toContain(check.question);
      expect(customer[0]?.why).not.toContain(check.check);
      expect(customer[0]?.why).not.toContain(check.evidence);
      expect(customer[0]?.why).not.toContain(check.authority);
    }
    const professional = customerDocumentRequestGaps(canonical, pack, null, "professional");
    expect(professional[0]?.why.startsWith("• ")).toBe(true);
    const useful = otherUsefulPackRecords(canonical, pack, new Set([named.document]));
    expect(useful.every((row) => row.label !== named.document)).toBe(true);
    expect(useful.every((row) => row.plainLabel.length > 0 || row.label.length > 0)).toBe(true);
  });

  it("builds a professional checklist, a named missing chain link, and at most 10 questions", () => {
    const shown = pack.checks[0]!;
    const hidden = pack.checks[1]!;
    const skipped = pack.checks[2]!;
    const facts = new Map<string, WriteFactRecord>([
      [
        "F1",
        {
          id: "F1",
          sourceDocumentId: "d1",
          pageNumber: 1,
          quote: "q",
          valueAsWritten: "READING_CONCERN_CODE",
          subject: "Reading",
          attribute: "code",
        },
      ],
      [
        "F2",
        {
          id: "F2",
          sourceDocumentId: "d1",
          pageNumber: 1,
          quote: "q",
          valueAsWritten: "2024-11-12",
          subject: "Date",
          attribute: "date",
        },
      ],
    ]);
    const rows = buildChecklistRows(
      study({
        checklist: [
          { checkId: shown.id, verdict: "SHOWN", factIds: ["F1", "F2"], note: "Shown in the file." },
          { checkId: hidden.id, verdict: "NOT_SHOWN", factIds: [], note: "Not in the file." },
          { checkId: skipped.id, verdict: "NOT_APPLICABLE", factIds: [], note: "" },
        ],
      }),
      pack,
      facts,
      "professional",
    );
    expect(rows[0]?.label).toBe(hidden.check);
    expect(rows[0]?.statement).toBe("Not in the file.");
    expect(rows[1]?.authority).toBe(shown.authority);
    expect(rows[1]?.values.map((value) => value.valueAsWritten)).toEqual(["READING_CONCERN_CODE", "Nov 12, 2024"]);
    const group = rows.find((row) => row.kind === "not-applicable-group");
    expect(group?.label).toBe("1 check does not apply to this case");
    expect(group?.statement).toContain(skipped.check);
    const chain = pack.chains[0]!;
    const chainRows = assemblePackReportSections({
      pack,
      audience: "professional",
      study: study({
        chains: [
          {
            chainId: chain.id,
            rows: [{ label: "First row", links: [{ missing: true }] }],
          },
        ],
        professionalQuestionOrder: pack.checks.slice(0, 12).map((check) => check.id),
        checklist: pack.checks.slice(0, 12).map((check) => ({ checkId: check.id, verdict: "NOT_SHOWN" as const, factIds: [], note: "" })),
      }),
      facts: [],
      writeSections: [],
      prebuilt: new Map(),
      context: { pack, reportAudience: "professional" },
    });
    const chainBlock = chainRows.sections.flatMap((section) => section.blocks).find((block) => block.name === "chains");
    expect(chainBlock?.rows[0]?.label).toContain(chain.label);
    expect(chainBlock?.rows[0]?.missing?.[0]).toBe(chain.links[0]);
    expect(chainBlock?.rows[0]?.statement).toContain(`missing: ${chain.links[0]}`);
    const questions = chainRows.sections.flatMap((section) => section.blocks).find((block) => block.name === "questions");
    expect((questions?.rows.length ?? 0) <= PROFESSIONAL_QUESTION_CAP).toBe(true);
    expect(questions?.rows[0]?.statement).toBe(pack.checks.find((check) => check.id === questions?.rows[0]?.id)?.check);
  });

  it("cuts customer missing notes on a sentence and drops extra document-request sentences", () => {
    const persona = pack.personas.find((item) => item.audience === "customer");
    const question = persona?.lookingFor[0];
    if (!question) throw new Error("question");
    const missing = "The file never shows the form. The second sentence should stay if it fits. The third sentence is extra and should be cut away from the card.";
    const rows = buildUnansweredRows(
      study({
        personaCoverage: [
          { audience: "customer", questionId: question.id, status: "PARTLY", factIds: [], checkIds: [], missing },
          { audience: "customer", questionId: persona!.lookingFor[1]?.id ?? question.id, status: "ANSWERABLE", factIds: [], checkIds: [], missing: "no" },
        ],
      }),
      pack,
      "customer",
      new Map(),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("Partly answered");
    expect(rows[0]?.kind?.endsWith(".")).toBe(true);
    expect(rows[0]?.kind).not.toContain("…");
    const gapsSection = pack.professionalReport?.sections.find((section) => section.blocks.some((block) => block.name === "gaps"));
    if (!gapsSection) throw new Error("gaps section");
    gapsSection.builtFromRaw = `narrative: name each record. ${gapsSection.builtFromRaw}`;
    const heading = gapsSection.heading;
    const assembled = assemblePackReportSections({
      pack,
      audience: "professional",
      study: study({ documents: [{ sourceDocumentId: "d1", role: "ANCHOR", typeInPlainWords: "Plan", date: null, version: null, chainPosition: 1 }] }),
      facts: [],
      writeSections: [
        {
          heading,
          paragraphs: [
            {
              sentences: [
                { text: "One.", factIds: ["F1"] },
                { text: "Two.", factIds: ["F1"] },
                { text: "Three.", factIds: ["F1"] },
              ],
            },
          ],
        },
      ],
      prebuilt: new Map(),
      context: { pack, reportAudience: "professional" },
    });
    const section = assembled.sections.find((item) => item.heading === heading);
    const sentences = section?.paragraphs.flatMap((paragraph) => paragraph.sentences) ?? [];
    expect(sentences.map((sentence) => sentence.text)).toEqual(["One.", "Two."]);
    expect(assembled.drops.documentRequestSentencesDropped).toBe(1);
    const empty = study();
    expect(emptySectionFallback(empty)).toContain("0 documents reviewed.");
    expect(emptySectionFallback({ ...empty, pagesOmitted: 2 })).toContain("2 pages left out.");
  });

  it("asks professional questions in the professional voice", () => {
    const order = pack.checks.slice(0, 3).map((check) => check.id);
    const rows = buildQuestionRows(
      study({
        professionalQuestionOrder: order,
        checklist: order.map((checkId) => ({ checkId, verdict: "NOT_SHOWN" as const, factIds: [], note: "" })),
      }),
      pack,
      new Map(),
      "professional",
    );
    expect(rows.map((row) => row.statement)).toEqual(order.map((id) => pack.checks.find((check) => check.id === id)?.check));
  });
});
