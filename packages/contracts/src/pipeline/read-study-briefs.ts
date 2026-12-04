/**
 * Pack slices for the three Read-Study calls. Pure. The same reader brief serves every audience;
 * the pack text in the payload is what differs.
 */
import type { CalculationField } from "./calculation-fields";
import { PACK_STANDING_QUESTIONS_INSTRUCTION } from "./pack-canonicalize";
import type { Pack, PackAudience, PackBriefObjective } from "./pack-contracts";

export const READ_STUDY_PART_KEYS = ["case", "customer", "professional"] as const;
export type ReadStudyPartKey = (typeof READ_STUDY_PART_KEYS)[number];
export type ReadStudyAudience = PackAudience;

const CUSTOMER_OUTPUTS = ["personaCoverage", "checklist", "standingQuestions", "questionOrder", "facts"] as const;
const PROFESSIONAL_OUTPUTS = [
  "personaCoverage",
  "checklist",
  "chains",
  "standingQuestions",
  "questionOrder",
  "uploadSatisfaction",
  "facts",
] as const;

export type ReadStudyQuestionObjective = {
  description: string;
  expected: string;
  limits: string;
  checkIds: string[];
  reportSectionHeadings: string[];
};

export type ReadStudyMergeCounts = {
  personaCoverageDropped: number;
  checklistFromCustomer: number;
  standingQuestionsDropped: number;
};

function personaFor(pack: Pack, audience: PackAudience) {
  return pack.personas.find((persona) => persona.audience === audience) ?? null;
}

function objectiveForQuestion(objective: PackBriefObjective, questionId: string): ReadStudyQuestionObjective | null {
  if (!objective.questionIds.includes(questionId)) return null;
  return {
    description: objective.description,
    expected: objective.expected,
    limits: objective.limits,
    checkIds: objective.checkIds,
    reportSectionHeadings: objective.reportSectionHeadings,
  };
}

function standingFor(pack: Pack, audience: PackAudience) {
  return pack.standingQuestions
    .filter((question) =>
      audience === "customer"
        ? question.audience === "customer" || question.audience === "all"
        : question.audience === "professional",
    )
    .map((question) => ({ id: question.id, question: question.question, askWhen: question.askWhen }));
}

export function readStudyCaseBrief(pack: Pack, studyDate: string, calculationFields: readonly CalculationField[] = []) {
  return {
    studyDate,
    domain: pack.meta.title,
    packRules: pack.rules,
    documentsUsuallyNeeded: pack.documentsUsuallyNeeded.map((row) => ({
      document: row.document,
      when: row.when,
      appliesWhen: row.appliesWhen ?? "",
    })),
    terms: pack.terms,
    calculationFields: calculationFields.map((field) => ({ ...field })),
  };
}

export function readStudyReaderBrief(
  pack: Pack,
  audience: PackAudience,
  studyDate: string,
  calculationFields: readonly CalculationField[] = [],
) {
  const persona = personaFor(pack, audience);
  const report = audience === "customer" ? pack.customerReport : pack.professionalReport;
  const objectives = persona?.objectives ?? [];
  return {
    studyDate,
    audience,
    reader: {
      who: persona?.who ?? "",
      situation: persona?.situation ?? "",
      knows: persona?.knows ?? "",
      doesNotKnow: persona?.doesNotKnow ?? "",
      decisions: persona?.decisions ?? "",
      usefulWhen: persona?.usefulWhen ?? "",
      leaveOut: persona?.leaveOut ?? "",
      successTest: persona?.successTest ?? "",
    },
    questions: (persona?.lookingFor ?? []).map((question) => ({
      id: question.id,
      text: question.text,
      rationale: question.rationale ?? "",
      objectives: objectives.flatMap((objective) => {
        const match = objectiveForQuestion(objective, question.id);
        return match ? [match] : [];
      }),
    })),
    checks: pack.checks
      .filter((check) => (check.audiences ?? ["professional"]).includes(audience))
      .map((check) => ({
        id: check.id,
        check: check.check,
        evidence: check.evidence,
        authority: check.authority,
        question: check.question,
      })),
    standingQuestions: standingFor(pack, audience),
    standingQuestionsInstruction: PACK_STANDING_QUESTIONS_INSTRUCTION,
    chains: audience === "professional" ? pack.chains : [],
    documentsUsuallyNeeded:
      audience === "professional" ? pack.documentsUsuallyNeeded.map((row) => row.document) : [],
    report: report
      ? {
          title: report.title,
          ...(typeof report.readingGrade === "number" ? { readingGrade: report.readingGrade } : {}),
          sections: report.sections.map((section) => ({
            heading: section.heading,
            narrative: section.narrative,
            questionIds: section.questionIds,
          })),
        }
      : { title: "", sections: [] },
    terms: pack.terms,
    packRules: pack.rules,
    calculationFields: calculationFields.map((field) => ({ ...field })),
    outputs: audience === "customer" ? [...CUSTOMER_OUTPUTS] : [...PROFESSIONAL_OUTPUTS],
  };
}

function records(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Record<string, unknown> => !!item && typeof item === "object" && !Array.isArray(item));
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function mergeReadStudyReaderOutputs(
  answers: { customer: Record<string, unknown> | null; professional: Record<string, unknown> | null },
  pack: Pack,
): { raw: Record<string, unknown>; counts: ReadStudyMergeCounts } {
  const counts: ReadStudyMergeCounts = {
    personaCoverageDropped: 0,
    checklistFromCustomer: 0,
    standingQuestionsDropped: 0,
  };
  const personaCoverage: Record<string, unknown>[] = [];
  for (const row of records(answers.customer?.personaCoverage)) {
    if (text(row.audience).toLowerCase() === "customer") personaCoverage.push(row);
    else counts.personaCoverageDropped += 1;
  }
  for (const row of records(answers.professional?.personaCoverage)) {
    if (text(row.audience).toLowerCase() === "professional") personaCoverage.push(row);
    else counts.personaCoverageDropped += 1;
  }

  const checklist: Record<string, unknown>[] = [];
  const seenChecks = new Set<string>();
  for (const row of records(answers.professional?.checklist)) {
    const checkId = text(row.checkId);
    if (checkId === "" || seenChecks.has(checkId)) continue;
    seenChecks.add(checkId);
    checklist.push(row);
  }
  for (const row of records(answers.customer?.checklist)) {
    const checkId = text(row.checkId);
    if (checkId === "" || seenChecks.has(checkId)) continue;
    seenChecks.add(checkId);
    checklist.push(row);
    counts.checklistFromCustomer += 1;
  }

  const standingAudience = new Map(pack.standingQuestions.map((question) => [question.id, question.audience]));
  const standingQuestions: Record<string, unknown>[] = [];
  const takeStanding = (
    source: Record<string, unknown> | null,
    matches: (audience: string) => boolean,
  ) => {
    for (const row of records(source?.standingQuestions)) {
      const audience = standingAudience.get(text(row.id));
      if (audience === undefined || !matches(audience)) {
        counts.standingQuestionsDropped += 1;
        continue;
      }
      standingQuestions.push(row);
    }
  };
  takeStanding(answers.customer, (audience) => audience === "customer" || audience === "all");
  takeStanding(answers.professional, (audience) => audience === "professional");

  return {
    raw: {
      personaCoverage,
      checklist,
      chains: Array.isArray(answers.professional?.chains) ? answers.professional.chains : [],
      uploadSatisfaction: Array.isArray(answers.professional?.uploadSatisfaction)
        ? answers.professional.uploadSatisfaction
        : [],
      questionOrder: Array.isArray(answers.customer?.questionOrder) ? answers.customer.questionOrder : [],
      professionalQuestionOrder: Array.isArray(answers.professional?.questionOrder) ? answers.professional.questionOrder : [],
      standingQuestions,
    },
    counts,
  };
}
