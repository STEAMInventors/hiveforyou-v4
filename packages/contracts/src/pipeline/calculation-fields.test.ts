import { describe, expect, it } from "vitest";

import { CANONICAL_STUDY_SCHEMA, parseCanonicalStudy } from "./canonical-study-contracts";
import { reviewCalculationTags, type CalculationField } from "./calculation-fields";
import type { DocExtraction, ExtractionFact } from "./extraction-contracts";

const FIELDS: CalculationField[] = [
  { tag: "entity:lot.count", label: "count", valueType: "NUMBER", caseSingleton: false },
  { tag: "entity:lot.when", label: "when", valueType: "DATE", caseSingleton: false },
  { tag: "entity:lot.name", label: "name", valueType: "TEXT", caseSingleton: true },
];

function fact(id: string, written: string, quote: string): ExtractionFact {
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

function extraction(documentId: string, facts: ExtractionFact[]): DocExtraction {
  return {
    schema: "hive.doc-extraction/1",
    documentId,
    fileName: `${documentId}.txt`,
    pageRange: null,
    document: {
      titleAsPrinted: "Record",
      documentType: "record",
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

describe("calculation field tags", () => {
  it("drops a wrong tag, a date that is not a date, and a value the quote does not contain", () => {
    const rows = [
      fact("F-count", "42", "The count is 42."),
      fact("F-wrong", "42", "The count is 42."),
      fact("F-date", "tomorrow", "Due tomorrow."),
      fact("F-bad-date", "2024-13-40", "Dated 2024-13-40."),
      fact("F-missing", "9", "No digits here."),
    ];
    const source = extraction("doc-1", rows);
    const reviewed = reviewCalculationTags({
      fields: FIELDS,
      proposals: [
        { id: "F-count", field: "entity:lot.count", instance: "one" },
        { id: "F-wrong", field: "entity:lot.missing" },
        { id: "F-date", field: "entity:lot.when" },
        { id: "F-bad-date", field: "entity:lot.when" },
        { id: "F-missing", field: "entity:lot.count" },
      ],
      extractions: [source],
      documents: [{ sourceDocumentId: "doc-1", role: "ANCHOR", date: "2024-01-02" }],
    });
    expect(reviewed.accepted.map((item) => item.factId)).toEqual(["F-count"]);
    expect(reviewed.accepted[0]).toMatchObject({ value: "42", instanceId: "one" });
    expect(source.facts).toEqual(rows);
  });

  it("keeps the anchor value when two documents disagree and records the conflict", () => {
    const reviewed = reviewCalculationTags({
      fields: FIELDS,
      proposals: [
        { id: "F-early", field: "entity:lot.count", instance: "one" },
        { id: "F-anchor", field: "entity:lot.count", instance: "one" },
      ],
      extractions: [
        extraction("doc-later", [fact("F-early", "10", "The count is 10.")]),
        extraction("doc-anchor", [fact("F-anchor", "42", "The count is 42.")]),
      ],
      documents: [
        { sourceDocumentId: "doc-later", role: "OTHER", date: "2025-01-02" },
        { sourceDocumentId: "doc-anchor", role: "ANCHOR", date: "2024-01-02" },
      ],
    });
    expect(reviewed.accepted.map((item) => item.factId)).toEqual(["F-anchor"]);
    expect(reviewed.conflicts).toEqual([{ factIds: ["F-anchor", "F-early"] }]);
  });

  it("keeps calculation rows and the summary when a study is parsed again", () => {
    const parsed = parseCanonicalStudy({
      schema: CANONICAL_STUDY_SCHEMA,
      calculations: [
        {
          id: "calculation:A",
          value: "3",
          outcome: "COMPUTED",
          computedValue: "3",
          instance: "one",
          inputFactIds: ["F1"],
          inputs: [{ role: "value", value: "3", factId: "F1" }],
        },
        {
          id: "calculation:B",
          value: "",
          outcome: "NOT_EVALUATED",
          missingInputs: ["entity:lot.count"],
        },
      ],
      calculationSummary: {
        executable: 2,
        computed: 1,
        notEstablished: 1,
        missingInputsById: { "calculation:B": ["entity:lot.count"] },
      },
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.calculations).toEqual([
      {
        id: "calculation:A",
        value: "3",
        outcome: "COMPUTED",
        computedValue: "3",
        instance: "one",
        inputFactIds: ["F1"],
        inputs: [{ role: "value", value: "3", factId: "F1" }],
      },
      {
        id: "calculation:B",
        value: "",
        outcome: "NOT_EVALUATED",
        missingInputs: ["entity:lot.count"],
      },
    ]);
    expect(parsed.value.calculationSummary).toEqual({
      executable: 2,
      computed: 1,
      notEstablished: 1,
      missingInputsById: { "calculation:B": ["entity:lot.count"] },
    });
  });
});
