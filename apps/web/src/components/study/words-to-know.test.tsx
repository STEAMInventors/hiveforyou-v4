// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { buildAbbreviationRows, domainPackToLegacyPack, packGlossary, type DomainPackSource, type StudyViewPackSection } from "@hiveforyou/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { WordsToKnow } from "./parent-report-ui";

afterEach(() => cleanup());

function packFile(): string {
  const relative = join("packs", "drafts", "iep-us-federal", "v0.6.3", "iep-domain-pack-source.v0.6.3.json");
  for (const root of [process.cwd(), join(process.cwd(), ".."), join(process.cwd(), "../..")]) {
    const full = join(root, relative);
    if (existsSync(full)) return full;
  }
  throw new Error("Pack edition 0.6.3 is not on disk.");
}

function fact(id: string, quote: string) {
  return {
    id,
    subject: "Paper",
    attribute: "text",
    valueAsWritten: quote,
    sourceDocumentId: "doc-1",
    pageNumber: 1,
    quote,
  };
}

describe("Words to know short forms", () => {
  const source = JSON.parse(readFileSync(packFile(), "utf8")) as DomainPackSource;
  const pack = domainPackToLegacyPack(source);
  const glossary = packGlossary(pack);
  const reportText = "The plan is in place. Read the goals before you sign.";
  const sections: StudyViewPackSection[] = [
    {
      order: 1,
      heading: "The short version",
      paragraphs: [{ sentences: [{ text: reportText, factIds: [], generated: true }] }],
      blocks: [],
    },
  ];

  it("lists FAPE and LRE from the papers when the report text does not say them", () => {
    const rows = buildAbbreviationRows(pack, [fact("fape", "The school offers FAPE."), fact("lre", "Services are in the LRE.")], reportText);
    expect(rows.map((row) => row.label)).toEqual(expect.arrayContaining(["FAPE", "LRE"]));
    expect(reportText).not.toMatch(/\bFAPE\b/);
    expect(reportText).not.toMatch(/\bLRE\b/);

    render(<WordsToKnow entries={glossary} sections={sections} abbreviations={rows} packTitle={pack.meta.title} />);
    const shortForms = screen.getByTestId("short-forms");
    for (const label of ["FAPE", "LRE"]) {
      const row = rows.find((item) => item.label === label);
      expect(row).toBeTruthy();
      expect(shortForms.textContent).toContain(label);
      expect(shortForms.textContent).toContain(row?.values[0]?.valueAsWritten);
    }

    const words = screen.queryByText("Words in this report")?.parentElement;
    const wordLabels = new Set(
      [...(words?.querySelectorAll("dt") ?? [])].map((node) => (node.textContent ?? "").split("·")[0]?.trim().toLowerCase()),
    );
    for (const row of rows) {
      expect(wordLabels.has((row.label ?? "").trim().toLowerCase())).toBe(false);
    }
  });
});
