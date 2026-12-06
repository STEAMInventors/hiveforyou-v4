import { describe, expect, it } from "vitest";

import { judgmentBasisEvidence } from "../packages/contracts/src/pipeline/judgment-evidence";
import { matchingWrongUnits } from "../packages/contracts/src/pipeline/writer-voice";

describe("V7-3b judgment evidence", () => {
  it("returns the checklist note as the check finding", () => {
    const note = "IEP period Nov 12, 2024 to Nov 11, 2025; study date Dec 4, 2026 is past the end date.";
    const evidence = judgmentBasisEvidence({
      basisIds: ["check:T0"],
      labels: [{ id: "check:T0", kind: "check", label: "The plan is current", description: "" }],
      calculations: [],
      computed: [],
      rules: [],
      tables: [],
      checks: [{ id: "check:T0", verdict: "NOT_SHOWN", factIds: [], note, question: "Is the plan current?" }],
      chains: [],
      chainRows: [],
      notes: [],
      facts: [],
    });
    expect(evidence[0]).toMatchObject({ kind: "check", finding: note, question: "Is the plan current?" });
  });

  it("flags a gap stated in percentile points and leaves words correct per minute alone", () => {
    const constraint = {
      label: "Gap to typical reader at baseline",
      value: "8",
      unit: "words correct per minute",
      wrongUnits: ["percentile", "percent", "%"],
    };
    expect(matchingWrongUnits("Maya was 8 percentile points below the 50th-percentile benchmark", [constraint])).toEqual([constraint]);
    expect(matchingWrongUnits("Maya was 8 words correct per minute below the 50th-percentile reader", [constraint])).toEqual([]);
  });
});
