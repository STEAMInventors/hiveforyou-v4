import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { CANONICAL_STUDY_SCHEMA, type CanonicalStudy } from "../canonical-study-contracts";
import { compileDomainPack } from "../domain-pack-compiler";
import { compileEffectiveDomainPack } from "../effective-domain-pack";
import { domainPackToLegacyPack } from "../domain-pack-legacy-adapter";
import type { DomainPackSource } from "../domain-pack-source";
import { dropInvalidJudgments } from "../judgment-guard";
import { judgmentBasisEvidence } from "../judgment-evidence";
import { buildOpenIssues, presentRequestSignals, reorderIssueSections } from "../open-issues";
import { assemblePackReportSections } from "../pack-report-view";
import { sectionTemplateText } from "../pack-write";

const ROOT = join(import.meta.dirname, "../../../../../");
const CHANGED = new Set(["note:N10", "report:professional", "report:customer"]);
const ADDED = new Set(["ranking:open-issues", "signal:unsigned-plan"]);

const N10 =
  "Rank open items in this order. 1) A need the testing found that has no goal or service. 2) The plan's dates have passed. 3) A service or method the evaluator recommended that the plan does not name. 4) How much service, how often or where is not written. 5) A consent, notice or rights paper, or the record behind the eligibility decision, is not in the file. 6) Other missing papers or details.";
const BOTTOM =
  "narrative, using the issue menu. If signal:unsigned-plan is in signals, the first item says that the plan in the file is dated with its written date, that its dates ended on the written end date, and that the reader should confirm which plan the family is being asked to sign. Otherwise, if rankGroup:plan-dates is in the issue menu, the first item states it with the dates. Give the first item no issueId. Then the four highest issues in the issue menu other than rankGroup:plan-dates, in menu order, one item each with its issueId, one sentence each, naming the record each rests on. Then one assessment sentence: why the first of those issues matters most, citing its issue id. Then one assessment sentence on the overall state of the file. Judge the record, not the school, and make no legal conclusions.";
const POINTS =
  "narrative: the issues in the issue menu, in menu order, at most eight, one paragraph each with its issueId. Each paragraph: the finding and the record it rests on; what the record lacks, naming the rule in plain terms; one assessment sentence on its weight against the other issues, citing its issue id; and the specific written request or meeting ask that would resolve it. Keep documented, inferred and not in the record provided clearly apart. No legal conclusions.";
const AGENDA =
  "narrative: an agenda for the next meeting from the issue menu, in menu order, at most eight items, one paragraph each with its issueId: what to raise, the record behind it, and the exact written request. If signal:unsigned-plan is in signals, the first item is to confirm which plan the family is being asked to sign. Then one paragraph, with no issueId, of two to four sentences the family can use in a parent-concerns letter. Never repeat a check label or rule text word for word.";
const COVERAGE_TAIL =
  " When a value could not be worked out, name the missing information in plain words; never mention a field, a format or a calculation.";
const SHORT_START =
  "narrative, using the issue menu. If signal:unsigned-plan is in signals, start with one gentle sentence that the plan in the papers you shared is dated with its written date and its dates ended on the written end date, so it is worth checking this is the plan you are being asked to sign. Otherwise, if rankGroup:plan-dates is in the issue menu, start with one sentence that this plan's dates have passed and the parent may need the newer one.";
const SHORT_RANK =
  "2) The two or three highest issues in the issue menu, in menu order, one sentence each (question:customer:L1 to question:customer:L3).";
const WHATS_MISSING =
  "narrative: the issues in the issue menu, in menu order, at most seven, one paragraph each with its issueId. Each paragraph has two or three sentences: what is missing or unclear, why it matters for {first name}, and what to ask for. Leave out anything the file shows is in place. For the first issue, add one judgment sentence that names it as the most important and gives the reason, citing its issue id. Do not claim consequences the facts and basis don't state.";

const VERDICTS: Record<string, "PARTLY_SHOWN" | "NOT_SHOWN"> = {
  "check:G1": "PARTLY_SHOWN",
  "check:T0": "NOT_SHOWN",
  "check:S3": "PARTLY_SHOWN",
  "check:S4": "NOT_SHOWN",
  "check:S1": "PARTLY_SHOWN",
  "check:T7": "NOT_SHOWN",
  "check:E4": "NOT_SHOWN",
  "check:T5": "NOT_SHOWN",
};

function load(version: string): DomainPackSource {
  return JSON.parse(
    readFileSync(join(ROOT, `packs/drafts/iep-us-federal/v${version}/iep-domain-pack-source.v${version}.json`), "utf8"),
  ) as DomainPackSource;
}

function definition(source: DomainPackSource, id: string): DomainPackSource["definitions"][number] {
  const found = source.definitions.find((row) => row.id === id);
  if (!found) throw new Error(id);
  return found;
}

function reportSection(source: DomainPackSource, reportId: string, sectionId: string) {
  const report = definition(source, reportId);
  if (report.kind !== "report") throw new Error(reportId);
  const section = report.sections.find((row) => row.id === sectionId);
  if (!section) throw new Error(sectionId);
  return section;
}

function study(): CanonicalStudy {
  return {
    schema: CANONICAL_STUDY_SCHEMA,
    domainLabel: "example",
    spineSource: null,
    documents: [],
    spine: [],
    outsideSpine: [],
    conflicts: [],
    timeline: [],
    gaps: [
      {
        id: "gap-eligibility",
        statement: "The record behind the decision is not in the file.",
        relatedSpineIds: [],
        kind: "REQUESTABLE_DOCUMENT",
        title: "Eligibility decision record",
        why: "It would settle the open check.",
        holder: "school",
        holderType: null,
        when: null,
        basisType: null,
        relatedFactIds: [],
        settlesCheckIds: ["check:E4"],
      },
    ],
    checklist: Object.entries(VERDICTS).map(([checkId, verdict]) => ({
      checkId,
      verdict,
      factIds: [],
      note: checkId === "check:E4" ? "The exclusion review is not written down." : "",
    })),
  };
}

describe("pack 0.6.2", () => {
  const previous = load("0.6.1");
  const source = load("0.6.2");
  const compiled = compileDomainPack(source);
  if (!compiled.ok) throw new Error(compiled.issues.map((issue) => `${issue.path} ${issue.code} ${issue.message}`).join("; "));
  const effective = compileEffectiveDomainPack({ base: compiled.value });
  if (!effective.ok) throw new Error(effective.issues.map((issue) => `${issue.path} ${issue.code} ${issue.message}`).join("; "));
  const pack = domainPackToLegacyPack(source);

  it("publishes 0.6.2 and leaves every other definition equal to 0.6.1", () => {
    expect(source.identity.version).toBe("0.6.2");
    const catalog = JSON.parse(readFileSync(join(ROOT, "packs/published/domain-pack-catalog.json"), "utf8")) as {
      editions: { domain: string; packId: string; version: string; publication: string; approval: string; investigationPromptId: string; directory: string }[];
    };
    expect(catalog.editions.find((edition) => edition.version === "0.6.2")).toEqual({
      domain: "special-education",
      packId: "iep-us-federal",
      version: "0.6.2",
      publication: "PUBLISHED",
      approval: "APPROVED",
      investigationPromptId: "hive.domain-investigation/2",
      directory: "drafts/iep-us-federal/v0.6.2",
    });
    const restored = structuredClone(source);
    restored.identity.version = previous.identity.version;
    restored.identity.description = previous.identity.description;
    restored.definitions = restored.definitions
      .filter((row) => !ADDED.has(row.id))
      .map((row) => (CHANGED.has(row.id) ? definition(previous, row.id) : row));
    expect(restored).toEqual(previous);
  });

  it("ranks open issues, carries the signal, and updates the named sections", () => {
    const note = definition(source, "note:N10");
    if (note.kind !== "note") throw new Error("note");
    expect(note.text).toBe(N10);
    const ranking = definition(source, "ranking:open-issues");
    if (ranking.kind !== "ranking") throw new Error("ranking");
    const checkIds = ranking.groups.flatMap((group) => group.checks);
    const known = new Set(source.definitions.filter((row) => row.kind === "check").map((row) => row.id));
    expect(checkIds.every((id) => known.has(id))).toBe(true);
    expect(new Set(checkIds).size).toBe(checkIds.length);
    expect(definition(source, "signal:unsigned-plan").kind).toBe("signal");
    expect(reportSection(source, "report:professional", "section:bottom-line")).toMatchObject({
      judgmentBasis: ["rankGroup:*", "note:N10", "calculation:C8", "calculation:C9"],
      templateDescription: BOTTOM,
    });
    expect(reportSection(source, "report:professional", "section:points-to-raise")).toMatchObject({
      judgmentBasis: ["rankGroup:*", "note:N10", "chain:CH1", "chain:CH2", "chain:CH3", "calculation:C8", "calculation:C9"],
      templateDescription: POINTS,
    });
    expect(reportSection(source, "report:professional", "section:meeting-agenda")).toMatchObject({
      judgmentBasis: ["rankGroup:*", "note:N10"],
      templateDescription: AGENDA,
    });
    const previousCoverage = reportSection(previous, "report:professional", "section:coverage-and-caveats").templateDescription ?? "";
    expect(reportSection(source, "report:professional", "section:coverage-and-caveats").templateDescription).toBe(previousCoverage + COVERAGE_TAIL);
    const short = reportSection(source, "report:customer", "section:the-short-answer");
    expect(short.judgmentBasis).toEqual(["rankGroup:*", "chain:CH2", "calculation:C8", "calculation:C9", "note:N10"]);
    expect(short.templateDescription?.startsWith(SHORT_START)).toBe(true);
    expect(short.templateDescription).toContain(SHORT_RANK);
    expect(reportSection(source, "report:customer", "section:whats-missing")).toMatchObject({
      judgmentBasis: ["rankGroup:*", "chain:CH1", "chain:CH2", "chain:CH3", "calculation:C8", "calculation:C9", "note:N10"],
      templateDescription: WHATS_MISSING,
    });
  });

  it("orders the open groups and renders tagged issue paragraphs in that order", () => {
    const open = buildOpenIssues(study(), pack);
    expect(open.slice(0, 6).map((item) => item.id)).toEqual([
      "rankGroup:need-without-goal",
      "rankGroup:plan-dates",
      "rankGroup:recommendation-not-carried",
      "rankGroup:service-amount-setting",
      "rankGroup:consent-for-services",
      "rankGroup:eligibility-record",
    ]);
    const notices = open.findIndex((item) => item.id === "rankGroup:notices");
    expect(notices).toBeGreaterThan(open.findIndex((item) => item.id === "rankGroup:eligibility-record"));

    const template = pack.professionalReport?.sections ?? [];
    const menus = template.map((section) => (/issue menu/i.test(sectionTemplateText(section)) ? open : null));
    const written = template.map((section) =>
      section.heading === "Issues, ranked"
        ? {
            heading: section.heading,
            paragraphs: [
              { issueId: "rankGroup:eligibility-record", sentences: [{ text: "Eligibility paragraph.", factIds: [] }] },
              { issueId: "rankGroup:need-without-goal", sentences: [{ text: "Need paragraph.", factIds: [] }] },
              { issueId: "rankGroup:plan-dates", sentences: [{ text: "Dates paragraph.", factIds: [] }] },
            ],
          }
        : { heading: section.heading, paragraphs: [] },
    );
    const ranked = reorderIssueSections(written, menus);
    const assembled = assemblePackReportSections({
      pack,
      audience: "professional",
      study: study(),
      facts: [],
      writeSections: ranked.sections,
      prebuilt: new Map(),
      context: { pack, reportAudience: "professional" },
    });
    const rendered = assembled.sections.find((section) => section.heading === "Issues, ranked");
    expect(rendered?.paragraphs.map((paragraph) => paragraph.sentences[0]?.text)).toEqual([
      "Need paragraph.",
      "Dates paragraph.",
      "Eligibility paragraph.",
    ]);
  });

  it("keeps an issue judgment and gives the checker that issue's check and missing paper", () => {
    const open = buildOpenIssues(study(), pack);
    const basis = reportSection(source, "report:professional", "section:points-to-raise").judgmentBasis ?? [];
    const text = "This is the strongest point to raise.";
    const result = dropInvalidJudgments(
      [{ heading: "Issues, ranked", paragraphs: [{ sentences: [{ text, factIds: ["F1"], kind: "judgment" as const, basis: ["rankGroup:eligibility-record"] }] }] }],
      {
        audience: "professional",
        judgmentBasis: [basis],
        facts: [{ id: "F1", quote: "The score is 75.", valueAsWritten: "75" }],
        calculations: [],
        checks: [{ id: "check:E4", verdict: "NOT_SHOWN" }],
        chains: [],
        basisKinds: [],
        rules: [],
        documentSettledCheckIds: ["check:E4"],
        issueMenus: [open],
        recordPhrases: ["the file"],
      },
    );
    expect(result.dropped).toEqual([]);
    expect(result.sections[0]?.paragraphs[0]?.sentences.map((sentence) => sentence.text)).toEqual([text]);
    const evidence = judgmentBasisEvidence({
      basisIds: ["rankGroup:eligibility-record"],
      labels: [],
      calculations: [],
      computed: [],
      rules: [],
      tables: [],
      checks: [],
      chains: [],
      chainRows: [],
      notes: [],
      facts: [],
      issues: open,
      rankRule: N10,
    });
    const issue = evidence[0];
    if (!issue || issue.kind !== "rankGroup") throw new Error("rank group evidence");
    expect(issue.checks).toEqual([
      expect.objectContaining({ id: "check:E4", finding: "The exclusion review is not written down." }),
    ]);
    expect(issue.missingDocuments).toEqual(["Eligibility decision record"]);
  });

  it("reads the unsigned-plan signal from the request and the plan check", () => {
    const signals = pack.signals ?? [];
    const asking = "Help me understand my child's new IEP\u2026 before I sign.";
    expect(presentRequestSignals(asking, [{ checkId: "check:T0", verdict: "NOT_SHOWN" }], signals).map((signal) => signal.id)).toEqual([
      "signal:unsigned-plan",
    ]);
    expect(presentRequestSignals(asking, [{ checkId: "check:T0", verdict: "SHOWN" }], signals)).toEqual([]);
    expect(presentRequestSignals("Explain this plan", [{ checkId: "check:T0", verdict: "NOT_SHOWN" }], signals)).toEqual([]);
  });
});
