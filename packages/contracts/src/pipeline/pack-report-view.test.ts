import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { CANONICAL_STUDY_SCHEMA, type CanonicalStudy } from "./canonical-study-contracts";
import { parsePackMarkdown } from "./pack-contracts";
import { assemblePackReportSections, packReportSectionHeadings } from "./pack-report-view";
import { buildStudyView } from "./study-view-contracts";

const ROOT = resolve(import.meta.dirname, "../../../..");
const FIXTURE_PACK = join(ROOT, "packages/contracts/src/testing/fixtures/widget-review-pack.md");

const loadPack = () => {
  const parsed = parsePackMarkdown(readFileSync(FIXTURE_PACK, "utf8"));
  expect(parsed.ok).toBe(true);
  if (!parsed.ok) throw new Error("fixture parse failed");
  return parsed.value;
};

const baseStudy = (): CanonicalStudy => ({
  schema: CANONICAL_STUDY_SCHEMA,
  domainLabel: "widgets",
  spineSource: "ANCHOR",
  documents: [
    {
      sourceDocumentId: "d1",
      role: "ANCHOR",
      typeInPlainWords: "Calibration worksheet",
      date: "2024-10-18",
      version: null,
      chainPosition: null,
    },
  ],
  spine: [{ id: "S1", label: "Batch tolerance", kind: "spec", status: "CURRENT", supportingFactIds: ["F1"], contradictingFactIds: [], updatingFactIds: [], missing: [] }],
  outsideSpine: [],
  conflicts: [],
  timeline: [],
  gaps: [
    {
      id: "X1",
      statement: "",
      relatedSpineIds: [],
      kind: "REQUESTABLE_DOCUMENT",
      title: "Operator sign-off sheet",
      why: "These documents don't show:\n• A dated sign-off",
      holder: "Vendor",
      holderType: "THIRD_PARTY",
      when: null,
      basisType: "USUALLY_EXPECTED",
      relatedFactIds: [],
      settlesCheckIds: ["T1"],
    },
  ],
  checklist: [
    { checkId: "T1", verdict: "NOT_SHOWN", factIds: [], note: "" },
    { checkId: "T2", verdict: "NOT_SHOWN", factIds: [], note: "" },
  ],
  chains: [
    {
      chainId: "CH1",
      rows: [{ label: "Lot start", links: [{ factIds: ["F1"] }, { missing: true }] }],
    },
  ],
  questionOrder: ["T1", "T2"],
  standingQuestions: [],
  packRef: { id: "widget-review", version: 2 },
});

describe("pack report view", () => {
  it("renders every customer template section in order with template blocks", () => {
    const pack = loadPack();
    const narrative = (pack.customerReport?.sections ?? []).map((section) => ({
      heading: section.heading,
      paragraphs: [{ sentences: [{ text: "The record shows a tolerance value.", factIds: ["F1"] }] }],
    }));
    const { view, drops } = buildStudyView(
      baseStudy(),
      { sections: narrative, blocks: [], components: [{ name: "DocumentRequestList" }] },
      [
        {
          id: "F1",
          subject: "Lot A",
          attribute: "tolerance",
          valueAsWritten: "0.02 mm",
          sourceDocumentId: "d1",
          pageNumber: 1,
          quote: "tolerance 0.02 mm WPM",
        },
      ],
      {},
      { pack, reportAudience: "customer" },
    );
    expect(view.packSections?.length).toBe(4);
    expect(drops.packSectionsOmitted).toBe(0);
    expect(packReportSectionHeadings(view.packSections ?? [])).toEqual([
      "1. The short answer",
      "2. What the vendor decided",
      "3. Questions before you accept",
      "4. Words used in these documents",
    ]);
    const questions = view.packSections?.find((section) => section.order === 3);
    expect(questions?.blocks.some((block) => block.name === "questions" && block.rows.length > 0)).toBe(true);
    expect(questions?.paragraphs).toEqual([]);
    const words = view.packSections?.find((section) => section.heading === "Words used in these documents");
    expect(words?.paragraphs).toEqual([]);
    expect(words?.blocks.some((block) => block.name === "terms" && block.rows.length > 0)).toBe(true);
    expect(view.packSections?.[0]?.paragraphs[0]?.sentences[0]?.text).toContain("tolerance value");
  });

  it("renders a narrative-only professional section with no template blocks", () => {
    const pack = loadPack();
    const proTemplate = pack.professionalReport?.sections ?? [];
    const snapshot = proTemplate.find((section) => section.heading === "Alignment");
    if (!snapshot) throw new Error("fixture pro template missing Alignment");
    const narrativeOnly = {
      ...snapshot,
      order: 98,
      heading: "Points to raise",
      blocks: [],
      builtFromRaw: "narrative: each point ties to a cited finding and a specific ask",
    };
    pack.professionalReport = {
      ...pack.professionalReport!,
      sections: [narrativeOnly],
    };
    const narrative = [
      {
        heading: "Points to raise",
        paragraphs: [
          {
            sentences: [
              {
                text: "Ask whether the evaluation timelines in the file match the notice dates.",
                factIds: ["F1"],
              },
            ],
          },
        ],
      },
    ];
    const { sections, drops } = assemblePackReportSections({
      pack,
      audience: "professional",
      study: baseStudy(),
      facts: [
        {
          id: "F1",
          subject: "Lot A",
          attribute: "notice",
          valueAsWritten: "2024-10-01",
          sourceDocumentId: "d1",
          pageNumber: 1,
          quote: "notice dated 2024-10-01",
        },
      ],
      writeSections: narrative,
      prebuilt: new Map(),
      context: { pack, reportAudience: "professional" },
    });
    expect(drops.packSectionsOmitted).toBe(0);
    expect(sections).toHaveLength(1);
    expect(sections[0]!.heading).toBe("Points to raise");
    expect(sections[0]!.blocks).toHaveLength(0);
    expect(sections[0]!.paragraphs[0]!.sentences[0]!.text).toContain("evaluation timelines");
  });

  it("leaves the counts line off an empty customer narrative and on an empty professional narrative", () => {
    const pack = loadPack();
    const study = baseStudy();
    study.checklist = [
      { checkId: "T1", verdict: "NOT_ASSESSED", factIds: [], note: "" },
      { checkId: "T2", verdict: "NOT_ASSESSED", factIds: [], note: "" },
      { checkId: "S1", verdict: "NOT_APPLICABLE", factIds: [], note: "" },
      { checkId: "S2", verdict: "NOT_APPLICABLE", factIds: [], note: "" },
    ];
    const input = {
      pack,
      study,
      facts: [],
      writeSections: [],
      prebuilt: new Map(),
    };
    const customer = assemblePackReportSections({
      ...input,
      audience: "customer",
      context: { pack, reportAudience: "customer" },
    });
    const customerText = JSON.stringify(customer.sections);
    expect(customerText).not.toContain("checks not assessed");
    expect(customerText).not.toContain("checks do not apply");
    const professional = assemblePackReportSections({
      ...input,
      audience: "professional",
      context: { pack, reportAudience: "professional" },
    });
    const professionalText = JSON.stringify(professional.sections);
    expect(professionalText).toContain("checks not assessed");
    expect(professionalText).toContain("checks do not apply");
  });

  it("drops writer sentences on a block-only section for both audiences", () => {
    const pack = loadPack();
    const facts = [
      {
        id: "F1",
        subject: "Lot A",
        attribute: "tolerance",
        valueAsWritten: "0.02 mm",
        sourceDocumentId: "d1",
        pageNumber: 1,
        quote: "tolerance 0.02 mm",
      },
    ];
    for (const audience of ["customer", "professional"] as const) {
      const heading = audience === "customer" ? "Words used in these documents" : "Checklist";
      const assembled = assemblePackReportSections({
        pack,
        audience,
        study: baseStudy(),
        facts,
        writeSections: [
          {
            heading,
            paragraphs: [
              {
                sentences: [
                  { text: "This sentence should not appear.", factIds: ["F1"] },
                  { text: "Neither should this one.", factIds: ["F1"] },
                ],
              },
            ],
          },
        ],
        prebuilt: new Map(),
        context: { pack, reportAudience: audience },
      });
      const section = assembled.sections.find((item) => item.heading === heading);
      expect(section?.paragraphs.flatMap((paragraph) => paragraph.sentences) ?? [], audience).toEqual([]);
    }
  });

  it("keeps one writer sentence before the questions and still dedupes and caps", () => {
    for (const audience of ["customer", "professional"] as const) {
      const pack = loadPack();
      const report = audience === "customer" ? pack.customerReport : pack.professionalReport;
      if (!report) throw new Error("report");
      const questions = report.sections.find((section) => section.blocks.some((block) => block.name === "questions"));
      const template = questions ?? {
        order: 1,
        heading: "Questions before you accept",
        blocks: [{ name: "questions", args: [] }],
        narrative: null,
        questionIds: [],
        builtFromRaw: "",
      };
      template.builtFromRaw = "narrative: one lead in. block questions";
      template.narrative = template.builtFromRaw;
      report.sections = [template];
      const extras = Array.from({ length: 10 }, (_, index) => ({
        id: `X${index}`,
        group: "Extra",
        check: `Professional point ${index} stays in the list`,
        evidence: "record",
        authority: "fixture",
        question: `Customer point ${index} stays in the list?`,
      }));
      pack.checks = [...pack.checks, ...extras];
      const ids = ["T1", "S1", ...extras.map((check) => check.id)];
      const study = {
        ...baseStudy(),
        questionOrder: ids,
        checklist: ids.map((checkId) => ({ checkId, verdict: "NOT_SHOWN" as const, factIds: [] as string[], note: "" })),
      };
      const lead = audience === "customer"
        ? "Which units are missing from the log?"
        : "Every serial in the manifest appears in the acceptance log?";
      const assembled = assemblePackReportSections({
        pack,
        audience,
        study,
        facts: [
          {
            id: "F1",
            subject: "Lot A",
            attribute: "log",
            valueAsWritten: "missing",
            sourceDocumentId: "d1",
            pageNumber: 1,
            quote: "missing from the log",
          },
        ],
        writeSections: [
          {
            heading: template.heading,
            paragraphs: [
              {
                sentences: [
                  { text: lead, factIds: ["F1"] },
                  { text: "A second sentence should be dropped.", factIds: ["F1"] },
                  { text: "A third sentence should be dropped.", factIds: ["F1"] },
                ],
              },
            ],
          },
        ],
        prebuilt: new Map(),
        context: { pack, reportAudience: audience },
      });
      const section = assembled.sections.find((item) => item.heading === template.heading);
      expect(section?.paragraphs.flatMap((paragraph) => paragraph.sentences).map((sentence) => sentence.text)).toEqual([lead]);
      const rows = section?.blocks.find((block) => block.name === "questions")?.rows ?? [];
      expect(rows.map((row) => row.statement)).not.toContain(lead.replace(/\?$/, ""));
      expect(rows.length).toBeLessThanOrEqual(audience === "customer" ? 6 : 9);
      expect(rows.length).toBeGreaterThan(0);
    }
  });

  it("renders a professional computed block from stored results and skips it otherwise", () => {
    const pack = loadPack();
    pack.computedValues = [{ id: "calculation:C1", label: "Counted difference", op: "difference", inputs: "", per: "" }];
    const template = pack.professionalReport?.sections[0];
    if (!template) throw new Error("fixture professional template missing");
    const section = { ...template, blocks: [{ name: "computed", args: ["C1"] }] };
    pack.professionalReport = { ...pack.professionalReport!, sections: [section] };
    pack.customerReport = { ...pack.customerReport!, sections: [section] };
    const study = baseStudy();
    study.calculations = [{
      id: "calculation:C1",
      value: "8",
      outcome: "COMPUTED",
      computedValue: "8",
      unit: "items",
      inputFactIds: ["F1"],
      inputs: [{ role: "value", value: "42", factId: "F1" }],
    }];
    const facts = [{
      id: "F1",
      subject: "Lot A",
      attribute: "count",
      valueAsWritten: "42",
      sourceDocumentId: "d1",
      pageNumber: 1,
      quote: "The count is 42.",
    }];
    const shown = assemblePackReportSections({
      pack,
      audience: "professional",
      study,
      facts,
      writeSections: [],
      prebuilt: new Map(),
      context: { pack, reportAudience: "professional" },
    });
    const block = shown.sections[0]?.blocks.find((item) => item.name === "computed");
    expect(block?.rows[0]).toMatchObject({ label: "Counted difference", statement: "8 items", status: "COMPUTED" });
    expect(block?.rows[0]?.values[0]?.sourceRef.quote).toBe("The count is 42.");
    expect(shown.drops.packBlocksSkippedNotBuilt).toBe(0);

    const empty = assemblePackReportSections({
      pack,
      audience: "professional",
      study: baseStudy(),
      facts,
      writeSections: [],
      prebuilt: new Map(),
      context: { pack, reportAudience: "professional" },
    });
    expect(empty.sections[0]?.blocks.some((item) => item.name === "computed")).toBe(false);
    expect(empty.drops.packBlocksSkippedNotBuilt).toBe(1);

    const customer = assemblePackReportSections({
      pack,
      audience: "customer",
      study,
      facts,
      writeSections: [],
      prebuilt: new Map(),
      context: { pack, reportAudience: "customer" },
    });
    expect(customer.sections.flatMap((item) => item.blocks).some((item) => item.name === "computed")).toBe(false);
    expect(customer.drops.packBlocksSkippedNotBuilt).toBe(1);
  });

  it("replaces a defined internal id, drops an unknown one, and writes short dates", () => {
    const pack = {
      ...loadPack(),
      definitionLabels: [{ id: "GOAL_READING_FLUENCY", label: "reading fluency" }],
      professionalReport: {
        title: "Review",
        voice: "",
        sections: [
          {
            order: 1,
            heading: "Findings",
            blocks: [],
            narrative: "narrative: the finding",
            questionIds: [],
            builtFromRaw: "narrative: the finding",
          },
        ],
      },
    };
    const study = { ...baseStudy(), questionOrder: ["pack-version:0.6.0"] };
    const { view } = buildStudyView(
      study,
      {
        sections: [
          {
            heading: "Findings",
            paragraphs: [
              {
                sentences: [
                  { text: "On 2024-10-18 the GOAL_READING_FLUENCY and GOAL_OTHER_THING matter.", factIds: ["F1"] },
                ],
              },
            ],
          },
        ],
        blocks: [],
        components: [],
      },
      [
        {
          id: "F1",
          subject: "Lot A",
          attribute: "goal",
          valueAsWritten: "GOAL_READING_FLUENCY",
          sourceDocumentId: "d1",
          pageNumber: 1,
          quote: "GOAL_READING_FLUENCY on 2024-10-18",
        },
      ],
      {},
      { pack, reportAudience: "professional" },
    );
    const sentence = view.packSections?.[0]?.paragraphs[0]?.sentences[0]?.text ?? "";
    expect(sentence).toBe("On Oct 18, 2024 the reading fluency and matter.");
    expect(sentence).not.toMatch(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/);
    expect(sentence).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(view.packMeta?.packEdition).toBe("0.6.0");
    const spine = view.blocks.find((block) => block.name === "spine_table");
    expect(spine?.rows.some((row) => row.values.some((value) => value.valueAsWritten === "reading fluency"))).toBe(true);
    expect(spine?.rows.some((row) => row.values.some((value) => value.valueAsWritten.includes("GOAL_")))).toBe(false);
    const documents = view.blocks.find((block) => block.name === "documents");
    expect(documents?.rows[0]?.date).toBe("2024-10-18");
  });
});
