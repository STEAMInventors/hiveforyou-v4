import {
  buildQuestionRows,
  capSectionQuestions,
  CUSTOMER_QUESTION_CAP,
  type CanonicalStudy,
  type Pack,
  type StudyView,
} from "@hiveforyou/contracts";

import { parentQuestionLines } from "./parent-overview";

/** Customer questions for the parent Overview. A check statement is never shown in their place. */
export function parentOverviewQuestions(input: {
  customerView: StudyView | null;
  study: CanonicalStudy | null;
  pack: Pack | null;
}): string[] {
  const checks = input.pack?.checks.map((check) => check.check) ?? [];
  if (input.customerView) {
    const rows = input.customerView.blocks.find((block) => block.name === "questions")?.rows ?? [];
    const lines = parentQuestionLines(rows, checks);
    if (lines.length > 0) return lines;
  }
  if (!input.study || !input.pack) return [];
  const built = buildQuestionRows(input.study, input.pack, new Map(), "customer", { cap: false });
  return parentQuestionLines(capSectionQuestions(built, [], CUSTOMER_QUESTION_CAP), checks);
}
