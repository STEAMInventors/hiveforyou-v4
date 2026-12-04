import { describe, expect, it } from "vitest";

import { judgmentBasisEvidence, judgmentStudyDate } from "./judgment-evidence";

const facts = [
  { id: "F1", quote: "The score is 40.", valueAsWritten: "40" },
  { id: "F2", quote: "The notice names the fee.", valueAsWritten: "fee" },
];

describe("judgment basis evidence", () => {
  it("sends the calculation, the rows a calculation used, the check, the chain, and the note", () => {
    const rows = Array.from({ length: 14 }, (_, index) => [`row-${index}`, "1"]);
    rows[3] = ["grade 3", "80"];
    const evidence = judgmentBasisEvidence({
      basisIds: ["calculation:C8", "referenceTable:norms", "check:T0", "chain:CH2", "note:N4"],
      labels: [
        { id: "calculation:C8", kind: "calculation", label: "Gap at the start", description: "The gap at the start" },
        { id: "referenceTable:norms", kind: "referenceTable", label: "Published norms", description: "A published table" },
        { id: "check:T0", kind: "check", label: "Is the fee written?", description: "The notice" },
        { id: "chain:CH2", kind: "chain", label: "How the case got here", description: "The path" },
        { id: "note:N4", kind: "note", label: "A note", description: "Short" },
      ],
      calculations: [
        {
          id: "calculation:C8",
          value: "8",
          unit: "points",
          inputs: [
            { role: "left", value: "40", factId: "F1" },
            { role: "row", value: "grade 3" },
          ],
        },
      ],
      computed: [{ id: "calculation:C8", op: "DIFFERENCE" }],
      rules: [{ basis: ["calculation:C8"], compute: "DIFFERENCE(calculation:C8, calculation:C9)" }],
      tables: [
        {
          id: "referenceTable:norms",
          name: "Published norms",
          source: "A published source",
          rows,
        },
      ],
      checks: [{ id: "check:T0", verdict: "NOT_SHOWN", factIds: ["F2"], note: "" }],
      chains: [{ id: "chain:CH2", label: "How the case got here", links: ["The notice", "The fee"] }],
      chainRows: [
        {
          chainId: "chain:CH2",
          rows: [{ label: "The notice", links: [{ factIds: ["F2"] }, { missing: true }] }],
        },
      ],
      notes: [{ id: "note:N4", text: "The note says to ask for the draft." }],
      facts,
    });

    expect(evidence[0]).toEqual({
      id: "calculation:C8",
      kind: "calculation",
      label: "Gap at the start",
      description: "The gap at the start",
      op: "DIFFERENCE",
      formula: "DIFFERENCE(calculation:C8, calculation:C9)",
      value: "8 points",
      unit: "points",
      inputs: [
        { role: "left", value: "40", quote: "The score is 40." },
        { role: "row", value: "grade 3", quote: "" },
      ],
    });
    expect(evidence[1]).toMatchObject({
      kind: "referenceTable",
      source: "A published source",
      rows: [["grade 3", "80"]],
    });
    expect(evidence[2]).toEqual({
      id: "check:T0",
      kind: "check",
      label: "Is the fee written?",
      verdict: "NOT_SHOWN",
      finding: "",
      facts: [{ id: "F2", quote: "The notice names the fee.", value: "fee" }],
    });
    expect(evidence[3]).toEqual({
      id: "chain:CH2",
      kind: "chain",
      label: "How the case got here",
      rows: [{ label: "The notice", links: [{ factIds: ["F2"] }, { missing: "The fee" }] }],
    });
    expect(evidence[4]).toMatchObject({ kind: "note", text: "The note says to ask for the draft." });
  });

  it("sends at most 12 table rows when no calculation names a row", () => {
    const rows = Array.from({ length: 14 }, (_, index) => [`row-${index}`]);
    const evidence = judgmentBasisEvidence({
      basisIds: ["referenceTable:norms"],
      labels: [{ id: "referenceTable:norms", kind: "referenceTable", label: "Published norms", description: "" }],
      calculations: [],
      computed: [],
      rules: [],
      tables: [{ name: "Published norms", rows }],
      checks: [],
      chains: [],
      chainRows: [],
      notes: [],
      facts: [],
    });
    expect(evidence[0]?.kind === "referenceTable" ? evidence[0].rows : []).toHaveLength(12);
  });

  it("sends the checklist note as the check finding and names a missing chain link", () => {
    const note = "The period Nov 12, 2024 to Nov 11, 2025; study date Dec 4, 2026 is past the end date.";
    const evidence = judgmentBasisEvidence({
      basisIds: ["check:T0", "chain:CH1"],
      labels: [
        { id: "check:T0", kind: "check", label: "The plan is current", description: "" },
        { id: "chain:CH1", kind: "chain", label: "Evaluation to plan", description: "" },
      ],
      calculations: [],
      computed: [],
      rules: [],
      tables: [],
      checks: [{ id: "check:T0", verdict: "NOT_SHOWN", factIds: [], note, question: "Is the plan current?" }],
      chains: [{ id: "chain:CH1", label: "Evaluation to plan", links: ["Evaluation", "Exclusionary factors"] }],
      chainRows: [{ chainId: "chain:CH1", rows: [{ label: "Eligibility", links: [{ missing: true }] }] }],
      notes: [],
      facts: [],
    });
    expect(evidence[0]).toMatchObject({ kind: "check", label: "The plan is current", finding: note, question: "Is the plan current?" });
    expect(evidence[1]).toMatchObject({ kind: "chain", rows: [{ links: [{ missing: "Evaluation" }] }] });
  });

  it("uses the canonical study date, then a stored case day-count end", () => {
    expect(judgmentStudyDate({
      studyDate: "2026-12-04",
      calculations: [],
      caseDayCounts: [],
    })).toBe("2026-12-04");
    expect(judgmentStudyDate({
      calculations: [{ id: "calculation:C10", value: "40", inputs: [{ role: "end", value: "2026-12-04" }] }],
      caseDayCounts: [{ id: "calculation:C10", inputs: "start = latest goal date; end = study date" }],
    })).toBe("2026-12-04");
    expect(judgmentStudyDate({ calculations: [], caseDayCounts: [] })).toBeUndefined();
  });
});
