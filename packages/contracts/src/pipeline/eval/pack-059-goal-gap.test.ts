import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { calculationFieldList } from "../calculation-fields";
import { compileDomainPack } from "../domain-pack-compiler";
import {
  evaluateDomainRules,
  VERIFIED_CASE_FACTS_SCHEMA,
  type DomainRuleResult,
  type VerifiedCaseFacts,
  type VerifiedFact,
  type VerifiedScalar,
} from "../domain-pack-rules";
import { calculationFieldBindings, type DomainPackSource } from "../domain-pack-source";
import { judgmentRuleOutcome } from "../judgment-guard";

const ROOT = join(import.meta.dirname, "../../../../../");
const PAGES = join(ROOT, "eval/corpora/special-ed-l001/reader-pages");
const source = JSON.parse(
  readFileSync(join(ROOT, "packs/drafts/iep-us-federal/v0.5.9/iep-domain-pack-source.v0.5.9.json"), "utf8"),
) as DomainPackSource;
const compiled = compileDomainPack(source);
if (!compiled.ok) throw new Error(compiled.issues.map((issue) => issue.message).join("; "));
const pack = compiled.value;

const QUOTES = {
  grade: "Grade:\n2",
  baseline: "reading fluency baseline of 42 WCPM",
  baselineDated: "The academic evaluation dated 2024-10-18 documents a reading fluency baseline of 42 WCPM",
  target: "Target:\n75 WCPM",
  goalDate: "Target Date:\n2025-11-11",
} as const;

function page(name: string): string {
  return readFileSync(join(PAGES, name), "utf8").replace(/\r\n/g, "\n");
}

function scalar(value: string, valueType: VerifiedScalar["valueType"]): VerifiedScalar {
  if (valueType === "NUMBER") return { valueType: "NUMBER", value };
  if (valueType === "DATE") return { valueType: "DATE", value };
  return { valueType: "TEXT", value };
}

function fact(id: string, entityId: string, instanceId: string, fieldId: string, value: string, valueType: VerifiedScalar["valueType"], documentId: string): VerifiedFact {
  return {
    id,
    status: "VERIFIED",
    entityId,
    instanceId,
    fieldId,
    value: scalar(value, valueType),
    sourceRefs: [{ documentId, page: "1" }],
  };
}

function evidence(facts: VerifiedFact[]): VerifiedCaseFacts {
  return { schema: VERIFIED_CASE_FACTS_SCHEMA, coverage: "COMPLETE", facts, documents: [], relationships: [], conflicts: [] };
}

function result(facts: VerifiedFact[], ruleId: string): DomainRuleResult {
  const evaluation = evaluateDomainRules(pack, evidence(facts));
  if (!evaluation.ok) throw new Error(JSON.stringify(evaluation.issues));
  const found = evaluation.results.filter((row) => row.ruleId === ruleId);
  expect(found).toHaveLength(1);
  return found[0];
}

const goalValue = [
  fact("F-baseline", "entity:annual-goal", "goal", "baselineValue", "42", "NUMBER", "08_initial_iep.pdf"),
  fact("F-target", "entity:annual-goal", "goal", "targetValue", "75", "NUMBER", "08_initial_iep.pdf"),
];

function dated(
  grade: string,
  overrides: Partial<{ baseline: string; target: string; baselineDate: string; goalDate: string }> = {},
): VerifiedFact[] {
  return [
    fact("F-baseline", "entity:annual-goal", "goal", "baselineValue", overrides.baseline ?? "42", "NUMBER", "08_initial_iep.pdf"),
    fact("F-target", "entity:annual-goal", "goal", "targetValue", overrides.target ?? "75", "NUMBER", "08_initial_iep.pdf"),
    fact("F-baseline-date", "entity:annual-goal", "goal", "baselineDate", overrides.baselineDate ?? "2024-10-18", "DATE", "08_initial_iep.pdf"),
    fact("F-goal-date", "entity:annual-goal", "goal", "goalDate", overrides.goalDate ?? "2025-11-11", "DATE", "08_initial_iep.pdf"),
    fact("F-grade", "entity:student", "student", "gradeAsWritten", grade, "TEXT", "08_initial_iep.pdf"),
  ];
}

function trend(c8: string, c9: string): { value: number; label: string } | null {
  const rule = source.definitions.find((row) => row.id === "judgmentRule:gap-trend");
  if (rule?.kind !== "judgmentRule") throw new Error("missing rule");
  return judgmentRuleOutcome(rule, new Map([["calculation:C8", c8], ["calculation:C9", c9]]));
}

describe("Maya goal gap on pack 0.5.9", () => {
  it("builds the calculation field list from the compiled pack", () => {
    const listed = calculationFieldList(pack);
    const tags = new Set(listed.map((row) => row.tag));
    for (const id of ["calculation:C8", "calculation:C9"]) {
      const definition = pack.definitions.find((row) => row.id === id);
      if (definition?.kind !== "calculation") throw new Error(id);
      for (const binding of calculationFieldBindings(definition.bindings)) {
        expect(tags.has(`${binding.entityId}.${binding.fieldId}`)).toBe(true);
      }
    }
    for (const row of listed) {
      expect(["NUMBER", "DATE", "TEXT"]).toContain(row.valueType);
      expect(typeof row.caseSingleton).toBe("boolean");
      expect(row.tag).toContain(".");
      expect(row.label.length).toBeGreaterThan(0);
    }
  });

  it("uses the quotes the L001 documents and the accepted field map hold", () => {
    const iep1 = page("08_initial_iep.p1.txt");
    const iep2 = page("08_initial_iep.p2.txt");
    expect(iep1).toContain(QUOTES.grade);
    expect(iep1).toContain(QUOTES.baseline);
    expect(iep1).toContain(QUOTES.baselineDated);
    expect(iep2).toContain(QUOTES.target);
    expect(iep2).toContain(QUOTES.goalDate);
    expect(page("05_academic_evaluation.p1.txt")).toContain("This academic evaluation was completed on 2024-10-18");
  });

  it("leaves both gaps empty when the accepted map has the numbers but not the grade or the dates", () => {
    for (const id of ["calculation:C8", "calculation:C9"]) {
      const row = result(goalValue, id);
      expect(row.outcome).not.toBe("COMPUTED");
      expect(row.computedValue).toBeUndefined();
      expect(row.reasonCodes).toContain("FIELD_MISSING");
    }
  });

  it("computes both gaps from the written grade and the fall dates on those pages", () => {
    for (const grade of ["2", "Grade:\n2", "Grade 2", "2nd grade"]) {
      expect(result(dated(grade), "calculation:C8")).toMatchObject({ outcome: "COMPUTED", computedValue: "8" });
      expect(result(dated(grade), "calculation:C9")).toMatchObject({ outcome: "COMPUTED", computedValue: "8" });
    }
    const maya8 = result(dated("2"), "calculation:C8").computedValue;
    const maya9 = result(dated("2"), "calculation:C9").computedValue;
    expect(maya8).toBe("8");
    expect(maya9).toBe("8");
    expect(trend(maya8 ?? "", maya9 ?? "")).toEqual({ value: 0, label: "keeps" });
    const noGoalDate = dated("2").filter((item) => item.fieldId !== "goalDate");
    expect(result(noGoalDate, "calculation:C8").computedValue).toBe("8");
    expect(result(noGoalDate, "calculation:C9").computedValue).toBeUndefined();
    const noBaselineDate = dated("2").filter((item) => item.fieldId !== "baselineDate");
    expect(result(noBaselineDate, "calculation:C9").computedValue).toBeUndefined();
    const firstFall = dated("1");
    expect(result(firstFall, "calculation:C8").reasonCodes).toContain("REFERENCE_UNAVAILABLE");
    expect(result(firstFall, "calculation:C8").computedValue).toBeUndefined();
  });

  it("does not advance the grade from fall to the spring before the next school-year start", () => {
    const facts = dated("2", { goalDate: "2025-04-15" });
    expect(result(facts, "calculation:C8")).toMatchObject({ outcome: "COMPUTED", computedValue: "8" });
    expect(result(facts, "calculation:C9")).toMatchObject({ outcome: "COMPUTED", computedValue: "25" });
  });

  it("advances a spring grade 2 to grade 3 by the following fall", () => {
    const facts = dated("2", { baselineDate: "2025-04-15", goalDate: "2025-10-15" });
    expect(result(facts, "calculation:C8")).toMatchObject({ outcome: "COMPUTED", computedValue: "58" });
    expect(result(facts, "calculation:C9")).toMatchObject({ outcome: "COMPUTED", computedValue: "8" });
  });

  it("stays empty when the goal date falls in grade 7", () => {
    const facts = dated("6");
    expect(result(facts, "calculation:C8")).toMatchObject({ outcome: "COMPUTED", computedValue: "90" });
    const goal = result(facts, "calculation:C9");
    expect(goal.computedValue).toBeUndefined();
    expect(goal.reasonCodes).toContain("REFERENCE_UNAVAILABLE");
  });

  it("labels a smaller gap closes and a larger gap widens", () => {
    const closing = dated("2", { baseline: "30", target: "90", goalDate: "2025-04-15" });
    const closes8 = result(closing, "calculation:C8").computedValue;
    const closes9 = result(closing, "calculation:C9").computedValue;
    expect(closes8).toBe("20");
    expect(closes9).toBe("10");
    expect(trend(closes8 ?? "", closes9 ?? "")).toEqual({ value: -10, label: "closes" });

    const widening = dated("2", { baseline: "30", target: "40", goalDate: "2025-04-15" });
    const widens8 = result(widening, "calculation:C8").computedValue;
    const widens9 = result(widening, "calculation:C9").computedValue;
    expect(widens8).toBe("20");
    expect(widens9).toBe("60");
    expect(trend(widens8 ?? "", widens9 ?? "")).toEqual({ value: 40, label: "widens" });
  });
});
