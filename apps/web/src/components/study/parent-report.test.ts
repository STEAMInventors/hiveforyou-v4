import type { StudyViewGlossaryEntry, StudyViewPackSection } from "@hiveforyou/contracts";
import { describe, expect, it } from "vitest";

import { glossaryMatches, linkTerms, sectionShowsInParentReport, selectReportTiles, showYouAsked, tickedPaperCount } from "./parent-report";

const consent: StudyViewGlossaryEntry = {
  label: "Consent",
  meaning: "Saying yes.",
  alsoWritten: ["permission"],
  match: "word",
};
const fape: StudyViewGlossaryEntry = {
  label: "FAPE",
  abbreviation: "FAPE",
  expansion: "free appropriate public education",
  meaning: "The right to schooling that fits.",
  alsoWritten: [],
  match: "expansion",
};

function section(partial: Partial<StudyViewPackSection> & Pick<StudyViewPackSection, "order" | "heading">): StudyViewPackSection {
  return { paragraphs: [], blocks: [], ...partial };
}

describe("parent report helpers", () => {
  it("links a label, an abbreviation, another spelling, and an expansion, once, and never inside a quote", () => {
    const entries = [consent, fape];
    const first = linkTerms('The form says consent, then "consent" in a quote, and permission is the same word.', entries, new Set());
    const terms = first.segments.filter((segment) => segment.kind === "term");
    expect(terms).toHaveLength(1);
    expect(terms[0]).toMatchObject({ text: "consent" });
    const second = linkTerms("Ask about permission again.", entries, first.used);
    expect(second.segments.some((segment) => segment.kind === "term")).toBe(false);
    const short = linkTerms("The letters FAPE appear here.", entries, new Set());
    expect(short.segments.some((segment) => segment.kind === "term" && segment.entry.label === "FAPE")).toBe(true);
    const spelled = linkTerms("The law calls it free appropriate public education.", entries, new Set());
    expect(spelled.segments.some((segment) => segment.kind === "term" && segment.entry.label === "FAPE")).toBe(true);
  });

  it("chooses the question section, the gaps section, and the notes section after the questions", () => {
    const sections = [
      section({ order: 1, heading: "What's missing, and why it matters", paragraphStyle: "numbered", paragraphs: [{ sentences: [{ text: "One gap.", factIds: [] }] }] }),
      section({ order: 2, heading: "Before the meeting", blocks: [{ name: "general_notes", rows: [{ id: "a", values: [] }, { id: "b", values: [] }] }] }),
      section({
        order: 3,
        heading: "Questions to ask at the meeting",
        asksQuestions: true,
        paragraphStyle: "numbered",
        paragraphs: [{ sentences: [{ text: "Who?", factIds: [] }] }, { sentences: [{ text: "When?", factIds: [] }] }],
      }),
      section({ order: 4, heading: "Before you sign", blocks: [{ name: "general_notes", rows: [{ id: "c", values: [] }] }] }),
      section({ order: 5, heading: "Documents to ask the school for", blocks: [{ name: "gaps", rows: [] }] }),
    ];
    const tiles = selectReportTiles(sections, 6);
    expect(tiles.map((tile) => tile.kind)).toEqual(["questions", "gaps", "notes"]);
    expect(tiles[0]?.count).toBe(2);
    expect(tiles[1]?.count).toBe(6);
    expect(tiles[2]?.heading).toBe("Before you sign");
    expect(selectReportTiles(sections.slice(0, 1), 0)).toEqual([]);
  });

  it("counts the ticked papers", () => {
    expect(tickedPaperCount(new Set(["a", "b", "c"]))).toBe(3);
    expect(tickedPaperCount(new Set())).toBe(0);
  });

  it("finds a word by another spelling", () => {
    expect(glossaryMatches(consent, "permission")).toBe(true);
    expect(glossaryMatches(consent, "absent")).toBe(false);
  });

  it("hides a parent section that has no paragraphs, blocks, or items", () => {
    const empty = section({
      order: 1,
      heading: "What the testing found",
      paragraphs: [{ sentences: [{ text: "Unsourced.", factIds: [] }] }],
    });
    const notes = section({
      order: 2,
      heading: "Before the meeting",
      blocks: [{ name: "general_notes", rows: [{ id: "n1", statement: "Bring a pen.", values: [] }] }],
    });
    const next = section({
      order: 3,
      heading: "What happens next",
      paragraphs: [{ sentences: [{ text: "What happens next is written here.", factIds: [], generated: true }] }],
    });
    expect(sectionShowsInParentReport(empty)).toBe(false);
    expect(sectionShowsInParentReport(notes)).toBe(true);
    expect(sectionShowsInParentReport(next)).toBe(true);
  });

  it("hides You asked when the question is the title or the title is the pack title", () => {
    expect(showYouAsked("Maya's plan", "Maya's plan", "IEP review")).toBe(false);
    expect(showYouAsked("IEP review", "What does it say?", "IEP review")).toBe(false);
    expect(showYouAsked("Maya's plan", "What does it say?", "IEP review")).toBe(true);
    expect(showYouAsked("Maya's plan", "  ", "IEP review")).toBe(false);
  });
});
