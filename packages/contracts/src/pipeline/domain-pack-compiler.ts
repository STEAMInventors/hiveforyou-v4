/**
 * DP-1 offline compiler. No DB access, model calls, evaluation or publication.
 * Pack authoring data is untrusted; fail closed on invalid definitions or edits.
 * Node-only on purpose: the source contract stays browser-safe for Domain Studio.
 */
import { createHash } from "node:crypto";
import { decimalFromPlain } from "../analysis/decimal-formula";
import {
  CALCULATION_OPERATOR_CONTRACT,
  DOMAIN_PACK_COMPILER_VERSION,
  DOMAIN_PACK_RUNTIME_SCHEMA,
  DOMAIN_PACK_SOURCE_SCHEMA,
  INTERVAL_UNITS,
  PACK_CALCULATION_OPERATORS,
  PACK_EVIDENCE_KINDS,
  PACK_OBJECTIVE_ROLES,
  PACK_REPORT_BLOCKS,
  PACK_WORKFLOW_ACTIONS,
  calculationFieldBindings,
  type CompiledDomainPack,
  type DomainPackSource,
  type EffectiveDefinition,
  type FieldValueType,
  type PackCalculationOperator,
  type PackCompileIssue,
  type PackCompileResult,
  type PackDefinition,
  type PackOperand,
  type PackPredicate,
} from "./domain-pack-source";
import { validateReaderVoice } from "./writer-voice";

const ID = /^[A-Za-z][A-Za-z0-9._:/-]{0,127}$/;
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const DIGEST = /^[a-f0-9]{64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_KINDS = new Set([
  "entity", "relationship", "document", "check", "calculation", "chain",
  "question", "workflow", "report", "term", "referenceTable", "persona", "note", "guideline", "judgmentRule",
  "signal", "ranking",
]);
const BLOCKS: ReadonlySet<string> = new Set(PACK_REPORT_BLOCKS);
const DEFINITION_KEYS: Record<string, readonly string[]> = {
  entity: ["fields"],
  relationship: ["fromEntityId", "toEntityId", "evidenceRequired"],
  document: ["aliases", "appliesWhen", "settlesCheckIds", "timingDescription", "applicabilityDescription", "plainLabel", "holder", "holderType", "customerRequest"],
  check: ["criterion", "question", "evidenceDescription", "audiences"],
  calculation: ["operator", "inputFields", "bindings", "state", "legacyInputs", "scope", "schoolYearStart", "unit", "wrongUnits"],
  chain: ["links"],
  question: ["audience", "text", "appliesWhen", "conditionDescription", "rationale"],
  workflow: ["steps"],
  report: ["audience", "sections", "voice", "subjectNoun", "readingGrade"],
  term: ["meaning", "abbreviation", "alsoWritten", "expansion", "match"],
  referenceTable: ["columns", "rows"],
  persona: ["audience", "context", "questionIds", "objectives", "knows", "doesNotKnow", "decisions", "usefulWhen", "leaveOut", "successTest", "voice"],
  note: ["text", "showWhen"],
  guideline: ["text", "scope"],
  judgmentRule: ["basis", "compute", "labels"],
  signal: ["words", "when"],
  ranking: ["note", "openVerdicts", "defaultRank", "groups"],
};

type ObjectMap = Record<string, unknown>;
const isObject = (v: unknown): v is ObjectMap => !!v && typeof v === "object" && !Array.isArray(v);
const nonempty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const unique = (items: readonly string[]): boolean => new Set(items).size === items.length;
const validDate = (v: unknown): boolean => typeof v === "string" && DATE.test(v) &&
  !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;

/** Canonical stable JSON is used for reproducible SHA-256 artifact identity. */
export function canonicalPackJson(input: unknown): string {
  if (Array.isArray(input)) return "[" + input.map(canonicalPackJson).join(",") + "]";
  if (input !== null && typeof input === "object") {
    const obj = input as ObjectMap;
    return "{" + Object.keys(obj).filter((k) => obj[k] !== undefined).sort()
      .map((k) => JSON.stringify(k) + ":" + canonicalPackJson(obj[k])).join(",") + "}";
  }
  return JSON.stringify(input);
}

export function packDigest(input: unknown): string {
  return createHash("sha256").update(canonicalPackJson(input), "utf8").digest("hex");
}

function issue(into: PackCompileIssue[], code: string, path: string, message: string): void {
  into.push({ code, path, message });
}

function exactKeys(value: ObjectMap, allowed: readonly string[], path: string, errors: PackCompileIssue[]): void {
  const set = new Set(allowed);
  for (const key of Object.keys(value)) {
    if (!set.has(key)) issue(errors, "unknown_field", path + "." + key, "Field is not part of the authoring contract.");
  }
}

function safeJson(value: unknown, errors: PackCompileIssue[], path = "$", depth = 0): void {
  if (depth > 24) { issue(errors, "unsafe_depth", path, "Maximum nesting depth exceeded."); return; }
  if (Array.isArray(value)) {
    if (value.length > 10000) issue(errors, "unsafe_size", path, "Array too large.");
    for (let i = 0; i < value.length; i++) safeJson(value[i], errors, path + "[" + i + "]", depth + 1);
  } else if (isObject(value)) {
    const keys = Object.keys(value);
    if (keys.length > 300) issue(errors, "unsafe_size", path, "Object too large.");
    for (const key of keys) {
      if (["__proto__", "constructor", "prototype"].includes(key)) {
        issue(errors, "unsafe_key", path + "." + key, "Prototype mutation keys are prohibited.");
      } else {
        safeJson(value[key], errors, path + "." + key, depth + 1);
      }
    }
  } else if (typeof value === "string") {
    if (value.length > 20000) issue(errors, "unsafe_size", path, "String too long.");
  } else if (value === null || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) {
    return;
  } else {
    issue(errors, "unsafe_value", path, "Only finite JSON values are allowed; executable content is prohibited.");
  }
}

const VALUE_TYPES = ["TEXT", "NUMBER", "DATE", "BOOLEAN", "MONEY", "QUANTITY"] as const;
const COMPARATORS = ["EQ", "NE", "LT", "LTE", "GT", "GTE"] as const;

function validateLiteralShape(raw: ObjectMap, path: string, errors: PackCompileIssue[]): void {
  const valueType = raw.valueType;
  if (!VALUE_TYPES.includes(valueType as (typeof VALUE_TYPES)[number]) || !nonempty(raw.value)) {
    issue(errors, "operand_literal", path, "Literal operand needs a value type and a value.");
    return;
  }
  const keys = valueType === "MONEY"
    ? ["ref", "valueType", "value", "currency", "jurisdiction"]
    : valueType === "QUANTITY"
      ? ["ref", "valueType", "value", "unit", "jurisdiction"]
      : ["ref", "valueType", "value", "jurisdiction"];
  exactKeys(raw, keys, path, errors);
  if (raw.jurisdiction !== undefined && valueType !== "NUMBER") {
    issue(errors, "operand_jurisdiction", path, "Only a numeric literal can carry a jurisdictional threshold.");
  } else if (raw.jurisdiction !== undefined && !nonempty(raw.jurisdiction)) {
    issue(errors, "operand_jurisdiction", path, "Jurisdictional threshold name must be nonblank.");
  }
  if (valueType === "NUMBER" && !decimalFromPlain(String(raw.value))) {
    issue(errors, "operand_literal", path, "Numeric literal is not an exact decimal.");
  }
  if (valueType === "DATE" && !validDate(raw.value)) {
    issue(errors, "operand_literal", path, "Date literal must be a real calendar date.");
  }
  if (valueType === "BOOLEAN" && raw.value !== "true" && raw.value !== "false") {
    issue(errors, "operand_literal", path, "Boolean literal must be true or false.");
  }
  if (valueType === "MONEY" && (!decimalFromPlain(String(raw.value)) || !/^[A-Z]{3}$/.test(String(raw.currency)))) {
    issue(errors, "operand_literal", path, "Money literal needs an exact amount and a currency code.");
  }
  if (valueType === "QUANTITY" && (!decimalFromPlain(String(raw.value)) || !nonempty(raw.unit))) {
    issue(errors, "operand_literal", path, "Quantity literal needs an exact amount and a unit.");
  }
}

/** A string operand is the DP-1 label. It is accepted and is not resolved to a field. */
function validateOperand(raw: unknown, path: string, errors: PackCompileIssue[]): void {
  if (typeof raw === "string") {
    if (!nonempty(raw)) issue(errors, "predicate_comparison", path, "Untyped comparison label must be nonblank.");
    return;
  }
  if (!isObject(raw)) {
    issue(errors, "operand_invalid", path, "Comparison operand must be a typed binding or a DP-1 label.");
    return;
  }
  if (raw.ref === "FIELD") {
    exactKeys(raw, ["ref", "entityId", "fieldId"], path, errors);
    if (!nonempty(raw.entityId) || !ID.test(String(raw.entityId)) || !nonempty(raw.fieldId) || !ID.test(String(raw.fieldId))) {
      issue(errors, "operand_binding", path, "Field operand needs an entity ID and a field ID.");
    }
    return;
  }
  if (raw.ref === "CALCULATION") {
    exactKeys(raw, ["ref", "calculationId"], path, errors);
    if (!nonempty(raw.calculationId) || !ID.test(String(raw.calculationId))) {
      issue(errors, "operand_binding", path, "Calculation operand needs a calculation ID.");
    }
    return;
  }
  if (raw.ref === "LITERAL") {
    validateLiteralShape(raw, path, errors);
    return;
  }
  issue(errors, "operand_invalid", path, "Unsupported operand binding.");
}

function validatePredicate(raw: unknown, path: string, errors: PackCompileIssue[], depth = 0): void {
  if (!isObject(raw) || depth > 10) {
    issue(errors, "predicate_invalid", path, "Expected a bounded typed predicate.");
    return;
  }
  switch (raw.op) {
    case "REVIEW_REQUIRED":
      exactKeys(raw, ["op"], path, errors);
      return;
    case "FIELD_PRESENT":
      exactKeys(raw, ["op", "entityId", "fieldId"], path, errors);
      if (!nonempty(raw.entityId) || !nonempty(raw.fieldId)) issue(errors, "predicate_binding", path, "Entity and field IDs required.");
      return;
    case "DOCUMENT_PRESENT":
      exactKeys(raw, ["op", "documentKindId"], path, errors);
      if (!nonempty(raw.documentKindId)) issue(errors, "predicate_binding", path, "Document kind ID required.");
      return;
    case "ALL":
    case "ANY":
      exactKeys(raw, ["op", "conditions"], path, errors);
      if (!Array.isArray(raw.conditions) || raw.conditions.length < 1 || raw.conditions.length > 32) {
        issue(errors, "predicate_children", path, "Expected 1–32 child predicates.");
      } else raw.conditions.forEach((v, i) => validatePredicate(v, path + ".conditions[" + i + "]", errors, depth + 1));
      return;
    case "NOT":
      exactKeys(raw, ["op", "condition"], path, errors);
      validatePredicate(raw.condition, path + ".condition", errors, depth + 1);
      return;
    case "COMPARE":
      exactKeys(raw, ["op", "left", "comparator", "right"], path, errors);
      if (!(COMPARATORS as readonly string[]).includes(String(raw.comparator))) {
        issue(errors, "predicate_comparison", path, "Unsupported comparator.");
      }
      if (typeof raw.left !== typeof raw.right) {
        issue(errors, "predicate_comparison", path, "Both comparison operands must be typed bindings, or both must be DP-1 labels.");
      }
      validateOperand(raw.left, path + ".left", errors);
      validateOperand(raw.right, path + ".right", errors);
      return;
    default:
      issue(errors, "predicate_operator", path, "Unsupported predicate operator.");
  }
}

const OBJECTIVE_DEFINITION_KINDS = new Set(["check", "chain", "calculation", "term", "note", "guideline"]);

const OBJECTIVE_KEYS = [
  "id", "description", "role", "window", "appliesWhen", "conditionDescription",
  "questionIds", "relatedQuestionIds", "definitionIds", "evidence", "reportSectionIds",
  "dependsOn", "limits", "authorityLabel", "branches",
] as const;
const OBJECTIVE_WINDOW = /^[a-z][a-z0-9-]{0,63}$/;
const EVIDENCE_KINDS: ReadonlySet<string> = new Set(PACK_EVIDENCE_KINDS);

function validatePersonaObjectives(raw: unknown, path: string, errors: PackCompileIssue[]): void {
  if (!Array.isArray(raw)) {
    issue(errors, "objective_invalid", path, "Persona objectives must be an array.");
    return;
  }
  const ids: string[] = [];
  raw.forEach((item, index) => {
    const at = path + "[" + index + "]";
    if (!isObject(item)) {
      issue(errors, "objective_invalid", at, "An objective must be an object.");
      return;
    }
    exactKeys(item, OBJECTIVE_KEYS, at, errors);
    if (!nonempty(item.id) || !ID.test(item.id)) issue(errors, "objective_invalid", at + ".id", "Objective ID is required.");
    else ids.push(item.id);
    if (!nonempty(item.description)) issue(errors, "objective_invalid", at + ".description", "Objective description is required.");
    if (!(PACK_OBJECTIVE_ROLES as readonly string[]).includes(String(item.role))) {
      issue(errors, "objective_invalid", at + ".role", "Objective role must be investigate or report.");
    }
    if (typeof item.window !== "string" || !OBJECTIVE_WINDOW.test(item.window)) {
      issue(errors, "objective_invalid", at + ".window", "Objective window must be a short label.");
    }
    validatePredicate(item.appliesWhen, at + ".appliesWhen", errors);
    if (item.conditionDescription !== undefined && typeof item.conditionDescription !== "string") {
      issue(errors, "objective_invalid", at + ".conditionDescription", "Condition description must be text.");
    }
    for (const key of ["questionIds", "relatedQuestionIds", "definitionIds", "reportSectionIds"] as const) {
      if (!Array.isArray(item[key]) || item[key].some((entry) => !nonempty(entry) || !ID.test(String(entry)))) {
        issue(errors, "objective_invalid", at + "." + key, "Objective references must be ID arrays.");
      } else if (!unique(item[key] as string[])) {
        issue(errors, "objective_invalid", at + "." + key, "Objective references must be unique.");
      }
    }
    if (!isObject(item.evidence)) {
      issue(errors, "objective_invalid", at + ".evidence", "Evidence requirements are required.");
    } else {
      exactKeys(item.evidence, ["documentIds", "expected"], at + ".evidence", errors);
      if (!Array.isArray(item.evidence.documentIds) || item.evidence.documentIds.some((entry) => !nonempty(entry) || !ID.test(String(entry)))) {
        issue(errors, "objective_invalid", at + ".evidence.documentIds", "Evidence documents must be an ID array.");
      } else if (!unique(item.evidence.documentIds as string[])) {
        issue(errors, "objective_invalid", at + ".evidence.documentIds", "Evidence documents must be unique.");
      }
      const expected = item.evidence.expected;
      if (!isObject(expected) || !EVIDENCE_KINDS.has(String(expected.kind)) || !nonempty(expected.statement)) {
        issue(errors, "objective_invalid", at + ".evidence.expected", "Evidence expectation needs a known kind and a statement.");
      } else exactKeys(expected, ["kind", "statement"], at + ".evidence.expected", errors);
    }
    if (item.dependsOn !== undefined) {
      if (!Array.isArray(item.dependsOn) || item.dependsOn.length === 0 || item.dependsOn.some((entry) => !nonempty(entry) || !ID.test(String(entry))) || !unique(item.dependsOn as string[])) {
        issue(errors, "objective_invalid", at + ".dependsOn", "Objective dependencies must be unique IDs.");
      }
    }
    if (item.limits !== undefined && !nonempty(item.limits)) issue(errors, "objective_invalid", at + ".limits", "Limits must be nonblank text.");
    if (item.authorityLabel !== undefined && (!nonempty(item.authorityLabel) || item.authorityLabel.length > 80)) {
      issue(errors, "objective_invalid", at + ".authorityLabel", "Authority label must be short text.");
    }
    if (item.branches !== undefined) {
      if (!Array.isArray(item.branches) || item.branches.length === 0) {
        issue(errors, "objective_invalid", at + ".branches", "Objective branches must be a non-empty array.");
      } else {
        const branchIds: string[] = [];
        item.branches.forEach((branch, branchIndex) => {
          const branchPath = at + ".branches[" + branchIndex + "]";
          if (!isObject(branch)) {
            issue(errors, "objective_invalid", branchPath, "A branch must be an object.");
            return;
          }
          exactKeys(branch, ["id", "definitionIds", "appliesWhen", "conditionDescription"], branchPath, errors);
          if (!nonempty(branch.id) || !ID.test(branch.id)) issue(errors, "objective_invalid", branchPath + ".id", "Branch ID is required.");
          else branchIds.push(branch.id);
          if (!Array.isArray(branch.definitionIds) || branch.definitionIds.length === 0 || branch.definitionIds.some((entry) => !nonempty(entry) || !ID.test(String(entry))) || !unique(branch.definitionIds as string[])) {
            issue(errors, "objective_invalid", branchPath + ".definitionIds", "A branch names a unique subset of investigation definitions.");
          }
          validatePredicate(branch.appliesWhen, branchPath + ".appliesWhen", errors);
          if (branch.conditionDescription !== undefined && typeof branch.conditionDescription !== "string") {
            issue(errors, "objective_invalid", branchPath + ".conditionDescription", "Branch condition description must be text.");
          }
        });
        if (!unique(branchIds)) issue(errors, "objective_invalid", at + ".branches", "Branch IDs must be unique.");
      }
    }
  });
  if (!unique(ids)) issue(errors, "objective_invalid", path, "Objective IDs must be unique on a persona.");
}

function validateCustomerRequest(raw: unknown, path: string, errors: PackCompileIssue[]): void {
  if (!isObject(raw)) {
    issue(errors, "document_customer_request", path, "customerRequest must be an object.");
    return;
  }
  const mode = raw.mode;
  if (mode !== "ask" && mode !== "ifYouHaveIt" && mode !== "never") {
    issue(errors, "document_customer_request", path, "customerRequest mode must be ask, ifYouHaveIt, or never.");
    return;
  }
  if (mode === "never") {
    exactKeys(raw, ["mode"], path, errors);
    return;
  }
  exactKeys(raw, ["mode", "priority", "why"], path, errors);
  if (raw.priority !== 1 && raw.priority !== 2 && raw.priority !== 3) {
    issue(errors, "document_customer_request", path, "customerRequest priority must be 1, 2, or 3.");
  }
  if (!nonempty(raw.why)) {
    issue(errors, "document_customer_request", path, "customerRequest why must be nonblank.");
  }
}

function rangesOverlap(
  left: { min?: number; max?: number },
  right: { min?: number; max?: number },
): boolean {
  const leftMin = left.min ?? Number.NEGATIVE_INFINITY;
  const leftMax = left.max ?? Number.POSITIVE_INFINITY;
  const rightMin = right.min ?? Number.NEGATIVE_INFINITY;
  const rightMax = right.max ?? Number.POSITIVE_INFINITY;
  return leftMin < rightMax && rightMin < leftMax;
}

function validateJudgmentRule(raw: ObjectMap, path: string, errors: PackCompileIssue[]): void {
  const basis = raw.basis;
  const labels = raw.labels;
  const compute = typeof raw.compute === "string" ? raw.compute.trim() : "";
  const match = /^DIFFERENCE\(\s*([^,\s]+)\s*,\s*([^)\s]+)\s*\)$/.exec(compute);
  if (!Array.isArray(basis) || basis.length < 2 || !basis.every((id) => nonempty(id)) || !match || match[1] !== basis[0] || match[2] !== basis[1]) {
    issue(errors, "judgment_rule_invalid", path, "A judgment rule names calculation ids and a difference of those ids in order.");
  }
  if (!Array.isArray(labels) || labels.length === 0) {
    issue(errors, "judgment_rule_invalid", path, "A judgment rule needs at least one label.");
    return;
  }
  const parsed: { min?: number; max?: number }[] = [];
  labels.forEach((label, index) => {
    const at = path + ".labels[" + index + "]";
    if (!isObject(label)) {
      issue(errors, "judgment_rule_invalid", at, "A label must be an object.");
      return;
    }
    exactKeys(label, ["name", "min", "max", "words"], at, errors);
    if (!nonempty(label.name) || !Array.isArray(label.words) || label.words.length === 0 || !label.words.every((word) => nonempty(word))) {
      issue(errors, "judgment_rule_invalid", at, "A label needs a name and at least one word.");
    }
    const bound = (value: unknown, key: string): number | undefined => {
      if (value === undefined) return undefined;
      if (typeof value !== "number" || !Number.isFinite(value)) {
        issue(errors, "judgment_rule_invalid", at + "." + key, "A label bound must be a finite number.");
        return undefined;
      }
      return value;
    };
    const min = bound(label.min, "min");
    const max = bound(label.max, "max");
    if (min !== undefined && max !== undefined && min >= max) {
      issue(errors, "judgment_rule_invalid", at, "A label's minimum must be below its maximum.");
    }
    parsed.push({ ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) });
  });
  for (let left = 0; left < parsed.length; left += 1) {
    for (let right = left + 1; right < parsed.length; right += 1) {
      if (rangesOverlap(parsed[left]!, parsed[right]!)) {
        issue(errors, "judgment_rule_invalid", path, "Judgment labels must not overlap.");
        return;
      }
    }
  }
}

function validateDefinition(raw: unknown, path: string, errors: PackCompileIssue[]): raw is PackDefinition {
  if (!isObject(raw)) { issue(errors, "definition_invalid", path, "Definition must be an object."); return false; }
  if (!nonempty(raw.id) || !ID.test(raw.id) || !nonempty(raw.label) || !VALID_KINDS.has(String(raw.kind))) {
    issue(errors, "definition_identity", path, "A stable ID, label, and supported kind are required.");
    return false;
  }
  exactKeys(raw, ["id", "kind", "label", "authority", ...DEFINITION_KEYS[String(raw.kind)]], path, errors);
  if (raw.authority !== undefined) {
    const a = raw.authority;
    if (!isObject(a) || !["REGULATION","CASE_LAW","PROFESSIONAL_PRACTICE","FIRM_POLICY","REFERENCE","OBSERVATION"].includes(String(a.kind)) || !nonempty(a.citation)) {
      issue(errors, "authority_invalid", path + ".authority", "Authority kind and citation are required.");
    } else {
      exactKeys(a, ["kind", "citation", "reviewedBy", "reviewedAt"], path + ".authority", errors);
      if (["REGULATION","CASE_LAW"].includes(String(a.kind)) &&
          (!nonempty(a.reviewedBy) || !validDate(a.reviewedAt))) {
        issue(errors, "authority_review_missing", path + ".authority", "Legal authority requires reviewer and review date.");
      }
    }
  }
  const a = (v: unknown): v is unknown[] => Array.isArray(v);
  const strArray = (v: unknown): v is string[] => a(v) && v.every((e) => nonempty(e));
  switch (raw.kind) {
    case "entity":
      if (!a(raw.fields) || !raw.fields.every((f) => isObject(f) && nonempty(f.id) && ID.test(f.id) &&
        ["TEXT","NUMBER","DATE","BOOLEAN","MONEY","QUANTITY"].includes(String(f.valueType)) &&
        (f.required === undefined || typeof f.required === "boolean") &&
        (f.unit === undefined || nonempty(f.unit)))) issue(errors, "entity_fields", path, "Invalid typed fields.");
      else {
        raw.fields.forEach((f, i) => exactKeys(f as ObjectMap, ["id","valueType","required","unit"], path + ".fields[" + i + "]", errors));
        if (!unique(raw.fields.map((f) => (f as {id:string}).id))) issue(errors, "duplicate_field", path, "Duplicate attribute ID.");
      }
      break;
    case "relationship":
      if (!nonempty(raw.fromEntityId) || !nonempty(raw.toEntityId) || typeof raw.evidenceRequired !== "boolean")
        issue(errors, "relationship_fields", path, "Endpoints and evidence policy required.");
      break;
    case "document":
      if (!strArray(raw.aliases) || !strArray(raw.settlesCheckIds)) issue(errors, "document_fields", path, "Aliases and check references must be arrays.");
      validatePredicate(raw.appliesWhen, path + ".appliesWhen", errors);
      if (raw.timingDescription !== undefined && typeof raw.timingDescription !== "string") issue(errors,"document_timing",path,"Invalid timing description.");
      if (raw.applicabilityDescription !== undefined && typeof raw.applicabilityDescription !== "string") issue(errors,"document_applicability",path,"Invalid applicability description.");
      if (raw.plainLabel !== undefined && !nonempty(raw.plainLabel)) issue(errors, "document_plain_label", path, "Plain label must be nonblank.");
      if (raw.holder !== undefined && !nonempty(raw.holder)) issue(errors, "document_holder", path, "Holder must be nonblank.");
      if (raw.holderType !== undefined && !["ASKER_OR_CLIENT", "COUNSEL", "THIRD_PARTY", "COURT_RECORD"].includes(String(raw.holderType))) {
        issue(errors, "document_holder_type", path, "Holder type is not one of the allowed values.");
      }
      if (raw.customerRequest !== undefined) validateCustomerRequest(raw.customerRequest, path + ".customerRequest", errors);
      break;
    case "check":
      validatePredicate(raw.criterion, path + ".criterion", errors);
      if (raw.question !== undefined && !nonempty(raw.question)) issue(errors, "check_question", path, "Question must be nonblank.");
      if (raw.audiences !== undefined && (!a(raw.audiences) || raw.audiences.length < 1 || raw.audiences.length > 2 ||
          !raw.audiences.every((item) => item === "customer" || item === "professional") ||
          !unique(raw.audiences as string[]))) {
        issue(errors, "check_audiences", path, "Audiences must be customer, professional, or both.");
      }
      break;
    case "calculation":
      if (!(PACK_CALCULATION_OPERATORS as readonly unknown[]).includes(raw.operator) ||
          !strArray(raw.inputFields) || !["EXECUTABLE", "DECLARATION_ONLY"].includes(String(raw.state)) ||
          (raw.state === "EXECUTABLE" && raw.inputFields.length === 0) ||
          (raw.state === "DECLARATION_ONLY" && !nonempty(raw.legacyInputs))) {
        issue(errors, "calculation_invalid", path, "Unsupported operator or incomplete calculation declaration.");
      }
      if (raw.schoolYearStart !== undefined && (raw.operator !== "REFERENCE_GAP" || !realMonthDay(raw.schoolYearStart))) {
        issue(errors, "calculation_invalid", path, "schoolYearStart must be a real month-day on a reference-gap calculation.");
      }
      if (raw.bindings !== undefined) validateCalculationBindings(raw, path, errors);
      else if (raw.state === "EXECUTABLE") issue(errors, "calculation_binding", path, "An executable calculation needs its operator bindings.");
      if (raw.scope !== undefined && typeof raw.scope !== "string") issue(errors,"calculation_scope",path,"Invalid calculation scope.");
      if (raw.unit !== undefined && !nonempty(raw.unit)) issue(errors, "calculation_unit", path, "A calculation unit must be plain words.");
      if (raw.wrongUnits !== undefined && (!Array.isArray(raw.wrongUnits) || !raw.wrongUnits.every((item) => nonempty(item)))) {
        issue(errors, "calculation_unit", path, "wrongUnits must be a list of plain words.");
      }
      break;
    case "chain":
      if (!strArray(raw.links) || raw.links.length === 0) issue(errors, "chain_invalid", path, "At least one link is required.");
      break;
    case "question":
      if (!["customer","professional","all"].includes(String(raw.audience)) || !nonempty(raw.text))
        issue(errors, "question_invalid", path, "Audience and question required.");
      validatePredicate(raw.appliesWhen, path + ".appliesWhen", errors);
      if (raw.conditionDescription !== undefined && typeof raw.conditionDescription !== "string") issue(errors,"question_condition",path,"Invalid condition description.");
      if (raw.rationale !== undefined && typeof raw.rationale !== "string") issue(errors,"question_rationale",path,"Invalid rationale.");
      break;
    case "workflow":
      if (!a(raw.steps) || !raw.steps.every((s) => isObject(s) && nonempty(s.id) &&
          (PACK_WORKFLOW_ACTIONS as readonly unknown[]).includes(s.action) && typeof s.requiresReview === "boolean")) {
        issue(errors, "workflow_unsafe_action", path, "Only allowlisted, review-controlled actions are permitted.");
      } else raw.steps.forEach((s, i) => exactKeys(s as ObjectMap, ["id","action","requiresReview"], path + ".steps[" + i + "]", errors));
      break;
    case "report":
      if (!["customer","professional"].includes(String(raw.audience)) || !a(raw.sections) ||
          !raw.sections.every((s) => isObject(s) && nonempty(s.id) && nonempty(s.heading) && strArray(s.blocks) &&
            s.blocks.every((b: string) => BLOCKS.has(b)) &&
            (s.templateDescription === undefined || typeof s.templateDescription === "string") &&
            (s.paragraphStyle === undefined || s.paragraphStyle === "plain" || s.paragraphStyle === "numbered" || s.paragraphStyle === "list") &&
            (s.allowsGeneral === undefined || typeof s.allowsGeneral === "boolean") &&
            (s.judgmentBasis === undefined || strArray(s.judgmentBasis)))) issue(errors, "report_invalid", path, "Report sections must use allowlisted blocks.");
      else raw.sections.forEach((s, i) => exactKeys(s as ObjectMap, ["id","heading","blocks","templateDescription","paragraphStyle","allowsGeneral","judgmentBasis"], path + ".sections[" + i + "]", errors));
      if (raw.voice !== undefined && typeof raw.voice !== "string") issue(errors,"report_voice",path,"Invalid report voice.");
      if (raw.subjectNoun !== undefined && !nonempty(raw.subjectNoun)) issue(errors, "report_subject_noun", path, "Subject noun must be nonblank.");
      if (raw.readingGrade !== undefined && (!Number.isInteger(raw.readingGrade) || (raw.readingGrade as number) < 1 || (raw.readingGrade as number) > 16)) {
        issue(errors, "report_reading_grade", path, "Reading grade must be a whole number from 1 to 16.");
      }
      break;
    case "term":
      if (!nonempty(raw.meaning)) issue(errors, "term_invalid", path, "Meaning required.");
      if (raw.abbreviation !== undefined && !nonempty(raw.abbreviation)) {
        issue(errors, "term_invalid", path, "Abbreviation must be the short form as written.");
      }
      if (raw.abbreviation !== undefined && !nonempty(raw.expansion)) {
        issue(errors, "term_invalid", path, "An abbreviation needs what it stands for.");
      }
      if (raw.expansion !== undefined && raw.abbreviation === undefined) {
        issue(errors, "term_invalid", path, "An expansion belongs on an abbreviation.");
      }
      if (raw.alsoWritten !== undefined && (!strArray(raw.alsoWritten) || !raw.alsoWritten.every((item) => nonempty(item)))) {
        issue(errors, "term_invalid", path, "Other spellings must be nonblank text.");
      }
      if (raw.match !== undefined && raw.match !== "word" && raw.match !== "expansion") {
        issue(errors, "term_invalid", path, "Match is word or expansion.");
      }
      break;
    case "referenceTable":
      if (!strArray(raw.columns) || !a(raw.rows) || !raw.rows.every((row) => a(row) &&
          row.length === (raw.columns as string[]).length && row.every((cell) => typeof cell === "string")))
        issue(errors, "reference_table_invalid", path, "Rows must match declared columns.");
      break;
    case "persona":
      if (!["customer","professional"].includes(String(raw.audience)) ||
          !nonempty(raw.context) || !strArray(raw.questionIds)) issue(errors, "persona_invalid", path, "Persona requires audience, context and question IDs.");
      for (const key of ["knows","doesNotKnow","decisions","usefulWhen","leaveOut","successTest"]) {
        if (raw[key] !== undefined && typeof raw[key] !== "string") issue(errors,"persona_profile",path+"."+key,"Invalid profile text.");
      }
      if (raw.objectives !== undefined) validatePersonaObjectives(raw.objectives, path + ".objectives", errors);
      if (raw.voice !== undefined) {
        for (const voiceIssue of validateReaderVoice(raw.voice)) {
          issue(errors, voiceIssue.code, path + ".voice", voiceIssue.message);
        }
      }
      break;
    case "note":
      if (!nonempty(raw.text) || !nonempty(raw.showWhen)) issue(errors, "note_invalid", path, "Note text and condition required.");
      break;
    case "guideline":
      if (!nonempty(raw.text) || !["GENERAL","INVESTIGATION","REPORTING"].includes(String(raw.scope)))
        issue(errors,"guideline_invalid",path,"Guideline text and scope required.");
      break;
    case "judgmentRule":
      validateJudgmentRule(raw, path, errors);
      break;
    case "signal":
      if (!strArray(raw.words)) issue(errors, "signal_invalid", path, "Signal words must be nonblank text.");
      if (raw.when !== undefined) {
        if (!isObject(raw.when)) issue(errors, "signal_invalid", path + ".when", "Signal condition must be an object.");
        else {
          exactKeys(raw.when, ["check", "verdictNot"], path + ".when", errors);
          if (!nonempty(raw.when.check) || !strArray(raw.when.verdictNot)) {
            issue(errors, "signal_invalid", path + ".when", "Signal condition needs a check and excluded verdicts.");
          }
        }
      }
      break;
    case "ranking":
      if (!nonempty(raw.note) || !strArray(raw.openVerdicts) || typeof raw.defaultRank !== "number" || !Number.isFinite(raw.defaultRank) || !a(raw.groups)) {
        issue(errors, "ranking_invalid", path, "A ranking needs a note, open verdicts, a default rank, and groups.");
      } else {
        raw.groups.forEach((group, index) => {
          const at = path + ".groups[" + index + "]";
          if (!isObject(group)) {
            issue(errors, "ranking_invalid", at, "A ranking group must be an object.");
            return;
          }
          exactKeys(group, ["id", "label", "rank", "checks"], at, errors);
          if (!nonempty(group.id) || !ID.test(String(group.id)) || !nonempty(group.label) || typeof group.rank !== "number" || !Number.isFinite(group.rank) || !strArray(group.checks)) {
            issue(errors, "ranking_invalid", at, "A ranking group needs an id, a label, a rank, and checks.");
          }
        });
      }
      break;
  }
  return true;
}

const NUMERIC_TYPES = new Set<FieldValueType>(["NUMBER", "MONEY", "QUANTITY"]);

/** MM-DD that occurs in some year. February 29 is allowed. */
function realMonthDay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.exec(value);
  if (!match) return false;
  const month = Number(match[1]);
  const day = Number(match[2]);
  const longest = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
  return day >= 1 && day <= longest;
}

function validateCalculationBindings(raw: ObjectMap, path: string, errors: PackCompileIssue[]): void {
  const operator = raw.operator as PackCalculationOperator;
  const contract = CALCULATION_OPERATOR_CONTRACT[operator];
  if (!Array.isArray(raw.bindings) || raw.bindings.length < 1 || raw.bindings.length > 8 || !contract) {
    issue(errors, "calculation_binding", path, "Calculation bindings do not match the operator.");
    return;
  }
  const roles: string[] = [];
  raw.bindings.forEach((binding, index) => {
    const at = path + ".bindings[" + index + "]";
    if (!isObject(binding) || !nonempty(binding.role) || !ID.test(String(binding.role))) {
      issue(errors, "calculation_binding", at, "Calculation binding role is invalid.");
      return;
    }
    const role = String(binding.role);
    roles.push(role);
    if ("referenceTableId" in binding) {
      exactKeys(binding, ["role", "referenceTableId"], at, errors);
      if (!nonempty(binding.referenceTableId) || !ID.test(String(binding.referenceTableId))) {
        issue(errors, "calculation_binding", at, "Reference-table binding needs a table ID.");
      }
      return;
    }
    if ("literal" in binding) {
      exactKeys(binding, ["role", "literal"], at, errors);
      const literal = binding.literal;
      if (!isObject(literal) || literal.valueType !== "QUANTITY" || !nonempty(literal.value) || !nonempty(literal.unit)) {
        issue(errors, "calculation_binding", at, "Interval binding needs a quantity and a unit.");
        return;
      }
      exactKeys(literal, ["valueType", "value", "unit"], at + ".literal", errors);
      const amount = decimalFromPlain(String(literal.value));
      const unit = String(literal.unit).trim().toLowerCase();
      if (!amount || amount.scale !== 0 || !(INTERVAL_UNITS as readonly string[]).includes(unit)) {
        issue(errors, "calculation_binding", at, "Interval must be a whole number of days, weeks, months, or years.");
      }
      return;
    }
    const fieldKeys = ["role", "entityId", "fieldId"];
    if (Object.prototype.hasOwnProperty.call(binding, "caseSingleton")) {
      exactKeys(binding, [...fieldKeys, "caseSingleton"], at, errors);
      if (binding.caseSingleton !== true) issue(errors, "calculation_binding", at, "A case-singleton binding is true or omitted.");
    } else exactKeys(binding, fieldKeys, at, errors);
    if (!nonempty(binding.entityId) || !ID.test(String(binding.entityId)) || !nonempty(binding.fieldId) || !ID.test(String(binding.fieldId))) {
      issue(errors, "calculation_binding", at, "Field binding needs an entity ID and a field ID.");
    }
  });
  if (!unique(roles)) issue(errors, "calculation_binding", path, "Calculation binding roles must be unique.");
  if (raw.state !== "EXECUTABLE" || !contract) return;
  const advance = operator === "REFERENCE_GAP" && realMonthDay(raw.schoolYearStart) ? ["from"] : [];
  const expected = [...contract.fields, ...advance, ...contract.literals, ...contract.tables].sort();
  const actual = [...roles].sort();
  if (expected.join("\0") !== actual.join("\0")) {
    issue(errors, "calculation_binding", path, operator + " bindings are exactly " + expected.join(", ") + ".");
  }
}

function fieldType(defs: Map<string, EffectiveDefinition>, entityId: string, fieldId: string): FieldValueType | null {
  const entity = defs.get(entityId);
  if (entity?.kind !== "entity") return null;
  return entity.fields.find((field) => field.id === fieldId)?.valueType ?? null;
}

function calculationValueType(defs: Map<string, EffectiveDefinition>, calculationId: string): FieldValueType | "UNSUPPORTED" | null {
  const calculation = defs.get(calculationId);
  if (calculation?.kind !== "calculation") return null;
  if (calculation.state !== "EXECUTABLE" || !calculation.bindings) return "UNSUPPORTED";
  const fields = calculationFieldBindings(calculation.bindings);
  const typed = (role: string) => {
    const binding = fields.find((item) => item.role === role);
    return binding ? fieldType(defs, binding.entityId, binding.fieldId) : null;
  };
  switch (calculation.operator) {
    case "DAYS_BETWEEN":
      return typed("start") === "DATE" && typed("end") === "DATE" ? "NUMBER" : "UNSUPPORTED";
    case "DIFFERENCE": {
      const left = typed("minuend");
      const right = typed("subtrahend");
      return left && left === right && NUMERIC_TYPES.has(left) ? left : "UNSUPPORTED";
    }
    case "RATE_PER_WEEK": {
      const from = typed("from");
      const to = typed("to");
      if (!from || from !== to || (from !== "NUMBER" && from !== "QUANTITY") || typed("start") !== "DATE" || typed("end") !== "DATE") return "UNSUPPORTED";
      return "NUMBER";
    }
    case "SUM_BY": {
      const value = typed("value");
      return value && NUMERIC_TYPES.has(value) && typed("group") === "TEXT" ? value : "UNSUPPORTED";
    }
    case "ADD_INTERVAL":
      return typed("date") === "DATE" ? "DATE" : "UNSUPPORTED";
    case "REFERENCE_GAP": {
      const value = typed("value");
      const column = typed("column");
      const columnOk = column === "TEXT" || column === "DATE";
      const from = typed("from");
      const fromOk = calculation.schoolYearStart ? from === "DATE" || from === "TEXT" : from === null;
      return value && NUMERIC_TYPES.has(value) && typed("row") === "TEXT" && columnOk && fromOk ? value : "UNSUPPORTED";
    }
    default:
      return "UNSUPPORTED";
  }
}

function operandValueType(defs: Map<string, EffectiveDefinition>, operand: string | PackOperand): FieldValueType | "UNTYPED" | "UNSUPPORTED" | null {
  if (typeof operand === "string") return "UNTYPED";
  if (operand.ref === "LITERAL") return operand.valueType;
  if (operand.ref === "FIELD") return fieldType(defs, operand.entityId, operand.fieldId);
  return calculationValueType(defs, operand.calculationId);
}

function validateReferences(defs: readonly EffectiveDefinition[], errors: PackCompileIssue[]): void {
  const byId = new Map(defs.map((d) => [d.id, d]));
  const objectives = new Map<string, string>();
  const rankedChecks = new Set<string>();
  function refs(defId: string, node: PackPredicate): void {
    if (node.op === "FIELD_PRESENT") {
      const entity = byId.get(node.entityId);
      if (entity?.kind !== "entity" || !entity.fields.some((f) => f.id === node.fieldId))
        issue(errors, "predicate_target_missing", defId, "Unknown entity field binding.");
    } else if (node.op === "DOCUMENT_PRESENT") {
      if (byId.get(node.documentKindId)?.kind !== "document")
        issue(errors, "predicate_target_missing", defId, "Unknown document kind binding.");
    } else if (node.op === "ALL" || node.op === "ANY") node.conditions.forEach((condition) => refs(defId, condition));
    else if (node.op === "NOT") refs(defId, node.condition);
    else if (node.op === "COMPARE") {
      for (const operand of [node.left, node.right]) {
        if (typeof operand === "string") continue;
        if (operand.ref === "FIELD" && !fieldType(byId, operand.entityId, operand.fieldId)) {
          issue(errors, "predicate_target_missing", defId, "Comparison field binding is not an effective field.");
        }
        if (operand.ref === "CALCULATION" && byId.get(operand.calculationId)?.kind !== "calculation") {
          issue(errors, "predicate_target_missing", defId, "Comparison calculation binding is not an effective calculation.");
        }
      }
      if (typeof node.left !== "string" && typeof node.right !== "string") {
        const leftType = operandValueType(byId, node.left);
        const rightType = operandValueType(byId, node.right);
        if (leftType && rightType && leftType !== "UNSUPPORTED" && rightType !== "UNSUPPORTED") {
          const ordered = node.comparator === "LT" || node.comparator === "LTE" || node.comparator === "GT" || node.comparator === "GTE";
          const equalityOnly = leftType === "TEXT" || leftType === "BOOLEAN";
          if (leftType !== rightType || (ordered && equalityOnly)) {
            issue(errors, "predicate_type_mismatch", defId, "Comparison operands do not have a comparable type.");
          }
        }
      }
    }
  }
  for (const def of defs) {
    if (def.kind === "relationship") {
      if (byId.get(def.fromEntityId)?.kind !== "entity" || byId.get(def.toEntityId)?.kind !== "entity")
        issue(errors, "relationship_target_missing", def.id, "Both endpoints must name effective entities.");
    }
    if (def.kind === "document") for (const id of def.settlesCheckIds) {
      if (byId.get(id)?.kind !== "check") issue(errors, "check_target_missing", def.id, "Document settles an unknown check: " + id);
    }
    if (def.kind === "persona") {
      for (const id of def.questionIds) {
        if (byId.get(id)?.kind !== "question") issue(errors, "question_target_missing", def.id, "Persona references unknown question: " + id);
      }
      for (const objective of def.objectives ?? []) {
        const prior = objectives.get(objective.id);
        if (prior) issue(errors, "duplicate_definition", objective.id, "Duplicate objective ID.");
        else if (byId.has(objective.id)) issue(errors, "duplicate_definition", objective.id, "Objective ID collides with a definition ID.");
        else objectives.set(objective.id, def.id);
        const personaQuestions = new Set(def.questionIds);
        for (const id of objective.questionIds) {
          const question = byId.get(id);
          if (question?.kind !== "question" || !personaQuestions.has(id) || (question.audience !== "all" && question.audience !== def.audience)) {
            issue(errors, "objective_reference_missing", objective.id, "Objective question is not on this persona: " + id);
          }
        }
        for (const id of objective.relatedQuestionIds) {
          if (byId.get(id)?.kind !== "question") issue(errors, "objective_reference_missing", objective.id, "Related question is unknown: " + id);
        }
        for (const id of objective.definitionIds) {
          const kind = byId.get(id)?.kind;
          if (!kind || !OBJECTIVE_DEFINITION_KINDS.has(kind)) {
            issue(errors, "objective_reference_missing", objective.id, "Investigation reference is unknown: " + id);
          }
        }
        for (const id of objective.evidence.documentIds) {
          if (byId.get(id)?.kind !== "document") issue(errors, "objective_reference_missing", objective.id, "Evidence document is unknown: " + id);
        }
        const reports = defs.filter((item) => item.kind === "report" && item.audience === def.audience);
        const holders = new Set<string>();
        for (const id of objective.reportSectionIds) {
          const holder = reports.find((report) => report.kind === "report" && report.sections.some((section) => section.id === id));
          if (!holder) issue(errors, "objective_reference_missing", objective.id, "Report section is unknown for this audience: " + id);
          else holders.add(holder.id);
        }
        if (holders.size > 1) issue(errors, "objective_reference_missing", objective.id, "Report sections must belong to one report.");
        refs(objective.id, objective.appliesWhen);
        for (const branch of objective.branches ?? []) {
          for (const id of branch.definitionIds) {
            if (!objective.definitionIds.includes(id)) {
              issue(errors, "objective_reference_missing", objective.id, "Branch reference is outside the objective: " + id);
            }
          }
          refs(objective.id, branch.appliesWhen);
        }
      }
    }
    if (def.kind === "calculation" && def.bindings) {
      for (const binding of def.bindings) {
        if ("referenceTableId" in binding) {
          if (byId.get(binding.referenceTableId)?.kind !== "referenceTable") {
            issue(errors, "calculation_binding_missing", def.id, "Calculation table binding is not an effective reference table.");
          }
          continue;
        }
        if ("literal" in binding) continue;
        const boundType = fieldType(byId, binding.entityId, binding.fieldId);
        if (!boundType) issue(errors, "calculation_binding_missing", def.id, "Calculation binding does not name an effective field.");
      }
      if (def.state === "EXECUTABLE" && calculationValueType(byId, def.id) === "UNSUPPORTED") {
        issue(errors, "calculation_binding_type", def.id, "Executable calculation bindings do not have a supported type.");
      }
      if (def.operator === "SUM_BY") {
        const fields = calculationFieldBindings(def.bindings);
        const entities = new Set(fields.map((binding) => binding.entityId));
        if (fields.length > 0 && entities.size !== 1) {
          issue(errors, "calculation_binding_type", def.id, "SUM_BY value and group must be fields of one entity.");
        }
      }
    }
    if (def.kind === "check" || def.kind === "document" || def.kind === "question") {
      refs(def.id, def.kind === "check" ? def.criterion : def.appliesWhen);
    }
    if (def.kind === "judgmentRule") {
      for (const id of def.basis) {
        if (byId.get(id)?.kind !== "calculation") {
          issue(errors, "judgment_rule_invalid", def.id, "Judgment rule basis is not an effective calculation: " + id);
        }
      }
    }
    if (def.kind === "signal" && def.when && byId.get(def.when.check)?.kind !== "check") {
      issue(errors, "check_target_missing", def.id, "Signal condition names an unknown check: " + def.when.check);
    }
    if (def.kind === "ranking") {
      if (byId.get(def.note)?.kind !== "note") issue(errors, "note_target_missing", def.id, "Ranking names an unknown note: " + def.note);
      const groupIds = new Set<string>();
      for (const group of def.groups) {
        if (groupIds.has(group.id)) issue(errors, "duplicate_definition", group.id, "Duplicate ranking group ID.");
        groupIds.add(group.id);
        for (const id of group.checks) {
          if (byId.get(id)?.kind !== "check") issue(errors, "check_target_missing", def.id, "Ranking group names an unknown check: " + id);
          if (rankedChecks.has(id)) issue(errors, "ranking_invalid", def.id, "A check is in two ranking groups: " + id);
          rankedChecks.add(id);
        }
      }
    }
    if (def.kind === "report") {
      const allowed = new Set(["calculation", "check", "chain", "note", "referenceTable"]);
      for (const section of def.sections) {
        for (const id of section.judgmentBasis ?? []) {
          if (id === "rankGroup:*") continue;
          const kind = byId.get(id)?.kind;
          if (!kind || !allowed.has(kind)) {
            issue(errors, "judgment_basis_unknown", def.id, "Judgment basis is not an effective definition: " + id);
          }
        }
      }
    }
  }
  for (const def of defs) {
    if (def.kind !== "persona" || !def.objectives) continue;
    for (const objective of def.objectives) {
      for (const dependency of objective.dependsOn ?? []) {
        if (dependency === objective.id || !objectives.has(dependency)) {
          issue(errors, "objective_reference_missing", objective.id, "Objective dependency is unknown: " + dependency);
        }
      }
    }
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const dependsOn = new Map<string, readonly string[]>();
  for (const def of defs) {
    if (def.kind !== "persona" || !def.objectives) continue;
    for (const objective of def.objectives) dependsOn.set(objective.id, objective.dependsOn ?? []);
  }
  function walk(id: string, stack: string[]): void {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      issue(errors, "objective_cycle", id, "Objective dependencies cycle: " + [...stack, id].join(" -> "));
      return;
    }
    visiting.add(id);
    for (const next of dependsOn.get(id) ?? []) if (dependsOn.has(next)) walk(next, [...stack, id]);
    visiting.delete(id);
    visited.add(id);
  }
  for (const id of [...dependsOn.keys()].sort()) walk(id, []);
}

function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeDeep(child);
    Object.freeze(value);
  }
  return value;
}

/**
 * Compiles one immutable effective snapshot. A derived edition may have one
 * exact digest-pinned upstream; no floating/latest lookup or implicit rebase.
 * Caller must enforce edit/publish permissions separately: ownership in a
 * submitted file is an assertion, not authorization.
 */
export function compileDomainPack(raw: unknown, upstream?: CompiledDomainPack): PackCompileResult {
  const errors: PackCompileIssue[] = [];
  safeJson(raw, errors);
  if (!isObject(raw)) return { ok: false, issues: errors.concat([{code:"source_invalid",path:"$",message:"Expected an object."}]) };
  exactKeys(raw, ["schema","identity","ownership","applicability","upstream","definitions","changes","review"], "$", errors);
  if (raw.schema !== DOMAIN_PACK_SOURCE_SCHEMA) issue(errors, "schema_invalid", "$.schema", "Unsupported authoring schema.");
  const identity = raw.identity;
  if (!isObject(identity) || !nonempty(identity.packId) || !ID.test(identity.packId) ||
      !nonempty(identity.version) || !VERSION.test(identity.version) || !nonempty(identity.title)) {
    issue(errors, "identity_invalid", "$.identity", "Pack ID, semantic version and title required.");
  } else exactKeys(identity, ["packId","version","title","description"], "$.identity", errors);
  const owner = raw.ownership;
  if (!isObject(owner) || !["PLATFORM","PRO","FIRM"].includes(String(owner.scope)) ||
      !nonempty(owner.ownerId) || !nonempty(owner.authoredBy)) issue(errors, "ownership_invalid", "$.ownership", "Owner scope, ID and author required.");
  else exactKeys(owner, ["scope","ownerId","authoredBy"], "$.ownership", errors);
  const applicability = raw.applicability;
  if (!isObject(applicability) || !nonempty(applicability.jurisdiction) ||
      !["REVIEWED","UNVERIFIED"].includes(String(applicability.verification))) {
    issue(errors, "applicability_invalid", "$.applicability", "Jurisdiction and review state required.");
  } else {
    exactKeys(applicability, ["jurisdiction","verification","effectiveFrom","effectiveTo","intentHints","documentHints"], "$.applicability", errors);
    if ((applicability.effectiveFrom !== undefined && !validDate(applicability.effectiveFrom)) ||
        (applicability.effectiveTo !== undefined && !validDate(applicability.effectiveTo)) ||
        (validDate(applicability.effectiveFrom) && validDate(applicability.effectiveTo) &&
          String(applicability.effectiveFrom) > String(applicability.effectiveTo))) {
      issue(errors, "applicability_dates", "$.applicability", "Invalid effective date interval.");
    }
    if ((applicability.intentHints !== undefined && (!Array.isArray(applicability.intentHints) || !applicability.intentHints.every(nonempty))) ||
        (applicability.documentHints !== undefined && (!Array.isArray(applicability.documentHints) || !applicability.documentHints.every(nonempty)))) {
      issue(errors, "applicability_hints", "$.applicability", "Match hints must be nonempty strings.");
    }
  }
  const review = raw.review;
  if (!isObject(review) || !["DRAFT","REVIEWED"].includes(String(review.status))) {
    issue(errors, "review_invalid", "$.review", "Review status required.");
  } else {
    exactKeys(review, ["status","reviewerId","reviewedAt"], "$.review", errors);
    if (review.status === "REVIEWED" && (!nonempty(review.reviewerId) || !validDate(review.reviewedAt)))
      issue(errors, "review_missing", "$.review", "Reviewed editions require a reviewer and date.");
  }
  if (!Array.isArray(raw.definitions) || !Array.isArray(raw.changes))
    issue(errors, "definitions_invalid", "$", "Definitions and edits must be arrays.");
  if (Array.isArray(raw.definitions)) raw.definitions.forEach((d, i) => validateDefinition(d, "$.definitions[" + i + "]", errors));

  const base = raw.upstream;
  if (base !== undefined) {
    if (!isObject(base) || !nonempty(base.packId) || !nonempty(base.version) ||
        !VERSION.test(base.version) || !nonempty(base.digest) || !DIGEST.test(base.digest)) {
      issue(errors, "upstream_ref_invalid", "$.upstream", "Pinned upstream ID, version and SHA-256 required.");
    } else {
      exactKeys(base, ["packId","version","digest"], "$.upstream", errors);
      if (!upstream || upstream.identity.packId !== base.packId ||
          upstream.identity.version !== base.version || upstream.identity.digest !== base.digest) {
        issue(errors, "upstream_digest_mismatch", "$.upstream", "The precise immutable upstream artifact was not provided.");
      }
      if (identity && isObject(identity) && identity.packId === base.packId)
        issue(errors, "edition_identity_conflict", "$.identity.packId", "Derived edition must have its own Pack ID.");
    }
    if (Array.isArray(raw.definitions) && raw.definitions.length > 0)
      issue(errors, "derived_definitions", "$.definitions", "Derived editions may only use ID-addressed changes.");
  } else if (upstream) {
    issue(errors, "unexpected_upstream", "$.upstream", "Source does not declare the provided base.");
  } else if (Array.isArray(raw.changes) && raw.changes.length > 0) {
    issue(errors, "independent_changes", "$.changes", "Independent source must declare definitions directly.");
  }

  if (Array.isArray(raw.changes)) raw.changes.forEach((change, i) => {
    const path = "$.changes[" + i + "]";
    if (!isObject(change) || !["add","replace","supersede","disable"].includes(String(change.op)) ||
        !nonempty(change.definitionId) || !ID.test(change.definitionId) || !nonempty(change.reason)) {
      issue(errors, "change_invalid", path, "Edit requires operation, stable definition ID and reason.");
      return;
    }
    exactKeys(change, change.op === "disable" ? ["op","definitionId","reason"] : ["op","definitionId","reason","definition"], path, errors);
    if (change.op !== "disable") {
      if (validateDefinition(change.definition, path + ".definition", errors) &&
          (change.definition as PackDefinition).id !== change.definitionId)
        issue(errors, "change_id_mismatch", path, "Edited definition ID must match its target ID.");
    }
  });
  if (errors.length) return { ok: false, issues: errors };

  const source = raw as unknown as DomainPackSource;
  const definitions = new Map<string, EffectiveDefinition>();
  const disabled = new Set<string>(upstream?.disabledDefinitionIds ?? []);
  if (upstream) for (const d of upstream.definitions) definitions.set(d.id, structuredClone(d));
  else for (const d of source.definitions) {
    if (definitions.has(d.id)) issue(errors, "duplicate_definition", d.id, "Duplicate stable definition ID.");
    definitions.set(d.id, { ...structuredClone(d), origin: {packId:source.identity.packId,version:source.identity.version,operation:"base"} });
  }
  const touched = new Set<string>();
  for (const edit of source.changes) {
    if (touched.has(edit.definitionId)) issue(errors, "multiple_edits", edit.definitionId, "Only one edit per stable ID in an edition.");
    touched.add(edit.definitionId);
    const prior = definitions.get(edit.definitionId);
    if (edit.op === "add" && (prior || disabled.has(edit.definitionId)))
      issue(errors, "edit_conflict", edit.definitionId, "Cannot add an existing/disabled definition.");
    if (edit.op !== "add" && !prior)
      issue(errors, "edit_target_missing", edit.definitionId, "Edit target is absent from the upstream snapshot.");
    if (edit.op !== "disable") {
      if (prior && prior.kind !== edit.definition.kind)
        issue(errors, "edit_type_change", edit.definitionId, "A stable definition cannot change kind.");
      definitions.set(edit.definitionId, {
        ...structuredClone(edit.definition),
        origin: {packId:source.identity.packId,version:source.identity.version,operation:edit.op,reason:edit.reason},
      });
    } else if (prior) {
      definitions.delete(edit.definitionId);
      disabled.add(edit.definitionId);
    }
  }
  if (errors.length) return { ok: false, issues: errors };
  const effective = [...definitions.values()].sort((a,b)=>a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  validateReferences(effective, errors);
  if (errors.length) return { ok: false, issues: errors };
  const material = {
    schema: DOMAIN_PACK_RUNTIME_SCHEMA,
    compilerVersion: DOMAIN_PACK_COMPILER_VERSION,
    identity: source.identity,
    ownership: source.ownership,
    applicability: source.applicability,
    ...(source.upstream ? {upstream:source.upstream} : {}),
    publication: "UNPUBLISHED" as const,
    review: source.review,
    definitions: effective,
    disabledDefinitionIds: [...disabled].sort(),
    editHistory: [...(upstream?.editHistory ?? []), ...source.changes],
  };
  return {ok:true,value:freezeDeep({
    ...material,
    identity: {...source.identity,digest:packDigest(material)},
  })};
}
