import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { CANONICAL_STUDY_SCHEMA, type CanonicalStudy } from "../canonical-study-contracts";
import { compileDomainPack } from "../domain-pack-compiler";
import { domainPackToLegacyPack } from "../domain-pack-legacy-adapter";
import type { DomainPackSource } from "../domain-pack-source";
import { assemblePackReportSections } from "../pack-report-view";
import {
  buildAbbreviationRows,
  buildTermsRows,
  omitUnmatchedAbbreviationSections,
  redactCustomerPackBlockRows,
} from "../pack-study-view";
import { readingGrade } from "../reading-grade";
import type { WriteFactRecord } from "../study-view-contracts";

const ROOT = join(import.meta.dirname, "../../../../../");
const source = JSON.parse(
  readFileSync(join(ROOT, "packs/drafts/iep-us-federal/v0.5.4/iep-domain-pack-source.v0.5.4.json"), "utf8"),
) as DomainPackSource;

function fact(quote: string, valueAsWritten = ""): WriteFactRecord {
  return {
    id: "F1",
    subject: "Record",
    attribute: "text",
    valueAsWritten,
    sourceDocumentId: "d1",
    pageNumber: 1,
    quote,
  };
}

function study(): CanonicalStudy {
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

describe("pack 0.5.4 short forms", () => {
  const compiled = compileDomainPack(source);
  if (!compiled.ok) throw new Error(compiled.issues.map((issue) => `${issue.path} ${issue.message}`).join("; "));
  const pack = domainPackToLegacyPack(source);

  it("loads, is in the catalog, and keeps plain terms out of the short-form list", () => {
    expect(compiled.value.identity.version).toBe("0.5.4");
    const catalog = JSON.parse(readFileSync(join(ROOT, "packs/published/domain-pack-catalog.json"), "utf8")) as {
      editions: { version: string; directory: string }[];
    };
    expect(catalog.editions.map((edition) => `${edition.version} ${edition.directory}`)).toContain(
      "0.5.4 drafts/iep-us-federal/v0.5.4",
    );
    expect(pack.terms.map((term) => term.term)).toContain("Present levels");
    expect(pack.terms.map((term) => term.term)).not.toContain("WCPM");
    expect(pack.abbreviations.find((row) => row.short === "WCPM")).toMatchObject({
      expansion: "Words correct per minute",
      meaning: "How many words a child reads correctly in one minute.",
      match: "word",
    });
    expect(pack.customerReport?.sections.at(-1)).toMatchObject({
      heading: "Short forms you'll see",
      blocks: [{ name: "abbreviations" }],
    });
    expect(pack.professionalReport?.sections.at(-1)?.heading).toBe("Abbreviations");
    for (const row of pack.abbreviations) {
      expect(readingGrade(row.meaning), row.short).toBeLessThanOrEqual(8);
    }
  });

  it("matches a short form as a whole word and keeps an expansion-only form until the phrase appears", () => {
    const weekly = buildAbbreviationRows(pack, [fact("OT 30 min weekly")], "");
    expect(weekly.map((row) => row.label)).toContain("OT");
    expect(weekly.map((row) => row.label)).not.toContain("504");

    expect(buildAbbreviationRows(pack, [fact("not a NOTE or OTHER")], "").map((row) => row.label)).not.toContain("OT");
    expect(buildAbbreviationRows(pack, [fact("504 plan")], "").map((row) => row.label)).toContain("504");
    expect(buildAbbreviationRows(pack, [fact("15040")], "").map((row) => row.label)).not.toContain("504");
    expect(buildAbbreviationRows(pack, [fact("SpEd room")], "").map((row) => row.label)).toContain("SPED");

    expect(buildAbbreviationRows(pack, [fact("AT device")], "").map((row) => row.label)).not.toContain("AT");
    expect(buildAbbreviationRows(pack, [fact("needs assistive technology")], "").map((row) => row.label)).toContain("AT");
    expect(buildAbbreviationRows(pack, [fact("Student ID: 4471")], "").map((row) => row.label)).not.toContain("ID");
    expect(buildAbbreviationRows(pack, [fact("intellectual disability")], "").find((row) => row.label === "ID")).toMatchObject({
      id: "abbr-ID",
      values: [expect.objectContaining({ valueAsWritten: "Intellectual disability" })],
    });
  });

  it("does not take abbreviations from checklist rule text when the facts and narrative do not say them", () => {
    const rules = pack.checks.map((check) => `${check.check} ${check.group}`).join(" ");
    expect(rules.toLowerCase()).toContain("assistive technology");
    expect(rules.toLowerCase()).toContain("intellectual disability");
    const rows = buildAbbreviationRows(pack, [fact("The reading score is 42.")], "The file has a goal.");
    expect(rows.map((row) => row.label)).not.toContain("AT");
    expect(rows.map((row) => row.label)).not.toContain("ID");
  });

  it("sorts numbers first, then letters, without regard to case", () => {
    const rows = buildAbbreviationRows(pack, [fact("IEP, OT, ADHD, and a 504 plan")], "");
    expect(rows.map((row) => row.label)).toEqual(["504", "ADHD", "IEP", "OT"]);
  });

  it("omits the section from the report and from the writer list when nothing matches", () => {
    const facts = [fact("Student ID: 4471 is not in NOTE 15040")];
    const assembled = assemblePackReportSections({
      pack,
      audience: "customer",
      study: study(),
      facts,
      writeSections: [{ heading: "The quick version", paragraphs: [{ sentences: [{ text: "Nothing coded here.", factIds: ["F1"] }] }] }],
      prebuilt: new Map(),
      context: { pack, reportAudience: "customer" },
    });
    expect(assembled.sections.map((section) => section.heading)).not.toContain("Short forms you'll see");
    const written = omitUnmatchedAbbreviationSections(pack.customerReport, pack, facts);
    expect(written?.sections.map((section) => section.heading)).not.toContain("Short forms you'll see");
  });

  it("keeps Words to know for a term that is not a short form", () => {
    const rows = buildTermsRows(pack, [fact("Present levels are written here. WCPM was 40.")]);
    expect(rows.map((row) => row.label)).toEqual(["Present levels"]);
    const redacted = redactCustomerPackBlockRows("terms", rows, pack);
    expect(redacted[0]?.label).toBeNull();
    expect(redacted[0]?.statement).toContain("Present levels - ");
    const shortForms = buildAbbreviationRows(pack, [fact("WCPM was 40.")], "");
    const kept = redactCustomerPackBlockRows("abbreviations", shortForms, pack);
    expect(kept).toEqual(shortForms);
  });

  it("includes a short form that shows up only in the written narrative", () => {
    const rows = buildAbbreviationRows(pack, [fact("No code here.")], "The plan is an IEP.");
    expect(rows.map((row) => row.label)).toEqual(["IEP"]);
    expect(buildAbbreviationRows(pack, [fact("Words correct per minute was forty.")], "").map((row) => row.label)).toContain("WCPM");
  });
});
