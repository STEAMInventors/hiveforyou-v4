import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { compileDomainPack } from "../domain-pack-compiler";
import { domainPackToLegacyPack } from "../domain-pack-legacy-adapter";
import type { DomainPackSource, PackDefinition } from "../domain-pack-source";
import { readingGrade } from "../reading-grade";
import { compileWriterSystemPrompt } from "../writer-voice";

const ROOT = join(import.meta.dirname, "../../../../../");
const GUIDANCE = [
  "Write a short note about your child at home: what is going well, what is hard, and what worries you. Email it to the team a few days before the meeting and ask them to add it to the plan.",
  "Ask for a copy of any draft plan before the meeting, so you have time to read it.",
  "You can bring someone with you to the meeting, like a friend, a relative or an advocate.",
  "Take notes at the meeting, or ask for a copy of the team's notes afterward.",
  "You don't have to sign at the meeting. You can take the plan home and read it first.",
  "Ask how often you will see progress numbers. Some parents ask for a short update every month.",
  "If you don't understand a word or a score, ask the team to explain it. That's part of their job.",
  "Ask for anything important in writing, and keep a copy of what you send.",
];
const CUSTOMER_IDS = [
  "section:the-short-answer",
  "section:what-happened",
  "section:what-the-testing-found",
  "section:what-first-name-will-get",
  "section:whats-missing",
  "section:before-the-meeting",
  "section:questions-to-ask-before-you-sign",
  "section:before-you-sign",
  "section:what-to-ask-the-school-for",
  "section:what-happens-next",
  "section:words-used-in-these-documents",
  "section:short-forms",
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

describe("pack 0.5.7", () => {
  const previous = load("0.5.6");
  const source = load("0.5.7");
  const compiled = compileDomainPack(source);
  if (!compiled.ok) throw new Error(compiled.issues.map((issue) => `${issue.path} ${issue.message}`).join("; "));
  const pack = domainPackToLegacyPack(source);

  it("publishes the customer section order and leaves the professional report unchanged", () => {
    expect(compiled.value.identity.version).toBe("0.5.7");
    const catalog = JSON.parse(readFileSync(join(ROOT, "packs/published/domain-pack-catalog.json"), "utf8")) as {
      editions: { version: string; directory: string }[];
    };
    expect(catalog.editions.map((edition) => `${edition.version} ${edition.directory}`)).toContain(
      "0.5.7 drafts/iep-us-federal/v0.5.7",
    );
    const customer = report(source, "customer");
    expect(customer.sections.map((section) => section.id)).toEqual(CUSTOMER_IDS);
    expect(customer.sections.map((section) => section.heading)).toEqual([
      "The short version",
      "What happened, step by step",
      "What the testing found",
      "What the plan gives {first name}",
      "What's missing, and why it matters",
      "Before the meeting",
      "Questions to ask at the meeting",
      "Before you sign",
      "Documents to ask the school for",
      "What happens next",
      "Words to know",
      "Short forms you'll see",
    ]);
    for (const id of ["section:what-the-school-decided", "section:does-the-plan-match-the-testing", "section:what-signing-means"]) {
      expect(customer.sections.some((section) => section.id === id)).toBe(false);
    }
    expect(report(source, "professional").sections).toEqual(report(previous, "professional").sections);
    const kept = ["section:what-to-ask-the-school-for", "section:what-happens-next", "section:words-used-in-these-documents", "section:short-forms"];
    for (const id of kept) {
      expect(customer.sections.find((section) => section.id === id)).toEqual(report(previous, "customer").sections.find((section) => section.id === id));
    }
  });

  it("carries paragraph style and general advice into the writer input", () => {
    const customer = report(source, "customer");
    expect(customer.sections.find((section) => section.id === "section:what-happened")?.paragraphStyle).toBe("list");
    expect(customer.sections.find((section) => section.id === "section:whats-missing")?.paragraphStyle).toBe("numbered");
    expect(customer.sections.find((section) => section.id === "section:before-the-meeting")?.allowsGeneral).toBe(true);
    expect(customer.sections.find((section) => section.id === "section:before-you-sign")?.allowsGeneral).toBe(true);
    expect(customer.sections.find((section) => section.id === "section:the-short-answer")?.allowsGeneral).toBeUndefined();
    const adapted = pack.customerReport?.sections ?? [];
    expect(adapted.find((section) => section.heading === "What happened, step by step")?.paragraphStyle).toBe("list");
    expect(adapted.find((section) => section.heading === "Before the meeting")?.allowsGeneral).toBe(true);
    expect(adapted.find((section) => section.heading === "The short version")?.paragraphStyle).toBe("plain");
  });

  it("uses the guidance list and grades parent-facing voice lines, not avoid-words", () => {
    const voice = personaVoice(source, "customer");
    expect(voice?.guidance).toEqual(GUIDANCE);
    expect(personaVoice(source, "professional")?.guidance).toEqual([]);
    const compiledVoice = compileWriterSystemPrompt("{{READER_VOICE}}", voice, { firstName: "Maya", audience: "customer" });
    expect(compiledVoice.text).toContain("General advice you may use or adapt (only in sections that allow general advice):");
    expect(compiledVoice.text).toContain(GUIDANCE[0]);
    const graded = [...(voice?.preferPhrases ?? []), ...(voice?.reassurances ?? []), ...(voice?.guidance ?? [])];
    expect(graded.some((line) => voice?.avoidWords.includes(line))).toBe(false);
    for (const line of voice?.guidance ?? []) expect(readingGrade(line)).toBeLessThanOrEqual(8);
    for (const line of voice?.reassurances ?? []) {
      expect(readingGrade(line.replace(/\{first name\}/gi, "Maya"))).toBeLessThanOrEqual(8);
    }
    const overGradePrefer = (voice?.preferPhrases ?? []).filter((line) => readingGrade(line) > 8);
    expect(overGradePrefer).toEqual(["reading help from a special education teacher"]);
  });

  it("rejects a section style and guidance that are not in the contract", () => {
    const brokenStyle = structuredClone(source);
    const customer = brokenStyle.definitions.find((row) => row.kind === "report" && row.audience === "customer");
    if (customer?.kind !== "report") throw new Error("customer report");
    (customer.sections[0] as { paragraphStyle: string }).paragraphStyle = "columns";
    expect(compileDomainPack(brokenStyle).ok).toBe(false);

    const brokenGuidance = structuredClone(source);
    const persona = brokenGuidance.definitions.find((row) => row.id === "persona:customer");
    if (persona?.kind !== "persona" || !persona.voice) throw new Error("voice");
    persona.voice.guidance = ["Ask about {first name}."];
    expect(compileDomainPack(brokenGuidance).ok).toBe(false);

    const digits = structuredClone(source);
    const digitPersona = digits.definitions.find((row) => row.id === "persona:customer");
    if (digitPersona?.kind !== "persona" || !digitPersona.voice) throw new Error("voice");
    digitPersona.voice.guidance = ["Ask for 15 copies."];
    expect(compileDomainPack(digits).ok).toBe(false);
  });
});
