/**
 * Published pack edition 0.5.2. Reader-facing text is grade 7. Ids stay with 0.5.1.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { compileDomainPack } from "../domain-pack-compiler";
import { documentRequestCardLines } from "../document-gap-reconcile";
import { domainPackToLegacyPack } from "../domain-pack-legacy-adapter";
import type { DomainPackSource } from "../domain-pack-source";
import { packWriteInput } from "../pack-write";
import { readStudyReaderBrief } from "../read-study-briefs";
import { CANONICAL_STUDY_SCHEMA, type CanonicalStudy } from "../canonical-study-contracts";

const ROOT = join(import.meta.dirname, "../../../../../");
const source = JSON.parse(
  readFileSync(join(ROOT, "packs/drafts/iep-us-federal/v0.5.2/iep-domain-pack-source.v0.5.2.json"), "utf8"),
) as DomainPackSource;

const CUSTOMER_HEADINGS = [
  "The quick version",
  "What the school decided",
  "The help {first name} will get",
  "Does the plan fit the test results?",
  "Questions to ask before you sign",
  "Documents to ask the school for",
  "What signing means",
  "What happens next",
  "Words to know",
];

const PROFESSIONAL_HEADINGS = [
  "The main points",
  "Things to bring up",
  "Quick facts",
  "What happened, in order",
  "Checklist",
  "Does the plan fit the test results?",
  "A closer look at the goals",
  "Did the plan include what the testers suggested?",
  "Where the documents disagree",
  "Documents to ask for",
  "Plan for the meeting",
  "What we could and couldn't check",
];

function emptyStudy(): CanonicalStudy {
  return {
    schema: CANONICAL_STUDY_SCHEMA,
    domainLabel: "",
    spineSource: "ANCHOR",
    documents: [],
    spine: [],
    outsideSpine: [],
    conflicts: [],
    timeline: [],
    gaps: [],
  };
}

describe("pack 0.5.2 plain language", () => {
  const compiled = compileDomainPack(source);
  if (!compiled.ok) throw new Error(compiled.issues.map((issue) => issue.message).join("; "));
  const pack = domainPackToLegacyPack(source);

  it("compiles, sets grade 7, and uses the listed headings", () => {
    expect(compiled.value.identity.version).toBe("0.5.2");
    const reports = compiled.value.definitions.filter((definition) => definition.kind === "report");
    expect(reports.map((definition) => (definition.kind === "report" ? definition.readingGrade : 0))).toEqual([7, 7]);
    const customer = reports.find((definition) => definition.kind === "report" && definition.audience === "customer");
    const professional = reports.find((definition) => definition.kind === "report" && definition.audience === "professional");
    expect(customer?.kind === "report" ? customer.sections.map((section) => section.heading) : []).toEqual(CUSTOMER_HEADINGS);
    expect(professional?.kind === "report" ? professional.sections.map((section) => section.heading) : []).toEqual(PROFESSIONAL_HEADINGS);
    const documents = compiled.value.definitions.filter((definition) => definition.kind === "document");
    expect(documents.every((definition) => definition.kind === "document" && definition.plainLabel && definition.plainLabel.split(/\s+/).length >= 3)).toBe(true);
    expect(documents.every((definition) => definition.kind === "document" && definition.label.length > 0)).toBe(true);
  });

  it("carries the grade into the writer payload and the reader brief", () => {
    const written = packWriteInput(pack, "customer", emptyStudy());
    expect(written.report?.readingGrade).toBe(7);
    const brief = readStudyReaderBrief(pack, "professional", "2026-11-29");
    expect(brief.report.readingGrade).toBe(7);
  });

  it("shows the plain name on a customer card and the official name on a professional card", () => {
    const notice = pack.documentsUsuallyNeeded.find((row) => row.plainLabel === "The school's written notice of its decision");
    expect(notice?.plainLabel).toBeTruthy();
    expect(notice?.document.includes("(also called:")).toBe(false);
    const customer = documentRequestCardLines(notice, "customer", notice?.document ?? "");
    expect(customer.title).toBe(notice?.plainLabel);
    expect(customer.nameLine?.startsWith("Ask for it by name: ")).toBe(true);
    expect(customer.nameLine).toContain(notice?.document);
    const professional = documentRequestCardLines(notice, "professional", notice?.document ?? "");
    expect(professional.title).toBe(notice?.document);
    expect(professional.nameLine).toBe(notice?.plainLabel);
  });
});
