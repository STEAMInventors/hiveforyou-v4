import { buildQuestionRows, type CanonicalStudy, type Pack, type StudyView } from "@hiveforyou/contracts";
import { describe, expect, it } from "vitest";

import { parentOverviewQuestions } from "./parent-overview-questions";

const CHECK = "The record is current: the study date falls within the record dates.";
const QUESTION = "Is this record still current?";

const study = {
  questionOrder: ["check:current"],
  checklist: [{ checkId: "check:current", verdict: "NOT_SHOWN", factIds: [], note: "" }],
} as CanonicalStudy;

const pack = {
  checks: [{ id: "check:current", check: CHECK, question: QUESTION, evidence: "", authority: "" }],
  standingQuestions: [],
} as unknown as Pack;

describe("parentOverviewQuestions", () => {
  it("shows the customer question and never the check statement", () => {
    const professional = buildQuestionRows(study, pack, new Map(), "professional").map((row) => row.statement);
    expect(professional).toContain(CHECK);

    const lines = parentOverviewQuestions({ customerView: null, study, pack });
    expect(lines).toEqual([QUESTION]);
    expect(lines.join("\n")).not.toContain(CHECK);
  });

  it("uses the customer report view when the page already loaded it", () => {
    const customerView = {
      blocks: [{ name: "questions", rows: [{ id: "q-1", statement: QUESTION, values: [] }] }],
    } as unknown as StudyView;
    const lines = parentOverviewQuestions({ customerView, study, pack });
    expect(lines).toEqual([QUESTION]);
    expect(lines.join("\n")).not.toContain(CHECK);
  });
});