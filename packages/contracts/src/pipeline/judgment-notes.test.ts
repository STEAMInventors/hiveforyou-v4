import { describe, expect, it } from "vitest";

import { CANONICAL_STUDY_SCHEMA, type CanonicalStudy } from "./canonical-study-contracts";
import { PACK_SCHEMA, type Pack } from "./pack-contracts";
import { assemblePackReportSections } from "./pack-report-view";

const study: CanonicalStudy = {
  schema: CANONICAL_STUDY_SCHEMA,
  domainLabel: "Example",
  spineSource: "ANCHOR",
  documents: [],
  spine: [],
  outsideSpine: [],
  conflicts: [],
  timeline: [],
  gaps: [],
};

function pack(template: string, blocks: { name: string; args: string[] }[]): Pack {
  return {
    schema: PACK_SCHEMA,
    briefOnly: false,
    meta: { pack: "notes", version: 1, title: "Notes", description: "", matches: { intent: [], documents: [] }, jurisdiction: "", verified: "", status: "" },
    rules: [],
    personas: [],
    askThePerson: [],
    checks: [],
    standingQuestions: [],
    chains: [],
    computedValues: [],
    referenceTables: [],
    documentsUsuallyNeeded: [],
    terms: [],
    abbreviations: [],
    generalNotes: [
      { id: "note:N1", showWhen: "always", text: "Note one." },
      { id: "note:N2", showWhen: "always", text: "Note two." },
      { id: "note:N3", showWhen: "always", text: "Note three." },
      { id: "note:N6", showWhen: "always", text: "Note six." },
    ],
    sources: [],
    customerReport: {
      title: "Customer",
      voice: "",
      sections: [
        {
          order: 1,
          heading: "Notes",
          blocks,
          narrative: template,
          questionIds: [],
          builtFromRaw: "",
          paragraphStyle: "numbered",
        },
      ],
    },
    professionalReport: null,
  } as Pack;
}

function notes(template: string, blocks: { name: string; args: string[] }[] = [{ name: "general_notes", args: [] }]) {
  const assembled = assemblePackReportSections({
    pack: pack(template, blocks),
    audience: "customer",
    study,
    facts: [],
    writeSections: [],
    prebuilt: new Map(),
    context: { pack: pack(template, blocks), reportAudience: "customer" },
  });
  const block = assembled.sections[0]?.blocks.find((item) => item.name === "general_notes");
  return (block && "rows" in block ? block.rows : []).map((row) => row.statement);
}

describe("notes and written questions", () => {
  it("renders only the notes named in the template, and all notes when none are named", () => {
    expect(notes("block general_notes (note:N6). narrative: three things.")).toEqual(["Note six."]);
    expect(notes("block general_notes (note:N1, note:N2, note:N3). narrative: before signing.")).toEqual([
      "Note one.",
      "Note two.",
      "Note three.",
    ]);
    expect(notes("block general_notes. narrative: everything useful.")).toEqual(["Note one.", "Note two.", "Note three.", "Note six."]);
  });

  it("keeps every written question when the section has no questions block", () => {
    const written = {
      heading: "Questions",
      paragraphs: [
        { sentences: [{ text: "Can you show the goal?", factIds: ["F1"] }] },
        { sentences: [{ text: "Where is the schedule?", factIds: ["F1"] }] },
        { sentences: [{ text: "Which paper is missing?", factIds: ["F1"] }] },
      ],
    };
    const open = assemblePackReportSections({
      pack: pack("narrative: use the question menu.", []),
      audience: "customer",
      study,
      facts: [],
      writeSections: [{ ...written, heading: "Notes" }],
      prebuilt: new Map(),
      context: { reportAudience: "customer" },
    });
    const sentences = open.sections[0]?.paragraphs.flatMap((paragraph) => paragraph.sentences.map((sentence) => sentence.text));
    expect(open.sections[0]?.paragraphStyle).toBe("numbered");
    expect(sentences).toEqual(["Can you show the goal?", "Where is the schedule?", "Which paper is missing?"]);

    const capped = assemblePackReportSections({
      pack: pack("narrative: use the question menu.", [{ name: "questions", args: [] }]),
      audience: "customer",
      study,
      facts: [],
      writeSections: [{ ...written, heading: "Notes" }],
      prebuilt: new Map(),
      context: { reportAudience: "customer" },
    });
    expect(capped.sections[0]?.paragraphs.flatMap((paragraph) => paragraph.sentences)).toHaveLength(1);
  });
});
