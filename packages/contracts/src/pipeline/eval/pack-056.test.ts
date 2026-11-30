import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { compileDomainPack } from "../domain-pack-compiler";
import { domainPackToLegacyPack } from "../domain-pack-legacy-adapter";
import type { DomainPackSource, PackDefinition } from "../domain-pack-source";
import { documentRequestCardLines } from "../document-gap-reconcile";

const ROOT = join(import.meta.dirname, "../../../../../");
const QUICK =
  "narrative: if check T0 is not SHOWN, start with one sentence that this plan's dates have passed and the parent may need the newer one. Then three short paragraphs. 1) What is in place: the decision and the main help, in two sentences at most. 2) What to look at: the two or three most important open items from question:customer:L1 to question:customer:L3, each in one sentence that says what to ask or ask for. 3) What to do first: exactly one sentence that starts with \"Before the meeting,\" and names the single most useful step. Include the person's worries (question:Q4) if given. Do not repeat scores, minutes or dates that later sections give; point to the section instead. Do not advise a signature.";
const HELP =
  "narrative: explain the plan in plain words, one short paragraph each, in this order. 1) The goal: where {first name} starts, where the goal says she should be, and by when, using the written numbers. 2) The help: how much, how often, where and from when, as written; if how often or how long each session is not written, say so in one sentence and that it is a good thing to ask. 3) The supports in class: each written accommodation and what it helps with. 4) How progress is checked and how often the parent hears about it. Never copy the plan's own wording when a plainer word exists. Use everyday words for the plan's terms: a probe is a short reading check; connected text is a full passage; baseline is where she starts; mastery is what counts as meeting the goal.";
const AVOID = [
  "consecutive",
  "grade-level connected text",
  "present-level baseline",
  "oral-reading-fluency",
  "report periods",
  "specialized reading instruction",
  "main educational need",
];
const PREFER = [
  "three short reading checks in a row",
  "a full passage at her grade level",
  "where she starts",
  "reading help from a special education teacher",
  "the thing she needs most help with",
];

function load(version: string): DomainPackSource {
  return JSON.parse(
    readFileSync(join(ROOT, `packs/drafts/iep-us-federal/v${version}/iep-domain-pack-source.v${version}.json`), "utf8"),
  ) as DomainPackSource;
}

function report(source: DomainPackSource, audience: "customer" | "professional") {
  const found = source.definitions.find((row) => row.kind === "report" && row.audience === audience);
  if (found?.kind !== "report") throw new Error(audience);
  return found;
}

function personaVoice(source: DomainPackSource, audience: "customer" | "professional") {
  const found = source.definitions.find((row): row is Extract<PackDefinition, { kind: "persona" }> => row.kind === "persona" && row.id === `persona:${audience}`);
  return found?.voice;
}

describe("pack 0.5.6", () => {
  const previous = load("0.5.5");
  const source = load("0.5.6");
  const compiled = compileDomainPack(source);
  if (!compiled.ok) throw new Error(compiled.issues.map((issue) => `${issue.path} ${issue.message}`).join("; "));
  const pack = domainPackToLegacyPack(source);

  it("loads, is published in the catalog, and leaves the professional sections as they were", () => {
    expect(compiled.value.identity.version).toBe("0.5.6");
    const catalog = JSON.parse(readFileSync(join(ROOT, "packs/published/domain-pack-catalog.json"), "utf8")) as {
      editions: { version: string; directory: string }[];
    };
    expect(catalog.editions.map((edition) => `${edition.version} ${edition.directory}`)).toContain(
      "0.5.6 drafts/iep-us-federal/v0.5.6",
    );
    expect(report(source, "professional").sections).toEqual(report(previous, "professional").sections);
  });

  it("uses the written customer templates and adds the voice lines without dropping the old ones", () => {
    const customer = report(source, "customer");
    const quick = customer.sections.find((section) => section.heading === "The quick version");
    const help = customer.sections.find((section) => section.heading === "The help {first name} will get");
    expect(quick?.blocks).toEqual([]);
    expect(quick?.templateDescription).toBe(QUICK);
    expect(help?.blocks).toEqual([]);
    expect(help?.templateDescription).toBe(HELP);
    expect(pack.customerReport?.sections.find((section) => section.heading === "The help {first name} will get")?.blocks).toEqual([]);
    const previousVoice = personaVoice(previous, "customer");
    const voice = personaVoice(source, "customer");
    expect(voice?.avoidWords).toEqual([...(previousVoice?.avoidWords ?? []), ...AVOID]);
    expect(voice?.preferPhrases).toEqual([...(previousVoice?.preferPhrases ?? []), ...PREFER]);
    expect(personaVoice(source, "professional")).toEqual(personaVoice(previous, "professional"));
  });

  it("asks for a customer document by its label and leaves the professional card unchanged", () => {
    const notice = pack.documentsUsuallyNeeded.find((row) => row.document === "Prior written notice");
    const review = pack.documentsUsuallyNeeded.find((row) => row.document === "Exclusionary-factors review");
    expect(documentRequestCardLines(notice, "customer", "").nameLine).toBe("Ask for it by name: Prior written notice");
    expect(documentRequestCardLines(review, "customer", "").nameLine).toBe("Ask for it by name: Exclusionary-factors review");
    expect(notice?.aliases?.[0]).toBe("PWN");
    const professional = documentRequestCardLines(notice, "professional", "");
    expect(professional.title).toBe("Prior written notice");
    expect(professional.nameLine).toBe(notice?.plainLabel);
  });
});
