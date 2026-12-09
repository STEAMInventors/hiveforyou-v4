import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { loadParentPaperCatalog } from "@/server/hives/parent-paper-catalog";
import { loadApprovedEdition } from "@/server/workflow/domain-pack-selection";

import {
  PARENT_OVERVIEW_LEAD_FALLBACK,
  askHolderPhrase,
  documentsFromPackSource,
  homeLikeLabel,
  overlayParentPapers,
  parentGaps,
  parentOverviewLead,
  parentOverviewTally,
  openRequestAskedNote,
  presentParentPapers,
  type ParentPackDocument,
} from "./parent-overview";

const ROOT = resolve(import.meta.dirname, "../../../..");
const PACK_ID = `${"i"}ep-us-federal`;

function row(overrides: Partial<ParentPackDocument> & Pick<ParentPackDocument, "document" | "packOrder">): ParentPackDocument {
  return {
    id: null,
    plainLabel: null,
    aliases: [],
    holder: null,
    mode: null,
    priority: null,
    why: null,
    ...overrides,
  };
}

describe("parent overview lead", () => {
  it("keeps two opening sentences and skips framing and general", () => {
    const lead = parentOverviewLead({
      packSections: [
        {
          order: 0,
          heading: "The short version",
          paragraphs: [
            {
              sentences: [
                { text: "A calm start.", kind: "framing", factIds: [] },
                { text: "Maya's plan ended on Oct 30, 2026, and we don't see a newer one.", factIds: ["F1"] },
                { text: "Ask the school soon.", kind: "general", factIds: [] },
                { text: "Her papers also don't show how her goals are going.", factIds: ["F2"] },
                { text: "A third sentence stays off this card.", factIds: ["F3"] },
              ],
            },
          ],
        },
      ],
    });
    expect(lead.fallback).toBe(false);
    expect(lead.heading).toBe("The short version");
    expect(lead.sentences.map((sentence) => sentence.text)).toEqual([
      "Maya's plan ended on Oct 30, 2026, and we don't see a newer one.",
      "Her papers also don't show how her goals are going.",
    ]);
  });

  it("uses the one fixed sentence when the opening has nothing usable", () => {
    expect(parentOverviewLead(null)).toEqual({ heading: null, sentences: [], fallback: true });
    const framing = parentOverviewLead({
      sections: [{ heading: "The short version", paragraphs: [{ sentences: [{ text: "Welcome.", kind: "framing" }] }] }],
    });
    expect(framing.fallback).toBe(true);
    expect(framing.sentences).toEqual([]);
    expect(PARENT_OVERVIEW_LEAD_FALLBACK).toBe("We read your papers. Here's what to ask for next.");
  });
});

describe("parent overview tally", () => {
  it("names the holder when every paper to ask for has the same one", () => {
    const ask = [{ holder: "The school" }, { holder: "The school" }];
    expect(askHolderPhrase(ask)).toBe("the school");
    expect(parentOverviewTally({ papersRead: 8, ask, home: 3 })).toBe(
      "8 papers read · 2 papers to ask the school for · 3 you may have at home",
    );
    const phoneAsk = Array.from({ length: 14 }, () => ({ holder: "The school" }));
    expect(parentOverviewTally({ papersRead: 8, ask: phoneAsk, home: 3, compactAsk: true })).toBe(
      "8 papers read · 14 to ask the school for · 3 you may have at home",
    );
  });

  it("drops the holder when the papers are held by more than one, and drops parts at 0", () => {
    expect(parentOverviewTally({ papersRead: 4, ask: [{ holder: "The school" }, { holder: "You" }], home: 0 })).toBe(
      "4 papers read · 2 papers to ask for",
    );
    expect(parentOverviewTally({ papersRead: 1, ask: [], home: 1 })).toBe("1 paper read · 1 you may have at home");
    expect(askHolderPhrase([{ holder: "The school" }, { holder: "" }])).toBeNull();
  });
});

describe("papers to ask for", () => {
  it("sorts by priority, then pack order, and shows the plain label", () => {
    const catalog: ParentPackDocument[] = [
      row({ id: "late", document: "Notice", plainLabel: "The school's written notice of its decision", holder: "The school", priority: 1, why: "The school has to explain each decision in writing.", packOrder: 2 }),
      row({ id: "second", document: "Updates", plainLabel: "Updates on how the goals are going", holder: "The school", priority: 1, why: "They show whether your child is moving toward each goal.", packOrder: 1 }),
      row({ id: "later", document: "Grades", plainLabel: "Grades and scores", holder: "The school", priority: 2, why: "Later.", packOrder: 0 }),
      row({ id: "first", document: "Plan", plainLabel: "The written plan for your child's help", holder: "The school", priority: 1, why: "This is the plan itself.", packOrder: 0 }),
    ];
    const gaps = parentGaps(
      [],
      catalog.map((item) => ({ id: item.id ?? item.document, title: item.document, status: "not_in" })),
      { byKey: { notice: "required", updates: "required", grades: "required", plan: "required" } },
    );
    expect(presentParentPapers(gaps.papersToCome, catalog).map((item) => item.title)).toEqual([
      "The written plan for your child's help",
      "Updates on how the goals are going",
      "The school's written notice of its decision",
      "Grades and scores",
    ]);
  });

  it("lower-cases the first at-home label", () => {
    expect(homeLikeLabel([{ title: "Testing done outside school", packOrder: 2 }, { title: "Notes from home", packOrder: 1 }])).toBe(
      "notes from home",
    );
  });
});

describe("a paper a professional already asked for", () => {
  const plan = row({
    id: "document:plan",
    document: "Plan",
    plainLabel: "The written plan for your child's help",
    holder: "The school",
    mode: "ask",
    priority: 1,
    why: "This is the plan itself.",
    packOrder: 0,
  });

  it("keeps the request and replaces the holder when the document id matches", () => {
    expect(
      openRequestAskedNote(
        { id: "document:plan", title: "Plan" },
        [plan],
        [{ title: "Send the written plan", packRowKey: "document:plan" }],
        "Pat",
      ),
    ).toBe("Pat asked for this");
  });

  it("matches a normalised title when there is no document id, and leaves a different paper alone", () => {
    expect(
      openRequestAskedNote({ id: "paper-1", title: "Progress report" }, [plan], [{ title: "Progress report form", packRowKey: null }], "Pat"),
    ).toBe("Pat asked for this");
    expect(
      openRequestAskedNote({ id: "paper-2", title: "A bank statement" }, [plan], [{ title: "Send the lease", packRowKey: null }], "Pat"),
    ).toBeNull();
    expect(
      openRequestAskedNote({ id: "document:plan", title: "Plan" }, [plan], [{ title: "Plan", packRowKey: "document:other" }], "Pat"),
    ).toBeNull();
  });
});

describe("older pack editions", () => {
  it("fills mode, priority, why, and holder from the newest edition by id, and keeps a study value", () => {
    const study = [
      row({ id: "document:plan", document: "The plan", holder: "School district", packOrder: 0 }),
      row({ id: "document:other", document: "Other", mode: "ask", priority: 2, why: "Already written.", holder: "You", packOrder: 1 }),
    ];
    const fallback = [
      row({
        id: "document:plan",
        document: "The written plan",
        plainLabel: "The written plan for your child's help",
        holder: "The school",
        mode: "ask",
        priority: 1,
        why: "This is the plan itself.",
        packOrder: 4,
      }),
      row({
        id: "document:other",
        document: "Other",
        holder: "The school",
        mode: "never",
        priority: 1,
        why: "Replaced.",
        packOrder: 5,
      }),
    ];
    const overlay = overlayParentPapers(study, { edition: "0.6.2", rows: fallback });
    expect(overlay.suppliedEdition).toBe("0.6.2");
    expect(overlay.rows[0]).toMatchObject({
      mode: "ask",
      priority: 1,
      why: "This is the plan itself.",
      holder: "School district",
      plainLabel: null,
    });
    expect(overlay.rows[1]).toMatchObject({ mode: "ask", priority: 2, why: "Already written.", holder: "You" });
  });

  it("matches an id-less row by alias, and does not match a titled row when its id is missing from the new edition", () => {
    const study = [
      row({ document: "Old name", aliases: ["PWN"], packOrder: 0 }),
      row({ id: "document:gone", document: "Same words", packOrder: 1 }),
    ];
    const fallback = [
      row({ id: "document:notice", document: "Prior written notice", aliases: ["PWN"], mode: "ask", priority: 1, why: "Explain it.", holder: "The school", packOrder: 0 }),
      row({ id: "document:elsewhere", document: "Same words", mode: "never", packOrder: 1 }),
    ];
    const overlay = overlayParentPapers(study, { edition: "0.6.2", rows: fallback });
    expect(overlay.rows[0]).toMatchObject({ mode: "ask", why: "Explain it.", holder: "The school" });
    expect(overlay.rows[1]).toMatchObject({ mode: null, why: null });
  });

  it("uses the newest published edition for a 0.5.x study that has no customer request", () => {
    const catalog = loadParentPaperCatalog(
      { questionOrder: [`pack-id:${PACK_ID}`, "pack-version:0.5.4"] },
      ROOT,
    );
    expect(catalog.studyEdition).toBe("0.5.4");
    expect(catalog.rows.length).toBeGreaterThan(0);
    expect(catalog.rows.every((item) => item.mode == null)).toBe(false);
    expect(catalog.suppliedEdition).toBe("0.6.3");
    const plan = catalog.rows.find((item) => item.id === "document:iep");
    expect(plan?.mode).toBe("ask");
    expect(plan?.priority).toBe(1);
    expect(plan?.holder?.trim().length).toBeGreaterThan(0);
    expect((plan?.why ?? "").length).toBeGreaterThan(0);
    const studyRows = documentsFromPackSource(loadApprovedEdition(PACK_ID, "0.5.4", ROOT)?.source ?? null);
    expect(catalog.rows.map((item) => item.plainLabel)).toEqual(studyRows.map((item) => item.plainLabel));
    expect(plan?.plainLabel).toBe("The written plan for your child's help");
  });
});
