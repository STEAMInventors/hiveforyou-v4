/**
 * Static Domain Pack prose is trusted from construction lineage and unchanged characters.
 * A matching string from a record, an edit, or an unknown field stays on the record checks.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compileDomainPack } from "../domain-pack-compiler";
import type { DomainPackSource, EffectiveDefinition } from "../domain-pack-source";
import { attestStaticPackProse, compileInvestigationPrompt } from "../domain-prompt-compiler";
import { verifyExtractionEvidence } from "../extraction-evidence-trust";
import { compileEffectiveDomainPack, type ClauseProvenance, type EffectiveDomainPack } from "../effective-domain-pack";
import { specifyCaseInvestigation } from "../study-engine-contracts";
import {
  diagnoseOutboundText,
  formatOutboundBoundaryField,
  outboundTextLeaksRecord,
  type OutboundPrivacyBoundary,
} from "../verify-quotes";

const ROOT = join(import.meta.dirname, "../../../../../");
const SCOPE = { windowId: "window:review", payloadComponent: "compiled_section" };
const MARKER = "violet-marker-441";
const SHORT = "Nyx";
const QUOTE = "North hall opens at dawn today";

function publishedIep051(): EffectiveDomainPack {
  const catalog = JSON.parse(readFileSync(join(ROOT, "packs/published/domain-pack-catalog.json"), "utf8")) as {
    editions: { packId: string; version: string; publication: string; directory: string }[];
  };
  const edition = catalog.editions.find((item) => item.packId === "iep-us-federal" && item.version === "0.5.1" && item.publication === "PUBLISHED");
  if (!edition) throw new Error("Published IEP 0.5.1 is not in the catalog.");
  const directory = join(ROOT, "packs", edition.directory);
  const sourceName = readdirSync(directory).find((name) => name.startsWith("iep-domain-pack-source"));
  if (!sourceName) throw new Error("Published IEP 0.5.1 has no source.");
  const source = JSON.parse(readFileSync(join(directory, sourceName), "utf8")) as DomainPackSource;
  const compiled = compileDomainPack(source);
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.issues));
  const effective = compileEffectiveDomainPack({ base: compiled.value });
  if (!effective.ok) throw new Error(JSON.stringify(effective.issues));
  return effective.value;
}

function calculationEntry(pack: EffectiveDomainPack, id: string): Record<string, unknown> {
  const definition = pack.definitions.find((item) => item.id === id);
  const provenance = pack.provenance.find((item) => item.definitionId === id);
  if (!definition || definition.kind !== "calculation" || !provenance) throw new Error(id);
  return projectCalculation(definition, provenance);
}

function projectCalculation(definition: EffectiveDefinition & { kind: "calculation" }, provenance: ClauseProvenance): Record<string, unknown> {
  return {
    definitionId: definition.id,
    kind: definition.kind,
    label: definition.label,
    layerRole: provenance.layerRole,
    packId: provenance.packId,
    version: provenance.version,
    origin: provenance.operation,
    authorityKind: definition.authority?.kind ?? null,
    authorityCitation: definition.authority?.citation ?? null,
    mandatory: true,
    detail: {
      operator: definition.operator,
      inputFields: definition.inputFields,
      ...(definition.bindings ? { bindings: definition.bindings } : {}),
      state: definition.state,
      ...(definition.scope ? { scope: definition.scope } : {}),
      ...(definition.legacyInputs ? { legacyInputs: definition.legacyInputs } : {}),
      modelExecution: "FORBIDDEN",
    },
  };
}

function fence(payload: unknown): string {
  return `<<<UNTRUSTED_DATA>>>\n${JSON.stringify(payload)}\n<<<END UNTRUSTED_DATA>>>`;
}

function prompt(payloads: readonly unknown[]): string {
  return payloads.map((payload) => fence(payload)).join("\n");
}

function boundary(pack: EffectiveDomainPack, text: string, extra: Partial<OutboundPrivacyBoundary>): OutboundPrivacyBoundary {
  return {
    pages: [{ text: "A page that does not repeat the pack." }],
    recordValues: [],
    recordOrigins: [],
    staticPack: attestStaticPackProse(text, pack),
    ...extra,
  };
}

describe("verified static pack prose", () => {
  const pack = publishedIep051();
  const entry = calculationEntry(pack, "calculation:C8");
  const prose = (entry.detail as { legacyInputs: string }).legacyInputs;
  const page = `Session notes before the method. ${prose} Session notes after the method.`;

  it("keeps published IEP 0.5.1 calculation:C8 when protected values overlap the prose", () => {
    const text = prompt([
      [entry],
      { intent: "Review the record" },
      { clauseIds: ["calculation:C8"], questionObligationIds: [] },
    ]);
    const privacy = boundary(pack, text, {
      pages: [{ text: page }],
      recordValues: ["baseline", "WCPM", "grade", "goal", "50th percentile for the season", "calculation"],
      recordOrigins: ["written_value", "written_value", "written_value", "written_value", "quotation", "written_value"],
      packVocabulary: [prose, "baseline", "grade"],
    });
    expect(pack.definitions.find((definition) => definition.id === "calculation:C8")?.origin.version).toBe("0.5.1");
    expect(prose.length).toBeGreaterThan(24);
    expect(page.includes(prose)).toBe(true);
    expect(privacy.staticPack?.fences.some((fence) => Object.values(fence.values).includes(prose))).toBe(true);
    expect(outboundTextLeaksRecord(text, privacy)).toBe(false);
    expect(diagnoseOutboundText(text, privacy, SCOPE)).toBeNull();
  });

  it("rejects an interpolated protected value inside pack prose", () => {
    const edited = {
      ...entry,
      detail: { ...(entry.detail as Record<string, unknown>), legacyInputs: `${prose} ${MARKER}` },
    };
    const text = prompt([[edited]]);
    const privacy = boundary(pack, text, {
      pages: [{ text: page }],
      recordValues: [MARKER, "baseline"],
      recordOrigins: ["written_value", "written_value"],
      packVocabulary: [prose],
    });
    const hit = diagnoseOutboundText(text, privacy, SCOPE);
    expect(outboundTextLeaksRecord(text, privacy)).toBe(true);
    expect(hit).toMatchObject({
      dataOrigin: "written_value",
      rejectionRule: "contained_record_value",
    });
    expect(hit?.fieldPath).toContain("legacyInputs");
    expect(JSON.stringify(hit)).not.toContain(MARKER);
    expect(JSON.stringify(hit)).not.toContain(prose);
    expect(formatOutboundBoundaryField(hit!)).not.toContain(MARKER);
  });

  it("rejects a record-derived string that copies pack prose", () => {
    const text = prompt([{ note: prose }]);
    const privacy = boundary(pack, text, {
      recordValues: [prose],
      recordOrigins: ["written_value"],
      packVocabulary: [prose, "baseline", "WCPM", "grade"],
    });
    expect(privacy.staticPack?.fences ?? []).toEqual([]);
    const hit = diagnoseOutboundText(text, privacy, SCOPE);
    expect(hit).toMatchObject({
      fieldPath: "fence[0].note",
      dataOrigin: "written_value",
      rejectionRule: "exact_record_value",
      rejectedValueLength: prose.length,
    });
    expect(JSON.stringify(hit)).not.toContain(prose);
    expect(formatOutboundBoundaryField(hit!)).not.toContain("baseline");
  });

  it("rejects a tampered lineage even when the prose characters are unchanged", () => {
    const tampered = { ...entry, version: "9.9.9" };
    const text = prompt([[tampered]]);
    const privacy = boundary(pack, text, {
      pages: [{ text: page }],
      recordValues: ["baseline"],
      recordOrigins: ["written_value"],
      packVocabulary: [prose],
    });
    const hit = diagnoseOutboundText(text, privacy, SCOPE);
    expect(hit).toMatchObject({ rejectionRule: "contained_record_value", dataOrigin: "written_value" });
    expect(hit?.fieldPath.startsWith("fence[0].")).toBe(true);
    expect(JSON.stringify(hit)).not.toContain(prose);
    expect(JSON.stringify(hit)).not.toContain("baseline");
  });

  it("still rejects a short written value and a source quotation", () => {
    const shortText = prompt([[entry], { note: SHORT }]);
    const shortPrivacy = boundary(pack, shortText, {
      pages: [{ text: page }],
      recordValues: ["baseline", SHORT],
      recordOrigins: ["written_value", "written_value"],
    });
    const shortHit = diagnoseOutboundText(shortText, shortPrivacy, SCOPE);
    expect(shortHit).toMatchObject({
      fieldPath: "fence[1].note",
      dataOrigin: "written_value",
      rejectionRule: "exact_record_value",
      rejectedValueLength: SHORT.length,
    });
    expect(JSON.stringify(shortHit)).not.toContain(SHORT);
    expect(JSON.stringify(shortHit)).not.toContain(prose);

    const citedText = prompt([[entry], { note: QUOTE }]);
    const citedPrivacy = boundary(pack, citedText, {
      pages: [{ text: page }],
      recordValues: ["baseline", QUOTE],
      recordOrigins: ["written_value", "quotation"],
    });
    const citedHit = diagnoseOutboundText(citedText, citedPrivacy, SCOPE);
    expect(citedHit).toMatchObject({
      fieldPath: "fence[1].note",
      dataOrigin: "quotation",
      rejectionRule: "exact_record_value",
      rejectedValueLength: QUOTE.length,
    });
    expect(JSON.stringify(citedHit)).not.toContain(QUOTE);
    expect(JSON.stringify(citedHit)).not.toContain("baseline");
    expect(formatOutboundBoundaryField(citedHit!)).toContain("/o@cited/r@exact/");
  });

  it("keeps calculation:C8 in a compiled investigation window", () => {
    const hiveId = "11111111-1111-4111-8111-111111111111";
    const specification = specifyCaseInvestigation({ pack, hiveId, attributes: [] });
    expect(specification.ok).toBe(true);
    if (!specification.ok) return;
    const evidence = verifyExtractionEvidence({ extractions: [], pages: [] });
    expect(evidence.ok).toBe(true);
    if (!evidence.ok) return;
    const compiled = compileInvestigationPrompt({
      pack,
      specification: specification.value,
      evidence: evidence.value,
      intent: "Review the written record",
      disclosure: { decision: "WITHHELD" },
      privacyPages: [{ text: page }],
      windowScope: {
        definitionIds: ["calculation:C8"],
        questionIds: [],
        toolNames: ["search_case", "read_pages", "propose_field"],
      },
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    expect(compiled.value.applicableClauseIds).toContain("calculation:C8");
    const text = compiled.value.sections.map((section) => section.text).join("\n\n");
    expect(text).toContain(prose);
    const privacy = boundary(pack, text, {
      pages: [{ text: page }],
      recordValues: ["baseline", "WCPM", "grade", "goal", "50th percentile for the season"],
      recordOrigins: ["written_value", "written_value", "written_value", "written_value", "quotation"],
    });
    const hit = diagnoseOutboundText(text, privacy, SCOPE);
    expect(hit).toBeNull();
  });
});
