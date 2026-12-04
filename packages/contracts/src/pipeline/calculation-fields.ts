/**
 * Field tags for executable pack calculations, and the run that stores their results
 * on the canonical study. Field ids come from the pack.
 */

import type { CanonicalConflict, CanonicalStudy, StudyCalculation, StudyCalculationInput } from "./canonical-study-contracts";
import { compileDomainPack } from "./domain-pack-compiler";
import { calendarDayIndex, evaluateDomainRules, VERIFIED_CASE_FACTS_SCHEMA, type DomainRuleResult, type VerifiedFact } from "./domain-pack-rules";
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

function parseTaggedValue(valueType: CalculationFieldValueType, written: string, quote: string): string | null {
  const quotes = collapse(quote);
  if (quotes === "") return null;
  if (valueType === "DATE") {
    const iso = written.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null;
    if (!iso || calendarDayIndex(iso) === null || !quotes.includes(iso)) return null;
    return iso;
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
    const value = parseTaggedValue(field.valueType, source.written, source.quote);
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
    return {
      id: result.ruleId,
      value: computed ? result.computedValue ?? "" : "",
      ...(result.instanceId ? { instance: result.instanceId } : {}),
      outcome: result.outcome,
      ...(computed ? { computedValue: result.computedValue } : {}),
      ...(computed && result.computedUnit ? { unit: result.computedUnit } : {}),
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
