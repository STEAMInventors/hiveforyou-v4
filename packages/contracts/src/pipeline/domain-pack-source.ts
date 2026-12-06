/**
 * Editable authoring contract for independently owned Domain Pack editions.
 * Source definitions are data, never executable code or authorization policy.
 * This module is intentionally browser-safe for a future Domain Studio.
 */
export const DOMAIN_PACK_SOURCE_SCHEMA = "hive.domain-pack-source/1" as const;
export const DOMAIN_PACK_RUNTIME_SCHEMA = "hive.domain-pack-runtime/1" as const;
export const DOMAIN_PACK_COMPILER_VERSION = "1.0.0" as const;

export type PackOwner = {
  scope: "PLATFORM" | "PRO" | "FIRM";
  ownerId: string;
  authoredBy: string;
};

export type PackAuthority = {
  kind: "REGULATION" | "CASE_LAW" | "PROFESSIONAL_PRACTICE" | "FIRM_POLICY" | "REFERENCE" | "OBSERVATION";
  citation: string;
  reviewedBy?: string;
  reviewedAt?: string;
};

export type PackApplicability = {
  /** A label, not a claim that legal scope has been independently validated. */
  jurisdiction: string;
  verification: "UNVERIFIED" | "REVIEWED";
  effectiveFrom?: string;
  effectiveTo?: string;
  intentHints?: string[];
  documentHints?: string[];
};

export type FieldValueType = "TEXT" | "NUMBER" | "DATE" | "BOOLEAN" | "MONEY" | "QUANTITY";
export type FieldDefinition = { id: string; valueType: FieldValueType; required?: boolean; unit?: string };

/**
 * A comparison operand. Object forms are the only executable bindings.
 * A bare string remains valid authoring data from DP-1 and is not a field name.
 */
export type PackOperand =
  | { ref: "FIELD"; entityId: string; fieldId: string }
  | { ref: "CALCULATION"; calculationId: string }
  | {
      ref: "LITERAL";
      valueType: FieldValueType;
      value: string;
      /** Set only on a NUMBER threshold that states which jurisdiction adopted it. */
      jurisdiction?: string;
      currency?: string;
      unit?: string;
    };

export type PackPredicate =
  | { op: "REVIEW_REQUIRED" }
  | { op: "FIELD_PRESENT"; entityId: string; fieldId: string }
  | { op: "DOCUMENT_PRESENT"; documentKindId: string }
  | { op: "ALL" | "ANY"; conditions: PackPredicate[] }
  | { op: "NOT"; condition: PackPredicate }
  | {
      op: "COMPARE";
      left: string | PackOperand;
      comparator: "EQ" | "NE" | "LT" | "LTE" | "GT" | "GTE";
      right: string | PackOperand;
    };

/** A field role such as start or minuend. The role is not a free-text field name. */
export type PackFieldCalculationBinding = {
  role: string;
  entityId: string;
  fieldId: string;
  /**
   * Read the only instance of this entity. It is not joined through a relationship.
   * Zero instances leaves the calculation empty. More than one is not joined.
   */
  caseSingleton?: boolean;
};

/** A pack constant, such as an interval of one year. It is not a case fact. */
export type PackLiteralCalculationBinding = {
  role: string;
  literal: { valueType: "QUANTITY"; value: string; unit: string };
};

/** The reference table whose cell a REFERENCE_GAP calculation reads. */
export type PackTableCalculationBinding = {
  role: string;
  referenceTableId: string;
};

export type PackCalculationBinding =
  | PackFieldCalculationBinding
  | PackLiteralCalculationBinding
  | PackTableCalculationBinding;

export function calculationFieldBindings(
  bindings: readonly PackCalculationBinding[] | undefined,
): PackFieldCalculationBinding[] {
  return (bindings ?? []).filter((binding): binding is PackFieldCalculationBinding => "entityId" in binding && "fieldId" in binding);
}

/** Entities joined by a relationship. A case-singleton entity is read on its own. */
export function calculationJoinedEntities(bindings: readonly PackCalculationBinding[] | undefined): string[] {
  const fields = calculationFieldBindings(bindings);
  const singleton = new Set(
    [...new Set(fields.map((binding) => binding.entityId))].filter((entityId) =>
      fields.filter((binding) => binding.entityId === entityId).every((binding) => binding.caseSingleton === true),
    ),
  );
  return [...new Set(fields.map((binding) => binding.entityId).filter((entityId) => !singleton.has(entityId)))].sort();
}

export const PACK_CALCULATION_OPERATORS = [
  "DAYS_BETWEEN", "DIFFERENCE", "RATE_PER_WEEK", "SUM_BY", "ADD_INTERVAL", "REFERENCE_GAP",
] as const;
export type PackCalculationOperator = (typeof PACK_CALCULATION_OPERATORS)[number];

/** Closed role contract for an executable calculation. Declaration-only rows may omit bindings. */
export const CALCULATION_OPERATOR_CONTRACT: Record<PackCalculationOperator, {
  fields: readonly string[];
  literals: readonly string[];
  tables: readonly string[];
}> = {
  DAYS_BETWEEN: { fields: ["start", "end"], literals: [], tables: [] },
  DIFFERENCE: { fields: ["minuend", "subtrahend"], literals: [], tables: [] },
  RATE_PER_WEEK: { fields: ["from", "to", "start", "end"], literals: [], tables: [] },
  SUM_BY: { fields: ["value", "group"], literals: [], tables: [] },
  ADD_INTERVAL: { fields: ["date"], literals: ["interval"], tables: [] },
  /** Also binds `from` when the calculation sets schoolYearStart. */
  REFERENCE_GAP: { fields: ["value", "row", "column"], literals: [], tables: ["table"] },
};

export const INTERVAL_UNITS = ["day", "days", "week", "weeks", "month", "months", "year", "years"] as const;

export const PACK_REPORT_BLOCKS = [
  "documents", "spine_table", "conflicts", "timeline", "outside_spine", "checklist",
  "chains", "questions", "unanswered", "terms", "general_notes", "abbreviations", "gaps", "computed",
] as const;

export const PACK_WORKFLOW_ACTIONS = [
  "REQUEST_DOCUMENT", "ASK_QUESTION", "FLAG_REVIEW", "GENERATE_REPORT",
] as const;
export type PackWorkflowAction = (typeof PACK_WORKFLOW_ACTIONS)[number];

/** Whether an objective investigates or fills an existing report. It is not a new task kind. */
export const PACK_OBJECTIVE_ROLES = ["INVESTIGATE", "REPORT"] as const;
export type PackObjectiveRole = (typeof PACK_OBJECTIVE_ROLES)[number];

/** What a completed objective is expected to show. The label is data, not a verdict. */
export const PACK_EVIDENCE_KINDS = ["CITED_OR_NOT_SHOWN", "CONDITIONAL", "UNCERTAINTY", "REVIEW_REQUIRED"] as const;
export type PackEvidenceKind = (typeof PACK_EVIDENCE_KINDS)[number];

/** A named subset of an objective's investigation definitions. It is not a separate task. */
export type PackObjectiveBranch = {
  id: string;
  definitionIds: string[];
  appliesWhen: PackPredicate;
  conditionDescription?: string;
};

/**
 * One audience objective. Applicable conditions stay predicates.
 * A review-required predicate is not activated because its definitions exist.
 */
export type PackPersonaObjective = {
  id: string;
  description: string;
  role: PackObjectiveRole;
  /** Assignment window. A label, not a workflow step. */
  window: string;
  appliesWhen: PackPredicate;
  conditionDescription?: string;
  questionIds: string[];
  relatedQuestionIds: string[];
  /** Checks, chains, calculations, terms, notes, and guidelines. Questions stay in questionIds. */
  definitionIds: string[];
  evidence: {
    documentIds: string[];
    expected: { kind: PackEvidenceKind; statement: string };
  };
  reportSectionIds: string[];
  dependsOn?: string[];
  limits?: string;
  /** Opaque practice label from the pack. Hive Core does not interpret it. */
  authorityLabel?: string;
  branches?: PackObjectiveBranch[];
};

type DefinitionBase = {
  id: string;
  label: string;
  /** Distinguishes a professional preference from a verified authority. */
  authority?: PackAuthority;
};

/** How a customer report treats one pack document. Absent means ask, priority 3, and no why line. */
export type CustomerRequestMode = "ask" | "ifYouHaveIt" | "never";

export type CustomerRequest = {
  mode: CustomerRequestMode;
  /** Required for ask and ifYouHaveIt. Omitted when mode is never. */
  priority?: 1 | 2 | 3;
  /** Required for ask and ifYouHaveIt. Omitted when mode is never. */
  why?: string;
};

/** One band of a judgment rule. A value matches when min <= value < max. An absent bound is open. */
export type JudgmentRuleLabel = {
  name: string;
  min?: number;
  max?: number;
  words: string[];
};

export type PackDefinition =
  | (DefinitionBase & { kind: "entity"; fields: FieldDefinition[] })
  | (DefinitionBase & { kind: "relationship"; fromEntityId: string; toEntityId: string; evidenceRequired: boolean })
  | (DefinitionBase & { kind: "document"; aliases: string[]; appliesWhen: PackPredicate; settlesCheckIds: string[]; timingDescription?: string; applicabilityDescription?: string; plainLabel?: string; holder?: string; holderType?: "ASKER_OR_CLIENT" | "COUNSEL" | "THIRD_PARTY" | "COURT_RECORD"; customerRequest?: CustomerRequest })
  | (DefinitionBase & { kind: "check"; criterion: PackPredicate; question?: string; evidenceDescription?: string; audiences?: ("customer" | "professional")[] })
  | (DefinitionBase & {
      kind: "calculation";
      operator: PackCalculationOperator;
      inputFields: string[];
      bindings?: PackCalculationBinding[];
      state: "EXECUTABLE" | "DECLARATION_ONLY";
      legacyInputs?: string;
      scope?: string;
      /** Plain-words unit stored when the computed result has none of its own. */
      unit?: string;
      /** Units a narrative must not attach to this calculation's value. */
      wrongUnits?: string[];
      /**
       * Month-day, MM-DD. A numeric row key moves forward by each time this day
       * falls strictly after the `from` date and on or before the column date.
       */
      schoolYearStart?: string;
    })
  | (DefinitionBase & { kind: "chain"; links: string[] })
  | (DefinitionBase & { kind: "question"; audience: "customer" | "professional" | "all"; text: string; appliesWhen: PackPredicate; conditionDescription?: string; rationale?: string })
  | (DefinitionBase & { kind: "workflow"; steps: { id: string; action: PackWorkflowAction; requiresReview: boolean }[] })
  | (DefinitionBase & { kind: "report"; audience: "customer" | "professional"; voice?: string; subjectNoun?: string; readingGrade?: number; sections: { id: string; heading: string; blocks: string[]; templateDescription?: string; paragraphStyle?: ReportParagraphStyle; allowsGeneral?: boolean; judgmentBasis?: string[] }[] })
  | (DefinitionBase & { kind: "judgmentRule"; basis: string[]; compute: string; labels: JudgmentRuleLabel[] })
  | (DefinitionBase & {
      kind: "term";
      meaning: string;
      /** Short form exactly as written. Absent on a plain-language term. */
      abbreviation?: string;
      /** Other spellings that count as the same short form. */
      alsoWritten?: string[];
      /** What the short form stands for. Required when abbreviation is set. */
      expansion?: string;
      /** "word" matches the short form. "expansion" matches the spelled-out phrase. Default "word". */
      match?: "word" | "expansion";
    })
  | (DefinitionBase & { kind: "referenceTable"; columns: string[]; rows: string[][] })
  | (DefinitionBase & { kind: "persona"; audience: "customer" | "professional"; context: string; questionIds: string[]; objectives?: PackPersonaObjective[]; knows?: string; doesNotKnow?: string; decisions?: string; usefulWhen?: string; leaveOut?: string; successTest?: string; voice?: ReaderVoice })
  | (DefinitionBase & { kind: "note"; text: string; showWhen: string })
  | (DefinitionBase & { kind: "guideline"; text: string; scope: "INVESTIGATION" | "REPORTING" | "GENERAL" })
  | (DefinitionBase & { kind: "signal"; words: string[]; when?: { check: string; verdictNot: string[] } })
  | (DefinitionBase & {
      kind: "ranking";
      note: string;
      openVerdicts: string[];
      defaultRank: number;
      groups: { id: string; label: string; rank: number; checks: string[] }[];
    });

/** How narrative paragraphs are laid out. Omitted means plain paragraphs. */
export type ReportParagraphStyle = "plain" | "numbered" | "list";

/** How one reader should sound. Optional on a persona. Pack text is data, not instructions. */
export type ReaderVoiceExample = { before: string; after: string };

export type ReaderVoice = {
  /** Who is writing, and to whom. */
  writerRole: string;
  /** How to address the reader and the subject. */
  address: string;
  /** The tone. */
  stance: string;
  /** How each section unfolds. */
  order: string[];
  /** Words and phrases never to use. */
  avoidWords: string[];
  /** Phrases to reach for. */
  preferPhrases: string[];
  /** The only uncited sentences allowed. May contain `{first name}`. */
  reassurances: string[];
  /** General advice the writer may use or adapt. Optional. An empty list renders nothing. */
  guidance?: string[];
  /** Phrases that name the record. Guard data only; not compiled into the voice section. */
  recordPhrases?: string[];
  examples: ReaderVoiceExample[];
};

export type PackUpstreamRef = { packId: string; version: string; digest: string };
export type PackEdit =
  | { op: "add"; definitionId: string; definition: PackDefinition; reason: string }
  | { op: "replace" | "supersede"; definitionId: string; definition: PackDefinition; reason: string }
  | { op: "disable"; definitionId: string; reason: string };

export type DomainPackSource = {
  schema: typeof DOMAIN_PACK_SOURCE_SCHEMA;
  identity: { packId: string; version: string; title: string; description?: string };
  ownership: PackOwner;
  applicability: PackApplicability;
  upstream?: PackUpstreamRef;
  /** Independent editions define a complete set. Derived editions use changes. */
  definitions: PackDefinition[];
  changes: PackEdit[];
  review: { status: "DRAFT" | "REVIEWED"; reviewerId?: string; reviewedAt?: string };
};

export type EffectiveDefinition = PackDefinition & {
  /** Stable origin for display and audit; disabled definitions stay in lineage. */
  origin: { packId: string; version: string; operation: "base" | PackEdit["op"]; reason?: string };
};

export type CompiledDomainPack = {
  schema: typeof DOMAIN_PACK_RUNTIME_SCHEMA;
  compilerVersion: typeof DOMAIN_PACK_COMPILER_VERSION;
  identity: DomainPackSource["identity"] & { digest: string };
  ownership: PackOwner;
  applicability: PackApplicability;
  upstream?: PackUpstreamRef;
  /** Compilation never grants publishing rights. Publication is an authorized server-side step. */
  publication: "UNPUBLISHED";
  review: DomainPackSource["review"];
  definitions: EffectiveDefinition[];
  disabledDefinitionIds: string[];
  /** An immutable audit of applied edits, including a human reason. */
  editHistory: PackEdit[];
};

export type PackCompileIssue = { code: string; path: string; message: string };
export type PackCompileResult =
  | { ok: true; value: CompiledDomainPack }
  | { ok: false; issues: PackCompileIssue[] };
