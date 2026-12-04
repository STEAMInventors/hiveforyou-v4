/**
 * Field tags for executable pack calculations, and the run that stores their results
 * on the canonical study. Field ids come from the pack.
 */

import type { CanonicalConflict, CanonicalStudy, StudyCalculation, StudyCalculationInput } from "./canonical-study-contracts";
import { compileDomainPack } from "./domain-pack-compiler";
import { calendarDayIndex, evaluateDomainRules, storedCalculationUnit, VERIFIED_CASE_FACTS_SCHEMA, type DomainRuleResult, type VerifiedFact } from "./domain-pack-rules";
import { calculationFieldBindings, type CompiledDomainPack, type DomainPackSource, type FieldValueType } from "./domain-pack-source";
import type { DocExtraction } from "./extraction-contracts";

export type CalculationFieldValueType = "NUMBER" | "DATE" | "TEXT";

export type CalculationField = {
  tag: string;
  label: string;
  valueType: CalculationFieldValueType;
  caseSingleton: boolean;
};

export type ProposedCalculationTag = {
  id: string;
  field?: string;
  instance?: string;
};

const CASE_INSTANCE = "case";
const ITEM_INSTANCE = "item";

type TaggedFact = {
  factId: string;
  entityId: string;
  fieldId: string;
  instanceId: string;
  caseSingleton: boolean;
  valueType: FieldValueType;
  value: string;
  documentId: string;
  page: string;
  anchor: boolean;
  date: string;
  index: number;
};

function listedType(valueType: FieldValueType): CalculationFieldValueType | null {
  if (valueType === "DATE") return "DATE";
  if (valueType === "NUMBER") return "NUMBER";
  if (valueType === "TEXT") return "TEXT";
  return null;
}

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Every field an executable calculation reads, one row per tag. */
export function calculationFieldList(pack: CompiledDomainPack): CalculationField[] {
  const entities = new Map<string, { id: string; valueType: FieldValueType }[]>();
  for (const definition of pack.definitions) {
    if (definition.kind !== "entity") continue;
    entities.set(definition.id, definition.fields.map((field) => ({ id: field.id, valueType: field.valueType })));
  }
  const flags = new Map<string, { valueType: CalculationFieldValueType; label: string; singleton: boolean }>();
  for (const definition of pack.definitions) {
    if (definition.kind !== "calculation" || definition.state !== "EXECUTABLE") continue;
    for (const binding of calculationFieldBindings(definition.bindings)) {
      const field = entities.get(binding.entityId)?.find((item) => item.id === binding.fieldId);
      const valueType = field ? listedType(field.valueType) : null;
      if (!field || !valueType) continue;
      const tag = `${binding.entityId}.${binding.fieldId}`;
      const existing = flags.get(tag);
      const singleton = binding.caseSingleton === true;
      if (!existing) {
        flags.set(tag, { valueType, label: field.id, singleton });
        continue;
      }
      existing.singleton = existing.singleton && singleton;
    }
  }
  return [...flags.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([tag, row]) => ({ tag, label: row.label, valueType: row.valueType, caseSingleton: row.singleton }));
}

/** Field list for a pack source. An uncompilable source yields an empty list. */
export function calculationFieldsFor(source: DomainPackSource): CalculationField[] {
  const compiled = compileDomainPack(source);
  return compiled.ok ? calculationFieldList(compiled.value) : [];
}

function instanceLabel(raw: string | undefined): string {
  return collapse(raw ?? "").slice(0, 80);
}

const MONTH_NAME =
  "January|February|March|April|May|June|July|August|September|October|November|December|Sept|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec";
const MONTH_NUMBER: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sept: 9,
  sep: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

function isoDate(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  const fullYear = year < 100 ? 2000 + year : year;
  if (fullYear < 1000 || fullYear > 9999) return null;
  const iso = `${String(fullYear).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return calendarDayIndex(iso) === null ? null : iso;
}

function monthNumber(name: string): number | null {
  return MONTH_NUMBER[name.toLowerCase().replace(/\.$/, "")] ?? null;
}

/** Dates the written value and the quote share, each normalized to one ISO day. */
function datesIn(text: string, monthPrecision: boolean): string[] {
  type Hit = { start: number; end: number; iso: string };
  const hits: Hit[] = [];
  const add = (pattern: RegExp, toIso: (match: RegExpExecArray) => string | null) => {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      const iso = toIso(match);
      if (iso) hits.push({ start: match.index, end: match.index + match[0].length, iso });
      if (match[0].length === 0) pattern.lastIndex += 1;
    }
  };
  add(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (match) => isoDate(Number(match[1]), Number(match[2]), Number(match[3])));
  add(/\b(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/g, (match) => isoDate(Number(match[3]), Number(match[1]), Number(match[2])));
  add(/\b(\d{1,2})-(\d{1,2})-(\d{4})\b/g, (match) => isoDate(Number(match[3]), Number(match[1]), Number(match[2])));
  add(new RegExp(String.raw`\b(${MONTH_NAME})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b`, "gi"), (match) => {
    const month = monthNumber(match[1] ?? "");
    return month === null ? null : isoDate(Number(match[3]), month, Number(match[2]));
  });
  add(new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+(${MONTH_NAME})\.?,?\s+(\d{4})\b`, "gi"), (match) => {
    const month = monthNumber(match[2] ?? "");
    return month === null ? null : isoDate(Number(match[3]), month, Number(match[1]));
  });
  if (monthPrecision) {
    add(new RegExp(String.raw`\b(${MONTH_NAME})\.?\s+(\d{4})\b`, "gi"), (match) => {
      const month = monthNumber(match[1] ?? "");
      return month === null ? null : isoDate(Number(match[2]), month, 1);
    });
  }
  hits.sort((left, right) => left.start - right.start || right.end - left.end);
  const kept: string[] = [];
  let end = -1;
  for (const hit of hits) {
    if (hit.start < end) continue;
    kept.push(hit.iso);
    end = hit.end;
  }
  return kept;
}

function parseTaggedValue(valueType: CalculationFieldValueType, written: string, quote: string, label: string): string | null {
  const quotes = collapse(quote);
  if (quotes === "") return null;
  if (valueType === "DATE") {
    const writtenText = collapse(written);
    if (writtenText === "") return null;
    const monthPrecision = /\bmonth precision\b/i.test(label);
    const quoteDates = new Set(datesIn(quotes, monthPrecision));
    return datesIn(writtenText, monthPrecision).find((iso) => quoteDates.has(iso)) ?? null;
  }
  if (valueType === "NUMBER") {
    const match = written.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
    if (!match) return null;
    const number = match[0];
    if (!quotes.replace(/,/g, "").includes(number)) return null;
    return number;
  }
  const text = collapse(written);
  if (text === "" || !quotes.includes(text)) return null;
  return text;
}

function prefer(left: TaggedFact, right: TaggedFact): TaggedFact {
  if (left.anchor !== right.anchor) return left.anchor ? left : right;
  if (left.date !== right.date) return left.date > right.date ? left : right;
  return left.index <= right.index ? left : right;
}

export function reviewCalculationTags(input: {
  fields: readonly CalculationField[];
  proposals: readonly ProposedCalculationTag[];
  extractions: readonly DocExtraction[];
  documents: readonly { sourceDocumentId: string; role: string; date: string | null }[];
}): { accepted: TaggedFact[]; conflicts: { factIds: string[] }[] } {
  const byTag = new Map(input.fields.map((field) => [field.tag, field]));
  const facts = new Map<string, { written: string; quote: string; documentId: string; page: string }>();
  for (const extraction of input.extractions) {
    for (const fact of extraction.facts) {
      if (facts.has(fact.id)) continue;
      facts.set(fact.id, {
        written: fact.valueAsWritten,
        quote: fact.evidence.map((item) => item.quote).join("\n"),
        documentId: extraction.documentId,
        page: String(fact.evidence[0]?.page ?? ""),
      });
    }
  }
  const documents = new Map(
    input.documents.map((document) => [document.sourceDocumentId.toLowerCase(), document]),
  );
  const accepted: TaggedFact[] = [];
  const seen = new Set<string>();
  let index = 0;
  for (const proposal of input.proposals) {
    const id = proposal.id.trim();
    const tag = (proposal.field ?? "").trim();
    if (id === "" || tag === "" || seen.has(id)) continue;
    const field = byTag.get(tag);
    const source = facts.get(id);
    if (!field || !source) continue;
    const value = parseTaggedValue(field.valueType, source.written, source.quote, field.label);
    if (value === null) continue;
    seen.add(id);
    const dot = tag.indexOf(".");
    const entityId = tag.slice(0, dot);
    const fieldId = tag.slice(dot + 1);
    const document = documents.get(source.documentId.toLowerCase());
    const label = instanceLabel(proposal.instance);
    accepted.push({
      factId: id,
      entityId,
      fieldId,
      instanceId: field.caseSingleton ? CASE_INSTANCE : label || ITEM_INSTANCE,
      caseSingleton: field.caseSingleton,
      valueType: field.valueType,
      value,
      documentId: source.documentId,
      page: source.page,
      anchor: document?.role === "ANCHOR",
      date: document?.date ?? "",
      index,
    });
    index += 1;
  }
  const groups = new Map<string, TaggedFact[]>();
  for (const fact of accepted) {
    const key = `${fact.entityId}\0${fact.fieldId}\0${fact.instanceId}`;
    const group = groups.get(key);
    if (group) group.push(fact);
    else groups.set(key, [fact]);
  }
  const kept: TaggedFact[] = [];
  const conflicts: { factIds: string[] }[] = [];
  for (const group of groups.values()) {
    const winner = group.reduce(prefer);
    const same = group.filter((fact) => fact.value === winner.value);
    const rest = group.filter((fact) => fact.value !== winner.value);
    kept.push(...same);
    if (rest.length > 0) {
      conflicts.push({ factIds: [...new Set(group.map((fact) => fact.factId))].sort() });
    }
  }
  kept.sort((left, right) => left.index - right.index);
  return { accepted: kept, conflicts };
}

function scalarOf(fact: TaggedFact): VerifiedFact["value"] {
  if (fact.valueType === "DATE") return { valueType: "DATE", value: fact.value };
  if (fact.valueType === "NUMBER") return { valueType: "NUMBER", value: fact.value };
  return { valueType: "TEXT", value: fact.value };
}

function verifiedFacts(accepted: readonly TaggedFact[]): VerifiedFact[] {
  return accepted.map((fact) => ({
    id: fact.factId,
    status: "VERIFIED" as const,
    entityId: fact.entityId,
    instanceId: fact.instanceId,
    fieldId: fact.fieldId,
    value: scalarOf(fact),
    sourceRefs: [{ documentId: fact.documentId, ...(fact.page !== "" ? { page: fact.page } : {}) }],
  }));
}

function tagFromRequirement(requirement: string): string | null {
  if (!requirement.startsWith("field:")) return null;
  const body = requirement.slice("field:".length);
  const slash = body.indexOf("/");
  if (slash <= 0 || slash === body.length - 1) return null;
  return `${body.slice(0, slash)}.${body.slice(slash + 1)}`;
}

function missingTags(result: DomainRuleResult, pack: CompiledDomainPack, accepted: readonly TaggedFact[]): string[] {
  const definition = pack.definitions.find((item) => item.id === result.ruleId && item.kind === "calculation");
  if (!definition || definition.kind !== "calculation") return [];
  const instanceFor = (entityId: string): string | null =>
    result.instances.find((item) => item.entityId === entityId)?.instanceId ?? null;
  const present = new Set<string>();
  const absent = calculationFieldBindings(definition.bindings).flatMap((binding) => {
    const tag = `${binding.entityId}.${binding.fieldId}`;
    const instanceId = binding.caseSingleton === true ? CASE_INSTANCE : instanceFor(binding.entityId);
    const found = accepted.some(
      (fact) => fact.entityId === binding.entityId && fact.fieldId === binding.fieldId && (instanceId === null || fact.instanceId === instanceId),
    );
    if (found) present.add(tag);
    return found ? [] : [tag];
  });
  const fromEngine = result.missingRequirements.flatMap((requirement) => {
    const tag = tagFromRequirement(requirement);
    return tag ? [tag] : [];
  });
  return [...new Set([...absent, ...fromEngine])].filter((tag) => !present.has(tag)).sort();
}

function inputsFor(result: DomainRuleResult, pack: CompiledDomainPack, accepted: readonly TaggedFact[]): StudyCalculationInput[] {
  const definition = pack.definitions.find((item) => item.id === result.ruleId && item.kind === "calculation");
  if (!definition || definition.kind !== "calculation") return [];
  const inputs: StudyCalculationInput[] = [];
  for (const binding of calculationFieldBindings(definition.bindings)) {
    const instanceId = binding.caseSingleton === true
      ? CASE_INSTANCE
      : result.instances.find((item) => item.entityId === binding.entityId)?.instanceId;
    const fact = accepted.find(
      (item) =>
        item.entityId === binding.entityId &&
        item.fieldId === binding.fieldId &&
        item.instanceId === instanceId &&
        result.supportingFactIds.includes(item.factId),
    ) ?? accepted.find(
      (item) => item.entityId === binding.entityId && item.fieldId === binding.fieldId && item.instanceId === instanceId,
    );
    if (!fact) continue;
    inputs.push({ role: binding.role, value: fact.value, factId: fact.factId });
  }
  return inputs;
}

function conflictRows(study: CanonicalStudy, conflicts: readonly { factIds: string[] }[]): CanonicalConflict[] {
  const next = study.conflicts.map((conflict) => Number(/^C(\d+)$/.exec(conflict.id)?.[1] ?? 0));
  let number = next.length > 0 ? Math.max(...next) : 0;
  const added: CanonicalConflict[] = [];
  for (const conflict of conflicts) {
    if (conflict.factIds.length < 2) continue;
    number += 1;
    added.push({
      id: `C${number}`,
      statement: "Two documents state different values for one field.",
      factIds: conflict.factIds,
    });
  }
  return added;
}

/**
 * Runs the compiled pack's calculations on tagged facts and stores the rows on the study.
 * A pack that does not compile leaves the study unchanged.
 */
export function applyReadStudyCalculations(input: {
  source: DomainPackSource;
  study: CanonicalStudy;
  extractions: readonly DocExtraction[];
  proposals: readonly ProposedCalculationTag[];
}): CanonicalStudy {
  const compiled = compileDomainPack(input.source);
  if (!compiled.ok) return input.study;
  const pack = compiled.value;
  const fields = calculationFieldList(pack);
  const executableIds = pack.definitions.flatMap((definition) =>
    definition.kind === "calculation" && definition.state === "EXECUTABLE" ? [definition.id] : [],
  );
  const reviewed = reviewCalculationTags({
    fields,
    proposals: input.proposals,
    extractions: input.extractions,
    documents: input.study.documents.map((document) => ({
      sourceDocumentId: document.sourceDocumentId,
      role: document.role,
      date: document.date,
    })),
  });
  const evaluation = evaluateDomainRules(pack, {
    schema: VERIFIED_CASE_FACTS_SCHEMA,
    coverage: "COMPLETE",
    facts: verifiedFacts(reviewed.accepted),
    documents: [],
    relationships: [],
    conflicts: [],
  });
  const results = evaluation.ok
    ? evaluation.results.filter((result) => result.kind === "calculation" && executableIds.includes(result.ruleId))
    : [];
  const calculations: StudyCalculation[] = results.map((result) => {
    const computed = result.outcome === "COMPUTED" && result.computedValue !== undefined;
    const inputs = inputsFor(result, pack, reviewed.accepted);
    const missing = computed ? [] : missingTags(result, pack, reviewed.accepted);
    const inputFactIds = [...new Set(inputs.map((item) => item.factId).filter((id): id is string => !!id))].sort();
    const definition = pack.definitions.find((item) => item.id === result.ruleId);
    const definedUnit = definition?.kind === "calculation" ? definition.unit : undefined;
    const unit = computed ? storedCalculationUnit(result.computedUnit ?? "", definedUnit) : "";
    return {
      id: result.ruleId,
      value: computed ? result.computedValue ?? "" : "",
      ...(result.instanceId ? { instance: result.instanceId } : {}),
      outcome: result.outcome,
      ...(computed ? { computedValue: result.computedValue } : {}),
      ...(computed && unit !== "" ? { unit } : {}),
      ...(inputFactIds.length > 0 ? { inputFactIds } : {}),
      ...(missing.length > 0 ? { missingInputs: missing } : {}),
      ...(inputs.length > 0 ? { inputs } : {}),
    };
  });
  calculations.sort((left, right) => left.id.localeCompare(right.id) || (left.instance ?? "").localeCompare(right.instance ?? ""));
  const computedIds = new Set(calculations.filter((row) => row.outcome === "COMPUTED").map((row) => row.id));
  const missingInputsById: Record<string, string[]> = {};
  for (const row of calculations) {
    if (computedIds.has(row.id) || !row.missingInputs || row.missingInputs.length === 0) continue;
    missingInputsById[row.id] = [...new Set([...(missingInputsById[row.id] ?? []), ...row.missingInputs])].sort();
  }
  const added = conflictRows(input.study, reviewed.conflicts);
  return {
    ...input.study,
    ...(added.length > 0 ? { conflicts: [...input.study.conflicts, ...added] } : {}),
    ...(calculations.length > 0 ? { calculations } : {}),
    calculationSummary: {
      executable: executableIds.length,
      computed: computedIds.size,
      notEstablished: executableIds.length - computedIds.size,
      missingInputsById,
    },
  };
}

export function proposedTagsFrom(content: unknown): ProposedCalculationTag[] {
  if (!content || typeof content !== "object" || Array.isArray(content)) return [];
  const facts = (content as { facts?: unknown }).facts;
  if (!Array.isArray(facts)) return [];
  const tags: ProposedCalculationTag[] = [];
  for (const item of facts) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as { id?: unknown; field?: unknown; instance?: unknown };
    const id = typeof record.id === "string" ? record.id.trim() : "";
    if (id === "") continue;
    const field = typeof record.field === "string" ? record.field.trim() : "";
    const instance = typeof record.instance === "string" ? record.instance.trim() : "";
    tags.push({ id, ...(field !== "" ? { field } : {}), ...(instance !== "" ? { instance } : {}) });
  }
  return tags;
}
