import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { compileDomainPack } from "../domain-pack-compiler";
import { prepareInvestigationStudy } from "../investigation-study-engine";
import type { DomainPackSource, PackDefinition } from "../domain-pack-source";

const ROOT = join(import.meta.dirname, "../../../../../");
const EDITION = join(ROOT, "packs/drafts/iep-us-federal/v0.5.9");
const N10 = "Rank open items in this order. 1) A need the testing found that has no goal or service. 2) The plan's dates have passed. 3) A service or method the evaluator recommended that the plan does not name. 4) How much service, how often or where is not written. 5) A notice, consent or rights paper is not in the file. 6) Other missing papers or details.";
const WHATS_MISSING = " For the single most important item, add one judgment sentence that names it as the most important and gives the reason from note:N10's order (for example, that it is a need with no goal). Do not claim consequences the facts and basis don't state.";
const SHORT_ANSWER = " The judgment sentence and paragraph 2 must not make the same point; if the judgment names the biggest gap, paragraph 2 covers the next most important items instead.";
const BASIS = [
  ["customer", "section:the-short-answer"],
  ["customer", "section:whats-missing"],
  ["professional", "section:bottom-line"],
  ["professional", "section:points-to-raise"],
] as const;

function load(version: string): DomainPackSource {
  return JSON.parse(
    readFileSync(join(ROOT, `packs/drafts/iep-us-federal/v${version}/iep-domain-pack-source.v${version}.json`), "utf8"),
  ) as DomainPackSource;
}

function loadArtifact(name: string): unknown {
  return JSON.parse(readFileSync(join(EDITION, name), "utf8")) as unknown;
}

function report(source: DomainPackSource, audience: "customer" | "professional") {
  const found = source.definitions.find((row) => row.kind === "report" && row.audience === audience);
  if (found?.kind !== "report") throw new Error(audience);
  return found;
}

function section(source: DomainPackSource, audience: "customer" | "professional", id: string) {
  const found = report(source, audience).sections.find((row) => row.id === id);
  if (!found) throw new Error(id);
  return found;
}

describe("pack 0.5.9", () => {
  const previous = load("0.5.8");
  const source = load("0.5.9");
  const compiled = compileDomainPack(source);
  if (!compiled.ok) throw new Error(compiled.issues.map((issue) => `${issue.path} ${issue.code} ${issue.message}`).join("; "));

  it("loads, is in the catalog, and is traced", () => {
    expect(compiled.value.identity.version).toBe("0.5.9");
    const catalog = JSON.parse(readFileSync(join(ROOT, "packs/published/domain-pack-catalog.json"), "utf8")) as {
      editions: { version: string; directory: string; publication: string; approval: string }[];
    };
    expect(catalog.editions.map((edition) => `${edition.version} ${edition.directory}`)).toContain("0.5.9 drafts/iep-us-federal/v0.5.9");
    expect(catalog.editions.find((edition) => edition.version === "0.5.9")).toMatchObject({
      publication: "PUBLISHED",
      approval: "APPROVED",
    });
    const nextConfig = readFileSync(join(ROOT, "apps/web/next.config.ts"), "utf8");
    expect(nextConfig).toContain("packs/drafts/*/v*/**/*");
    const prepared = prepareInvestigationStudy({
      packSource: source,
      artifacts: {
        ontology: loadArtifact("iep-domain-ontology-spec.json"),
        authorityRegister: loadArtifact("iep-domain-authority-register.json"),
        conflictPatterns: loadArtifact("iep-domain-conflict-patterns.v1.json"),
        stateOverlays: loadArtifact("iep-domain-state-overlays.v1.json"),
        factClasses: loadArtifact("iep-domain-fact-classes.v1.json"),
        workflowCoverage: loadArtifact("iep-domain-workflow-coverage.v1.json"),
        unsupportedOperators: loadArtifact("iep-domain-unsupported-operators.v1.json"),
      },
    });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(prepared.prepared.plan.pack.version).toBe("0.5.9");
    for (const id of ["calculation:C8", "calculation:C9"]) {
      expect(prepared.prepared.plan.tasks.find((task) => task.definitionId === id)).toMatchObject({
        taskKind: "COMPUTE_CALCULATION",
        joinGate: "PASSED",
        join: null,
        dp2Eligible: true,
        subjectEntityId: "entity:annual-goal",
      });
    }
  });

  it("adds note N10, the four bases, and the two template sentences, and leaves everything else equal to 0.5.8", () => {
    const note = source.definitions.find((row) => row.id === "note:N10");
    expect(note).toMatchObject({ kind: "note", label: "How to rank open items", text: N10, showWhen: "always" });
    for (const [audience, id] of BASIS) {
      expect(section(source, audience, id).judgmentBasis?.at(-1)).toBe("note:N10");
      expect(section(source, audience, id).judgmentBasis).toEqual([...(section(previous, audience, id).judgmentBasis ?? []), "note:N10"]);
    }
    expect(section(source, "customer", "section:whats-missing").templateDescription).toBe(
      section(previous, "customer", "section:whats-missing").templateDescription?.replace(
        " For the single most important item only, add one judgment sentence saying why it matters most.",
        WHATS_MISSING,
      ),
    );
    expect(section(source, "customer", "section:the-short-answer").templateDescription).toBe(
      (section(previous, "customer", "section:the-short-answer").templateDescription ?? "") + SHORT_ANSWER,
    );
    const gap = (edition: DomainPackSource, id: string) => edition.definitions.find((row) => row.id === id);
    expect(gap(source, "calculation:C8")).toMatchObject({
      state: "EXECUTABLE",
      operator: "REFERENCE_GAP",
      legacyInputs: expect.stringContaining("positive means below the typical reader"),
      bindings: [
        { role: "value", entityId: "entity:annual-goal", fieldId: "baselineValue" },
        { role: "row", entityId: "entity:student", fieldId: "gradeAsWritten", caseSingleton: true },
        { role: "column", entityId: "entity:annual-goal", fieldId: "baselineDate" },
        { role: "table", referenceTableId: "referenceTable:oral-reading-fluency-norms" },
      ],
    });
    expect(gap(source, "calculation:C9")).toMatchObject({
      state: "EXECUTABLE",
      operator: "REFERENCE_GAP",
      schoolYearStart: "08-01",
      legacyInputs: expect.stringContaining("positive means below the typical reader"),
      bindings: [
        { role: "value", entityId: "entity:annual-goal", fieldId: "targetValue" },
        { role: "row", entityId: "entity:student", fieldId: "gradeAsWritten", caseSingleton: true },
        { role: "from", entityId: "entity:annual-goal", fieldId: "baselineDate" },
        { role: "column", entityId: "entity:annual-goal", fieldId: "goalDate" },
        { role: "table", referenceTableId: "referenceTable:oral-reading-fluency-norms" },
      ],
    });

    const restored: DomainPackSource = structuredClone(source);
    restored.identity = { ...restored.identity, version: previous.identity.version, description: previous.identity.description };
    restored.definitions = restored.definitions
      .filter((row) => row.id !== "note:N10")
      .map((row) => {
        if (row.id === "calculation:C8" || row.id === "calculation:C9") {
          return previous.definitions.find((item) => item.id === row.id) as PackDefinition;
        }
        if (row.kind !== "report") return row;
        const prior = previous.definitions.find((item) => item.id === row.id);
        if (prior?.kind !== "report") return row;
        return {
          ...row,
          sections: row.sections.map((item) => {
            if (!BASIS.some(([, id]) => id === item.id)) return item;
            return prior.sections.find((section) => section.id === item.id) ?? item;
          }),
        };
      });
    expect(restored).toEqual(previous);
  });
});
