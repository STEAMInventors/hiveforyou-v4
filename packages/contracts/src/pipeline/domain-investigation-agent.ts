/**
 * One pinned-rebuild investigation ledger.
 * The model may read bounded pages and propose mappings, roles, measurements, assessments,
 * open determinations, conflicts, gaps, and answers. This ledger admits a factual proposal
 * only when the catalog id, extraction fact, and written value already exist.
 * It does not compute a day count, a checklist verdict, or a canonical study.
 */
import type { StudyAgentToolCall } from "../analysis/study-agent";
import type { AuthorizedDocument } from "./domain-investigation-binder";
import type { DomainInvestigationPlan } from "./domain-investigation-plan";
import {
  DomainMappingLedger,
  type MappingWindow,
  selectMappingWindows,
} from "./domain-mapping-agent";
import { PROPOSE_FIELD_DESCRIPTION, PROPOSE_FIELD_PARAMETERS } from "./investigation-field-contract";
import type { CompiledDomainPack } from "./domain-pack-source";
import type { DocExtraction, ExtractionFact } from "./extraction-contracts";
import {
  containsRecordExcerpt,
  controlledVocabularyOf,
  fieldMappingRequestLeaksRecordText,
  normalizeQuoteText,
  recordStringLeaks,
} from "./verify-quotes";

export { DOMAIN_INVESTIGATION_PROMPT_ID, DOMAIN_INVESTIGATION_PROMPT_V2_ID } from "./domain-investigation-prompt";
export const INVESTIGATION_WINDOW_SCHEMA = "hive.field-mapping-window/1" as const;
/** Catalog questions sent with one window. A later window carries the next batch. */
export const INVESTIGATION_QUESTIONS_PER_WINDOW = 8;

export const INVESTIGATION_AGENT_TOOL_NAMES = [
  "search_case",
  "read_pages",
  "propose_field",
  "propose_relationship",
  "propose_document_role",
  "propose_measurement",
  "propose_assessment",
  "propose_determination",
  "propose_conflict",
  "propose_gap",
  "propose_answer",
  "finish_investigation",
] as const;
export type InvestigationAgentToolName = (typeof INVESTIGATION_AGENT_TOOL_NAMES)[number];

export const INVESTIGATION_REJECTION_CODES = [
  "unknown_tool",
  "invalid_arguments",
  "unknown_catalog_id",
  "unknown_fact",
  "unauthorized_evidence",
  "invented_value",
  "duplicate_fact",
  "instance_entity_conflict",
  "mapping_incomplete",
  "mapping_finished",
  "investigation_incomplete",
  "tool_call_conflict",
  "too_many_calls",
  "no_tool_call",
  "quote_not_on_page",
  "unknown_question",
  "page_not_authorized",
] as const;
export type InvestigationRejectionCode = (typeof INVESTIGATION_REJECTION_CODES)[number];

const REJECTION_CODES = new Set<string>(INVESTIGATION_REJECTION_CODES);
const TOOL_NAMES = new Set<string>(INVESTIGATION_AGENT_TOOL_NAMES);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const ROLES = new Set(["ANCHOR", "SUPPORTING", "REFERENCE"]);
const MEASUREMENT_ROLES = new Set(["BASELINE", "TARGET", "ACTUAL"]);
const AUDIENCES = new Set(["customer", "professional", "all"]);
const GAP_KINDS = new Set(["MISSING_DOCUMENT", "MISSING_INFORMATION"]);
const CLOSED_LEGAL = /\b(violation|illegal|the school must|the agency must)\b/i;

export type InvestigationAgentToolDefinition = {
  type: "function";
  function: { name: InvestigationAgentToolName; description: string; parameters: Record<string, unknown> };
};

const str = (description: string, maxLength = 128) => ({ type: "string", description, maxLength });
const closed = (properties: Record<string, unknown>, required: readonly string[]) => ({
  type: "object",
  properties,
  required: [...required],
  additionalProperties: false,
});

export const INVESTIGATION_AGENT_TOOLS: readonly InvestigationAgentToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "search_case",
      description: "Find authorized pages and return the verified extraction ids on those pages, with semantic labels. The result is not a quotation and does not include page text.",
      parameters: closed({ query: str("Words to find.", 200), documentId: str("Optional document id.") }, ["query"]),
    },
  },
  {
    type: "function",
    function: {
      name: "read_pages",
      description: "Locate up to three authorized pages from one document and return the verified extraction ids on those pages. Page text is not returned.",
      parameters: closed(
        {
          documentId: str("Document id from the manifest."),
          startPage: { type: "integer", minimum: 1 },
          endPage: { type: "integer", minimum: 1 },
        },
        ["documentId", "startPage", "endPage"],
      ),
    },
  },
  {
    type: "function",
    function: {
      name: "propose_field",
      description: PROPOSE_FIELD_DESCRIPTION,
      parameters: PROPOSE_FIELD_PARAMETERS,
    },
  },
  {
    type: "function",
    function: {
      name: "propose_relationship",
      description: "Offer one extracted fact as evidence for one catalog relationship. Do not conclude that it holds.",
      parameters: closed(
        {
          documentId: str("Document id of the fact."),
          extractionFactId: str("Fact id from the window."),
          relationshipId: str("Relationship id from the window."),
          fromInstanceId: str("Instance id for the from entity."),
          toInstanceId: str("Instance id for the to entity."),
        },
        ["documentId", "extractionFactId", "relationshipId", "fromInstanceId", "toInstanceId"],
      ),
    },
  },
  {
    type: "function",
    function: {
      name: "propose_document_role",
      description: "Propose ANCHOR, SUPPORTING, or REFERENCE for one document. Cite the extraction fact that supports the role. Do not copy a withheld quotation. Hive recovers it. A page number alone is not support.",
      parameters: closed(
        {
          documentId: str("Document id."),
          role: { type: "string", enum: ["ANCHOR", "SUPPORTING", "REFERENCE"] },
          page: { type: "integer", minimum: 1 },
          extractionFactId: str("Extraction fact id that supports this role."),
          quote: str("Optional. Omit it when the quotation is withheld.", 500),
        },
        ["documentId", "role", "page"],
      ),
    },
  },
  {
    type: "function",
    function: {
      name: "propose_measurement",
      description: "Label an already accepted numeric fact as BASELINE, TARGET, or ACTUAL. The field name must say the same role.",
      parameters: closed(
        {
          documentId: str("Document id."),
          extractionFactId: str("Accepted fact id."),
          role: { type: "string", enum: ["BASELINE", "TARGET", "ACTUAL"] },
        },
        ["documentId", "extractionFactId", "role"],
      ),
    },
  },
  {
    type: "function",
    function: {
      name: "propose_assessment",
      description: "Propose an evidence-backed analytical statement. Cite accepted fact ids. Do not state a legal conclusion.",
      parameters: closed(
        {
          statement: str("The analytical statement.", 500),
          factIds: { type: "array", items: str("Accepted fact id."), maxItems: 8 },
        },
        ["statement", "factIds"],
      ),
    },
  },
  {
    type: "function",
    function: {
      name: "propose_determination",
      description: "Record a question a professional still has to decide. It stays open and is not a finding.",
      parameters: closed({ statement: str("The open question.", 500) }, ["statement"]),
    },
  },
  {
    type: "function",
    function: {
      name: "propose_conflict",
      description: "Propose that two accepted facts disagree. Hive publishes it only when they are different values of the same field.",
      parameters: closed(
        {
          statement: str("What disagrees.", 500),
          factIds: { type: "array", items: str("Fact id."), minItems: 2, maxItems: 4 },
        },
        ["statement", "factIds"],
      ),
    },
  },
  {
    type: "function",
    function: {
      name: "propose_gap",
      description: "Propose a missing named record, or missing information on a record that is already present.",
      parameters: closed(
        {
          kind: { type: "string", enum: ["MISSING_DOCUMENT", "MISSING_INFORMATION"] },
          statement: str("What is missing.", 500),
          documentKindId: str("Catalog document id, when the gap is a missing record."),
          entityId: str("Entity id, when a field on a present record is blank."),
          fieldId: str("Field id, when a field on a present record is blank."),
        },
        ["kind", "statement"],
      ),
    },
  },
  {
    type: "function",
    function: {
      name: "propose_answer",
      description: "Answer one catalog question, or one question from the person's request. Cite accepted fact ids, or state uncertainty. Do not claim a search that has not run.",
      parameters: closed(
        {
          questionId: str("Catalog question id, or intent:<n> for a question in the request."),
          audience: { type: "string", enum: ["customer", "professional", "all"] },
          factIds: { type: "array", items: str("Accepted fact id."), maxItems: 8 },
          uncertainty: str("Say what the pages do not settle. Empty when the facts answer it.", 300),
        },
        ["questionId", "audience", "factIds"],
      ),
    },
  },
  {
    type: "function",
    function: {
      name: "finish_investigation",
      description: "Finish after the windows are investigated. Requires at least one accepted field.",
      parameters: closed({ ready: { type: "boolean", description: "True when investigation should stop." } }, ["ready"]),
    },
  },
];

export type DocumentRoleProposal = {
  documentId: string;
  role: "ANCHOR" | "SUPPORTING" | "REFERENCE";
  page: number;
  quote: string;
};
export type MeasurementProposal = {
  documentId: string;
  extractionFactId: string;
  role: "BASELINE" | "TARGET" | "ACTUAL";
};
export type AssessmentProposal = { statement: string; factIds: string[] };
export type DeterminationProposal = { statement: string };
export type ConflictProposal = { statement: string; factIds: string[] };
export type GapProposal = {
  kind: "MISSING_DOCUMENT" | "MISSING_INFORMATION";
  statement: string;
  documentKindId?: string;
  entityId?: string;
  fieldId?: string;
};
export type AnswerProposal = {
  questionId: string;
  audience: "customer" | "professional" | "all";
  factIds: string[];
  uncertainty?: string;
};

export type CoordinatedInvestigationRecord = {
  intentText: string;
  documentRoles: DocumentRoleProposal[];
  measurements: MeasurementProposal[];
  assessments: AssessmentProposal[];
  determinations: DeterminationProposal[];
  conflicts: ConflictProposal[];
  gaps: GapProposal[];
  answers: AnswerProposal[];
  /** Pages returned by read_pages. Absent on a record built without the ledger. */
  examinedPages?: readonly { documentId: string; page: number }[];
  /** Question ids included in a window that was actually sent. Absent when no schedule was armed. */
  shownQuestionIds?: readonly string[];
};

type ObjectMap = Record<string, unknown>;
type ToolResult = { toolCallId: string; ok: boolean; content: string };

const isObject = (value: unknown): value is ObjectMap => !!value && typeof value === "object" && !Array.isArray(value);

class InvestigationRejection extends Error {
  constructor(
    readonly code: InvestigationRejectionCode,
    message: string,
    /** A completeness refusal is ordinary control flow. It does not spend the invalid-call budget. */
    readonly countsAsInvalid = true,
  ) {
    super(message);
  }
}

function refuse(code: InvestigationRejectionCode, message: string, countsAsInvalid = true): never {
  throw new InvestigationRejection(code, message, countsAsInvalid);
}

function intentQuestionTexts(text: string): string[] {
  return text.split("?").map((part) => part.trim()).filter((part) => part.length >= 8).map((part) => `${part}?`);
}

function intentQuestionCount(text: string): number {
  return intentQuestionTexts(text).length;
}

const SEARCH_CLAIM = /\bsearch(?:ed|ing)?\b|\bnot found\b/i;
const SEMANTIC_CONTROL = /[\u0000-\u001F\u007F]/;
const DISCOVERY_FACT_CAP = 32;

export type DiscoveredExtraction = {
  documentId: string;
  extractionFactId: string;
  page: number;
  subject?: string;
  attribute?: string;
  category?: string;
};

function identifier(value: unknown): string | null {
  return typeof value === "string" && ID_PATTERN.test(value) ? value : null;
}

export type InvestigationCompletionCounts = {
  unpresentedWindows: number;
  documentsWithoutRole: number;
  unreadAnchorPages: number;
  unansweredShownQuestions: number;
  unansweredIntentQuestions: number;
  unverifiableFacts: number;
};

/** Privacy-safe blocker counts. Ids, quotes, page text, and prompt text are not included. */
export function formatInvestigationCompletionSummary(counts: InvestigationCompletionCounts | null | undefined): string | null {
  if (!counts) return null;
  const pairs: [string, number][] = [
    ["unverifiable_facts", counts.unverifiableFacts],
    ["documents_without_role", counts.documentsWithoutRole],
    ["unread_anchor_pages", counts.unreadAnchorPages],
    ["unanswered_shown_questions", counts.unansweredShownQuestions],
    ["unanswered_intent_questions", counts.unansweredIntentQuestions],
    ["unpresented_windows", counts.unpresentedWindows],
  ];
  const chosen: string[] = [];
  for (const [code, count] of pairs) {
    if (!Number.isInteger(count) || count <= 0) continue;
    const piece = `${code}:${Math.min(9999, count)}`;
    const next = chosen.length === 0 ? piece : `${chosen.join(",")},${piece}`;
    if (next.length > 120) break;
    chosen.push(piece);
  }
  return chosen.length === 0 ? null : chosen.join(",");
}

const RECOVERY_CODES = new Set<string>([
  "unauthorized_evidence",
  "duplicate_fact",
  "quote_not_on_page",
  "invented_value",
  "invalid_arguments",
  "unknown_fact",
  "unknown_catalog_id",
  "unknown_question",
  "page_not_authorized",
  "instance_entity_conflict",
  "mapping_incomplete",
  "unknown_tool",
  "tool_call_conflict",
  "too_many_calls",
]);

function listIds(ids: readonly string[]): string {
  const shown = ids.slice(0, 8);
  const extra = ids.length > 8 ? ` and ${ids.length - 8} more` : "";
  return `${shown.join(", ")}${extra}`;
}

export function formatInvestigationRejectionSummary(counts: Readonly<Record<string, number>> | null | undefined): string | null {
  if (!counts) return null;
  const entries = Object.entries(counts)
    .filter(([code, count]) => REJECTION_CODES.has(code) && Number.isInteger(count) && count > 0)
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]));
  if (entries.length === 0) return null;
  return entries.map(([code, count]) => `${code}:${Math.min(9999, count)}`).join(",").slice(0, 120);
}

export function measurementRoleForField(entityLabel: string, fieldId: string): MeasurementProposal["role"] | null {
  const field = fieldId.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  if (/\bbaseline\b/.test(field)) return "BASELINE";
  if (/\btarget\b/.test(field)) return "TARGET";
  if (/\b(actual|observed|measured)\b/.test(field)) return "ACTUAL";
  if (/\bprogress\b/.test(entityLabel.toLowerCase()) && /\bvalue\b/.test(field)) return "ACTUAL";
  return null;
}

type CatalogSlice = {
  questions: { id: string; audience: string; text: string }[];
  checks: { id: string; label: string }[];
  documents: { id: string; label: string; aliases: string[] }[];
  personas: { id: string; audience: string; questionIds: string[] }[];
  chains: { id: string; label: string; links: string[] }[];
  calculations: { id: string; label: string; operator: string; state: string }[];
};

function catalogSlice(pack: CompiledDomainPack): CatalogSlice {
  const questions = pack.definitions.flatMap((definition) =>
    definition.kind === "question" ? [{ id: definition.id, audience: definition.audience, text: definition.text }] : []);
  const checks = pack.definitions.flatMap((definition) =>
    definition.kind === "check" ? [{ id: definition.id, label: definition.label }] : []);
  const documents = pack.definitions.flatMap((definition) =>
    definition.kind === "document" ? [{ id: definition.id, label: definition.label, aliases: definition.aliases }] : []);
  const personas = pack.definitions.flatMap((definition) =>
    definition.kind === "persona" ? [{ id: definition.id, audience: definition.audience, questionIds: definition.questionIds }] : []);
  const chains = pack.definitions.flatMap((definition) =>
    definition.kind === "chain" ? [{ id: definition.id, label: definition.label, links: definition.links }] : []);
  const calculations = pack.definitions.flatMap((definition) =>
    definition.kind === "calculation"
      ? [{ id: definition.id, label: definition.label, operator: definition.operator, state: definition.state }]
      : []);
  return { questions, checks, documents, personas, chains, calculations };
}

export type InvestigationWindow = MappingWindow & { readonly slice: CatalogSlice };

/**
 * Mapping windows plus enough later windows that every catalog question is in some batch.
 * A question past `window count × INVESTIGATION_QUESTIONS_PER_WINDOW` still gets a window.
 */
export function selectInvestigationWindows(input: {
  plan: Pick<DomainInvestigationPlan, "tasks">;
  pack: CompiledDomainPack;
  extractions: readonly DocExtraction[];
}): InvestigationWindow[] {
  const slice = catalogSlice(input.pack);
  const mapped = selectMappingWindows(input);
  const questionWindows = Math.ceil(slice.questions.length / INVESTIGATION_QUESTIONS_PER_WINDOW);
  const count = Math.max(mapped.length, questionWindows, 1);
  const windows: MappingWindow[] = mapped.map((window) => ({ ...window }));
  while (windows.length < count) {
    windows.push({ index: windows.length, count, fields: [], relationships: [], facts: [] });
  }
  return windows.map((window, index) => ({ ...window, index, count, slice }));
}

export function renderInvestigationWindow(input: {
  window: InvestigationWindow;
  extractions: readonly DocExtraction[];
  intentText: string;
}): Record<string, unknown> {
  const { window, extractions, intentText } = input;
  const start = window.index;
  const size = INVESTIGATION_QUESTIONS_PER_WINDOW;
  const intentQuestions = intentQuestionTexts(intentText).map((question, index) => ({
    id: `intent:${index + 1}`,
    question,
  }));
  const questions = window.slice.questions.slice(start * size, start * size + size).map((item) => ({
    id: item.id,
    audience: item.audience,
    question: item.text,
  }));
  const checks = window.slice.checks.slice(start * 8, start * 8 + 8).map((check) => ({ id: check.id, label: check.label }));
  const documents = window.slice.documents.slice(start * 8, start * 8 + 8);
  const chains = window.slice.chains.slice(start * 8, start * 8 + 8);
  const calculations = window.slice.calculations.slice(start * 8, start * 8 + 8);
  const manifest = [...extractions]
    .sort((left, right) => left.documentId.localeCompare(right.documentId))
    .map((extraction) => ({
      documentId: extraction.documentId,
      fileName: extraction.fileName,
      documentType: extraction.document.documentType,
      pageCount: extraction.coverage.pageCount,
    }));
  const referencedDocuments = [...extractions]
    .sort((left, right) => left.documentId.localeCompare(right.documentId))
    .flatMap((extraction) => extraction.referencedDocuments.map((item) => ({
      documentId: extraction.documentId,
      description: item.description,
      page: item.page,
    })));
  const blankFields = [...extractions]
    .sort((left, right) => left.documentId.localeCompare(right.documentId))
    .flatMap((extraction) => extraction.emptyFields.map((item) => ({
      documentId: extraction.documentId,
      label: item.label,
      page: item.page,
    })));
  return {
    schema: INVESTIGATION_WINDOW_SCHEMA,
    windowIndex: window.index,
    windowCount: window.count,
    instruction: "Investigate this subset. The person's request still governs. Search and page reads return extraction ids, not page text. Propose a field without copying the written value. Do not finish because some fields were accepted. Answer every request question, then every catalog question shown here, before leaving this window. Cite an accepted fact id when that fact supports the answer. Otherwise state the uncertainty. Do not invent an answer. Do not say the pages were searched unless search_case or read_pages has already run. Do not state a legal conclusion or a progress result without a later measurement.",
    intent: intentText.slice(0, 2000),
    intentQuestions,
    ...(window.index === 0 ? { personas: window.slice.personas.slice(0, 6) } : {}),
    manifest,
    questions,
    checks,
    documentKinds: documents,
    chains,
    calculations,
    referencedDocuments,
    blankFields,
    fields: window.fields,
    relationships: window.relationships,
    facts: window.facts,
  };
}

function quoteOnPage(pages: readonly AuthorizedDocument[], documentId: string, pageNumber: number, quote: string): boolean {
  const document = pages.find((item) => item.documentId === documentId);
  const page = document?.pages.find((item) => item.pageNumber === pageNumber);
  if (!page) return false;
  const needle = normalizeQuoteText(quote);
  return needle.length > 0 && normalizeQuoteText(page.text).includes(needle);
}

export class CoordinatedInvestigationLedger {
  private readonly mapping: DomainMappingLedger;
  private readonly calls = new Map<string, { name: string; arguments: string; result: ToolResult }>();
  private readonly rejectionCountsByCode = new Map<string, number>();
  private readonly turnRejectionCounts = new Map<string, number>();
  private readonly documentRoles: DocumentRoleProposal[] = [];
  private readonly measurements: MeasurementProposal[] = [];
  private readonly assessments: AssessmentProposal[] = [];
  private readonly determinations: DeterminationProposal[] = [];
  private readonly conflicts: ConflictProposal[] = [];
  private readonly gaps: GapProposal[] = [];
  private readonly answers: AnswerProposal[] = [];
  private readonly pagesRead = new Set<string>();
  private readonly evidenceKeys = new Set<string>();
  private readonly discovered = new Map<string, DiscoveredExtraction>();
  private readonly presentedWindows = new Set<number>();
  private readonly shownQuestionIds = new Set<string>();
  private readonly windowQuestionIds = new Map<number, readonly string[]>();
  private corpusExamined = false;
  private vocabulary: ReadonlySet<string> | null = null;
  private schedule: { windowCount: number; documentIds: ReadonlySet<string> } | null = null;
  private scheduleError = "The investigation has no schedule.";
  private toolCallCount = 0;
  private invalidCallCount = 0;
  private invalidBudgetCount = 0;
  private inTurn = false;
  private turnHasRejection = false;
  private readonly questionIds: Set<string>;
  private readonly fieldRoles: Map<string, MeasurementProposal["role"] | null>;

  constructor(
    runId: string,
    private readonly pack: CompiledDomainPack,
    private readonly extractions: readonly DocExtraction[],
    private readonly pages: readonly AuthorizedDocument[],
    private readonly intentText: string,
  ) {
    this.mapping = new DomainMappingLedger(runId, pack, extractions, pages);
    this.questionIds = new Set(pack.definitions.flatMap((definition) => definition.kind === "question" ? [definition.id] : []));
    this.fieldRoles = new Map();
    for (const definition of pack.definitions) {
      if (definition.kind !== "entity") continue;
      for (const field of definition.fields) {
        this.fieldRoles.set(`${definition.id}\0${field.id}`, measurementRoleForField(definition.label, field.id));
      }
    }
  }

  get finished(): boolean {
    return this.mapping.finished;
  }

  get toolCalls(): number {
    return this.toolCallCount;
  }

  get invalidCalls(): number {
    return this.invalidCallCount;
  }

  get invalidBudgetUsed(): number {
    return this.invalidBudgetCount;
  }

  get acceptedFieldCount(): number {
    return this.mapping.acceptedFieldCount;
  }

  get lastTurnRejectionCounts(): Record<string, number> {
    return Object.fromEntries(this.turnRejectionCounts);
  }

  /** A rejected call the model can correct or skip without leaving this window. A later-window finish refusal is not one. */
  lastTurnNeedsRecovery(): boolean {
    for (const [code, count] of this.turnRejectionCounts) {
      if (count > 0 && RECOVERY_CODES.has(code)) return true;
    }
    return false;
  }

  completionCounts(): InvestigationCompletionCounts {
    const gaps = this.completionGaps();
    return {
      unpresentedWindows: gaps.unpresentedWindows,
      documentsWithoutRole: gaps.documentsWithoutRole.length,
      unreadAnchorPages: gaps.unreadAnchorPages.length,
      unansweredShownQuestions: gaps.unansweredShownQuestions.length,
      unansweredIntentQuestions: gaps.unansweredIntentQuestions.length,
      unverifiableFacts: this.mapping.unverifiableFactCount,
    };
  }

  /** Source-safe unfinished work for the model. Quotes, page text, prompts, and values are omitted. */
  completionFeedback(): string | null {
    const gaps = this.completionGaps();
    if (gaps.scheduleError) return gaps.scheduleError;
    const parts: string[] = [];
    if (gaps.unpresentedWindows > 0) {
      parts.push(`${gaps.unpresentedWindows} later investigation ${gaps.unpresentedWindows === 1 ? "window has" : "windows have"} not been examined.`);
    }
    if (gaps.documentsWithoutRole.length > 0) {
      parts.push(`Manifest documents with no evidence-backed role: ${listIds(gaps.documentsWithoutRole)}.`);
    }
    if (gaps.unreadAnchorPages.length > 0) {
      const shown = gaps.unreadAnchorPages.slice(0, 8).map((item) => `${item.documentId} page ${item.page}`);
      const extra = gaps.unreadAnchorPages.length > 8 ? ` and ${gaps.unreadAnchorPages.length - 8} more` : "";
      parts.push(`An anchor page has not been read: ${shown.join(", ")}${extra}.`);
    }
    if (gaps.unansweredShownQuestions.length > 0) {
      parts.push(`Questions with no answer or uncertainty: ${listIds(gaps.unansweredShownQuestions)}.`);
    }
    if (gaps.unansweredIntentQuestions.length > 0) {
      parts.push(`A question from the request has no facts and no uncertainty: ${listIds(gaps.unansweredIntentQuestions)}.`);
    }
    const unverifiable = this.mapping.unverifiableFactIds();
    const unverifiableNote = unverifiable.length === 0
      ? ""
      : ` Saved extraction quotations that do not verify, leave unmapped: ${listIds(unverifiable)}. Do not propose them again.`;
    if (parts.length === 0) {
      const ready = "The completion checks are done. Call finish_investigation with ready true.";
      return unverifiable.length === 0 ? ready : `${unverifiableNote.trim()} ${ready}`;
    }
    return `Phase F is still open. ${parts.join(" ")} Call finish_investigation with ready true only after these are done. Accepted fields do not close the investigation.${unverifiableNote}`;
  }

  /**
   * Arms the Phase F gate for this ledger execution. A missing or invalid schedule
   * refuses every later tool call. The document ids must be exactly the authorized pages.
   */
  armCompletion(input: { windowCount: number; documentIds: readonly string[] }): boolean {
    const authorized = new Set(this.pages.map((document) => document.documentId));
    const unique = new Set(input.documentIds.filter((id) => id.trim() !== ""));
    const valid = Number.isInteger(input.windowCount)
      && input.windowCount > 0
      && authorized.size > 0
      && unique.size === authorized.size
      && [...authorized].every((id) => unique.has(id));
    if (!valid) {
      this.schedule = null;
      this.scheduleError = "The investigation schedule is not valid.";
      return false;
    }
    this.schedule = { windowCount: input.windowCount, documentIds: unique };
    this.scheduleError = "";
    return true;
  }

  /** Catalog questions and request questions the schedule still has to answer. */
  scheduledQuestionCounts(): { catalog: number; intent: number } {
    return { catalog: this.questionIds.size, intent: intentQuestionCount(this.intentText) };
  }

  pendingIntentQuestionIds(): string[] {
    const pending: string[] = [];
    const count = intentQuestionCount(this.intentText);
    for (let index = 1; index <= count; index += 1) {
      const questionId = `intent:${index}`;
      if (!this.answerSettled(questionId)) pending.push(questionId);
    }
    return pending;
  }

  pendingWindowQuestionIds(index: number): string[] {
    const ids = this.windowQuestionIds.get(index) ?? [];
    return ids.filter((questionId) => !this.answerSettled(questionId));
  }

  acceptedFactIds(): string[] {
    return [...new Set(this.mapping.acceptedMappings().map((row) => row.extractionFactId))].sort();
  }

  /** Verified ledger progress. Ids and counts only. Page text and quotations are omitted. */
  verifiedProgress(): {
    evidenceKeys: string[];
    factIds: string[];
    relationshipIds: string[];
    conflictCount: number;
    resolvedQuestionIds: string[];
  } {
    const draft = this.mapping.draft();
    const evidence = new Set(this.evidenceKeys);
    for (const role of this.documentRoles) evidence.add(`role:${role.documentId}`);
    const resolvedQuestionIds = this.answers
      .filter((answer) => answer.factIds.length > 0 && answer.factIds.every((id) => this.factIsKnown(id)))
      .map((answer) => answer.questionId);
    return {
      evidenceKeys: [...evidence].sort(),
      factIds: [...new Set(draft.mappings.map((row) => row.extractionFactId))].sort(),
      relationshipIds: draft.relationships.map((row) => `${row.relationshipId}:${row.extractionFactId}`).sort(),
      conflictCount: this.conflicts.length,
      resolvedQuestionIds: [...new Set(resolvedQuestionIds)].sort(),
    };
  }

  /** Extraction ids found by search or page reads. Replaying those calls restores this set. */
  discoveredExtractions(): DiscoveredExtraction[] {
    return [...this.discovered.values()].sort((left, right) =>
      left.documentId.localeCompare(right.documentId) || left.page - right.page || left.extractionFactId.localeCompare(right.extractionFactId));
  }

  resultFor(callId: string): { name: string; ok: boolean; content: string } | null {
    const row = this.calls.get(callId);
    if (!row) return null;
    return { name: row.name, ok: row.result.ok, content: row.result.content };
  }

  presentWindow(index: number, shown: { questionIds: readonly string[] }): void {
    if (!this.schedule || !Number.isInteger(index) || index < 0 || index >= this.schedule.windowCount) return;
    this.presentedWindows.add(index);
    const questionIds = [...new Set(shown.questionIds.map((questionId) => questionId.trim()).filter((questionId) => questionId !== ""))];
    this.windowQuestionIds.set(index, questionIds);
    for (const questionId of questionIds) this.shownQuestionIds.add(questionId);
  }

  beginTurn(): void {
    this.inTurn = true;
    this.turnHasRejection = false;
    this.turnRejectionCounts.clear();
    this.mapping.beginTurn();
  }

  noteInvalidTurn(): void {
    this.inTurn = false;
    this.turnHasRejection = true;
    this.turnRejectionCounts.clear();
    this.invalidCallCount += 1;
    this.invalidBudgetCount += 1;
    this.rejectionCountsByCode.set("no_tool_call", (this.rejectionCountsByCode.get("no_tool_call") ?? 0) + 1);
    this.turnRejectionCounts.set("no_tool_call", 1);
    this.mapping.noteInvalidTurn();
  }

  decline(call: StudyAgentToolCall, code: InvestigationRejectionCode, message: string): ToolResult {
    this.toolCallCount += 1;
    if (!this.finished) this.recordRejection(code);
    return { toolCallId: call.id, ok: false, content: JSON.stringify({ ok: false, error: code, message }) };
  }

  execute(call: StudyAgentToolCall): ToolResult {
    const key = call.id;
    const previous = this.calls.get(key);
    if (previous) {
      if (previous.name === call.name && previous.arguments === call.arguments) return previous.result;
      return this.decline(call, "tool_call_conflict", "This tool call id was already used for a different call.");
    }
    if (!this.schedule) return this.decline(call, "investigation_incomplete", this.scheduleError);
    this.toolCallCount += 1;
    let result: ToolResult;
    try {
      if (this.finished) refuse("mapping_finished", "Investigation is already finished.");
      if (!TOOL_NAMES.has(call.name)) refuse("unknown_tool", "There is no investigation tool with that name.");
      if (call.name === "propose_field" || call.name === "propose_relationship") {
        const mapped = this.mapping.execute(call);
        if (!mapped.ok) {
          const parsed = JSON.parse(mapped.content) as { error?: string };
          if (parsed.error) this.recordRejection(parsed.error);
        }
        result = mapped;
      } else {
        const args = this.parse(call.arguments || "{}");
        const content = JSON.stringify({ ok: true, ...this.dispatch(call.name as InvestigationAgentToolName, args) });
        result = { toolCallId: call.id, ok: true, content };
      }
    } catch (error) {
      if (!(error instanceof InvestigationRejection)) throw error;
      if (!this.finished && error.countsAsInvalid) this.recordRejection(error.code);
      else if (!this.finished) this.noteControlRefusal(error.code);
      result = { toolCallId: call.id, ok: false, content: JSON.stringify({ ok: false, error: error.code, message: error.message }) };
    }
    this.calls.set(key, { name: call.name, arguments: call.arguments, result });
    return result;
  }

  /** Accepted proposals so far. This is not acceptance; assemble() still requires a successful finish. */
  draft(): { proposal: ReturnType<DomainMappingLedger["draft"]>; record: CoordinatedInvestigationRecord } {
    return { proposal: this.mapping.draft(), record: this.currentRecord() };
  }

  assemble(): { proposal: NonNullable<ReturnType<DomainMappingLedger["assemble"]>>; record: CoordinatedInvestigationRecord } | null {
    const proposal = this.mapping.assemble();
    if (!proposal) return null;
    return { proposal, record: this.currentRecord() };
  }

  private currentRecord(): CoordinatedInvestigationRecord {
    return {
      intentText: this.intentText,
      documentRoles: this.documentRoles.map((row) => ({ ...row })),
      measurements: this.measurements.map((row) => ({ ...row })),
      assessments: this.assessments.map((row) => ({ ...row, factIds: [...row.factIds] })),
      determinations: this.determinations.map((row) => ({ ...row })),
      conflicts: this.conflicts.map((row) => ({ ...row, factIds: [...row.factIds] })),
      gaps: this.gaps.map((row) => ({ ...row })),
      answers: this.answers.map((row) => ({ ...row, factIds: [...row.factIds] })),
      examinedPages: [...this.pagesRead].map((key) => {
        const splitAt = key.lastIndexOf("\0");
        return { documentId: key.slice(0, splitAt), page: Number(key.slice(splitAt + 1)) };
      }).filter((item) => item.documentId !== "" && Number.isInteger(item.page))
        .sort((left, right) => left.documentId.localeCompare(right.documentId) || left.page - right.page),
      ...(this.schedule ? { shownQuestionIds: [...this.shownQuestionIds].sort() } : {}),
    };
  }

  private noteControlRefusal(code: string): void {
    const safe = REJECTION_CODES.has(code) ? code : "investigation_incomplete";
    this.rejectionCountsByCode.set(safe, (this.rejectionCountsByCode.get(safe) ?? 0) + 1);
    this.turnRejectionCounts.set(safe, (this.turnRejectionCounts.get(safe) ?? 0) + 1);
  }

  private recordRejection(code: string): void {
    const safe = REJECTION_CODES.has(code) ? code : "invalid_arguments";
    this.invalidCallCount += 1;
    this.rejectionCountsByCode.set(safe, (this.rejectionCountsByCode.get(safe) ?? 0) + 1);
    this.turnRejectionCounts.set(safe, (this.turnRejectionCounts.get(safe) ?? 0) + 1);
    if (this.inTurn) {
      if (!this.turnHasRejection) {
        this.turnHasRejection = true;
        this.invalidBudgetCount += 1;
      }
    } else this.invalidBudgetCount += 1;
  }

  private parse(raw: string): ObjectMap {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      refuse("invalid_arguments", "The arguments are not valid JSON.");
    }
    if (!isObject(parsed)) refuse("invalid_arguments", "The arguments must be an object.");
    return parsed;
  }

  private dispatch(name: InvestigationAgentToolName, args: ObjectMap): Record<string, unknown> {
    if (name === "search_case") return this.searchCase(args);
    if (name === "read_pages") return this.readPages(args);
    if (name === "propose_document_role") return this.proposeDocumentRole(args);
    if (name === "propose_measurement") return this.proposeMeasurement(args);
    if (name === "propose_assessment") return this.proposeAssessment(args);
    if (name === "propose_determination") return this.proposeDetermination(args);
    if (name === "propose_conflict") return this.proposeConflict(args);
    if (name === "propose_gap") return this.proposeGap(args);
    if (name === "propose_answer") return this.proposeAnswer(args);
    if (name === "finish_investigation") return this.finish(args);
    refuse("unknown_tool", "There is no investigation tool with that name.");
  }

  private searchCase(args: ObjectMap): Record<string, unknown> {
    const query = typeof args.query === "string" ? args.query.trim() : "";
    if (query.length < 2) refuse("invalid_arguments", "The search needs at least two characters.");
    const documentId = args.documentId === undefined ? null : identifier(args.documentId);
    if (args.documentId !== undefined && !documentId) refuse("invalid_arguments", "The document id is not valid.");
    this.corpusExamined = true;
    const needle = normalizeQuoteText(query);
    const hits: { documentId: string; page: number; extractions: DiscoveredExtraction[] }[] = [];
    for (const document of this.pages) {
      if (documentId && document.documentId !== documentId) continue;
      for (const page of document.pages) {
        if (!this.pageMatchesQuery(document.documentId, page.pageNumber, page.text, needle)) continue;
        hits.push({
          documentId: document.documentId,
          page: page.pageNumber,
          extractions: this.rememberDiscovery(document.documentId, page.pageNumber),
        });
        if (hits.length >= 8) {
          this.noteSearchHits(hits);
          return { kind: "search", hits, evidence: false };
        }
      }
    }
    this.noteSearchHits(hits);
    return { kind: "search", hits, evidence: false };
  }

  private noteSearchHits(hits: readonly { documentId: string; page: number }[]): void {
    for (const hit of hits) this.evidenceKeys.add(`page:${hit.documentId}:${hit.page}`);
  }

  private readPages(args: ObjectMap): Record<string, unknown> {
    const documentId = identifier(args.documentId);
    const startPage = args.startPage;
    const endPage = args.endPage;
    if (!documentId || typeof startPage !== "number" || typeof endPage !== "number" || !Number.isInteger(startPage) || !Number.isInteger(endPage)) {
      refuse("invalid_arguments", "The page read is missing a document or a page number.");
    }
    if (endPage < startPage || endPage - startPage > 2) refuse("invalid_arguments", "Read at most three pages at a time.");
    const document = this.pages.find((item) => item.documentId === documentId);
    if (!document) refuse("page_not_authorized", "That document is not in the authorized corpus.");
    const pages = [];
    for (let pageNumber = startPage; pageNumber <= endPage; pageNumber += 1) {
      const page = document.pages.find((item) => item.pageNumber === pageNumber);
      if (!page) refuse("page_not_authorized", "That page is not in the authorized corpus.");
      pages.push({ page: pageNumber, extractions: this.rememberDiscovery(documentId, pageNumber) });
      if (page.text.trim() !== "") {
        this.pagesRead.add(`${documentId}\0${pageNumber}`);
        this.evidenceKeys.add(`page:${documentId}:${pageNumber}`);
        this.corpusExamined = true;
      }
    }
    return { kind: "pages", documentId, pages };
  }

  private rememberDiscovery(documentId: string, pageNumber: number): DiscoveredExtraction[] {
    const extraction = this.extractions.find((item) => item.documentId === documentId);
    if (!extraction) return [];
    const rows: DiscoveredExtraction[] = [];
    for (const fact of [...extraction.facts].sort((left, right) => left.id.localeCompare(right.id))) {
      const onPage = fact.evidence.some((item) => item.page === pageNumber && quoteOnPage(this.pages, documentId, pageNumber, item.quote));
      if (!onPage) continue;
      const row: DiscoveredExtraction = {
        documentId,
        extractionFactId: fact.id,
        page: pageNumber,
        ...this.semanticLabels(fact),
      };
      this.discovered.set(`${documentId}\0${fact.id}\0${pageNumber}`, row);
      rows.push(row);
      if (rows.length >= DISCOVERY_FACT_CAP) break;
    }
    return rows;
  }

  private packTerms(): ReadonlySet<string> {
    if (!this.vocabulary) this.vocabulary = new Set(controlledVocabularyOf(this.pack));
    return this.vocabulary;
  }

  private pageMatchesQuery(documentId: string, pageNumber: number, pageText: string, needle: string): boolean {
    if (needle.length >= 2 && pageText.length > 0 && normalizeQuoteText(pageText).includes(needle)) return true;
    const extraction = this.extractions.find((item) => item.documentId === documentId);
    if (!extraction) return false;
    for (const fact of extraction.facts) {
      const onPage = fact.evidence.some((item) => item.page === pageNumber && quoteOnPage(this.pages, documentId, pageNumber, item.quote));
      if (!onPage) continue;
      if (normalizeQuoteText(fact.id).includes(needle)) return true;
      const labels = this.semanticLabels(fact);
      for (const label of [labels.subject, labels.attribute, labels.category]) {
        if (label && normalizeQuoteText(label).includes(needle)) return true;
      }
    }
    return false;
  }

  private semanticLabels(fact: ExtractionFact): Pick<DiscoveredExtraction, "subject" | "attribute" | "category"> {
    const pages = this.pages.flatMap((document) => document.pages.map((page) => ({ text: page.text })));
    const recordValues = [fact.valueAsWritten, fact.value, ...fact.evidence.map((item) => item.quote)]
      .filter((item): item is string => typeof item === "string");
    const admit = (value: string): string | undefined => {
      const trimmed = value.trim();
      if (trimmed === "" || trimmed.length > 4000 || SEMANTIC_CONTROL.test(trimmed)) return undefined;
      if (pages.some((page) => page.text.trim() !== "" && page.text.trim() === trimmed)) return undefined;
      if (recordStringLeaks(trimmed, { pages, recordValues, packVocabulary: [...this.packTerms()] })) return undefined;
      if (fieldMappingRequestLeaksRecordText({ semantic: trimmed }, pages) || containsRecordExcerpt(trimmed, pages)) return undefined;
      return trimmed;
    };
    const subject = admit(fact.subject);
    const attribute = admit(fact.attribute);
    const category = admit(fact.category);
    return {
      ...(subject !== undefined ? { subject } : {}),
      ...(attribute !== undefined ? { attribute } : {}),
      ...(category !== undefined ? { category } : {}),
    };
  }

  private supportQuote(documentId: string, page: number, extractionFactId: string): string | null {
    const extraction = this.extractions.find((item) => item.documentId === documentId);
    const fact = extraction?.facts.find((item) => item.id === extractionFactId);
    if (!fact) return null;
    const quote = fact.evidence.find((item) => item.page === page && quoteOnPage(this.pages, documentId, page, item.quote))?.quote.trim() ?? "";
    return quote.length > 0 ? quote : null;
  }

  private proposeDocumentRole(args: ObjectMap): Record<string, unknown> {
    const documentId = identifier(args.documentId);
    const role = typeof args.role === "string" ? args.role : "";
    const page = args.page;
    const quote = typeof args.quote === "string" ? args.quote.trim() : "";
    const extractionFactId = args.extractionFactId === undefined ? null : identifier(args.extractionFactId);
    if (args.extractionFactId !== undefined && !extractionFactId) {
      refuse("invalid_arguments", "The extraction fact id is not valid.");
    }
    if (!documentId || !ROLES.has(role) || typeof page !== "number" || !Number.isInteger(page)) {
      refuse("invalid_arguments", "The document role is missing a document, role, or page.");
    }
    let storedQuote = quote;
    if (extractionFactId) {
      const supported = this.supportQuote(documentId, page, extractionFactId);
      if (!supported) {
        refuse("unauthorized_evidence", "That fact is not verified support on the page. Page access is not enough.");
      }
      if (quote.length > 0 && normalizeQuoteText(quote) !== normalizeQuoteText(supported)) {
        refuse("quote_not_on_page", "That quote is not the verified support for the fact.");
      }
      storedQuote = supported;
    } else if (quote.length === 0) {
      refuse("invalid_arguments", "A document role needs a verified extraction fact. Page access is not support.");
    } else if (!quoteOnPage(this.pages, documentId, page, quote)) {
      refuse("quote_not_on_page", "That quote is not on the authorized page. Read the page and quote a contiguous run of words that is already there.");
    }
    const proposal = { documentId, role: role as DocumentRoleProposal["role"], page, quote: storedQuote };
    const existing = this.documentRoles.findIndex((item) => item.documentId === documentId);
    if (existing >= 0) this.documentRoles[existing] = proposal;
    else this.documentRoles.push(proposal);
    return { kind: "document_role", documentId, role };
  }

  private proposeMeasurement(args: ObjectMap): Record<string, unknown> {
    const documentId = identifier(args.documentId);
    const extractionFactId = identifier(args.extractionFactId);
    const role = typeof args.role === "string" ? args.role : "";
    if (!documentId || !extractionFactId || !MEASUREMENT_ROLES.has(role)) {
      refuse("invalid_arguments", "The measurement is missing a fact or a role.");
    }
    const mapped = this.mapping.acceptedMappings().find((row) => row.documentId === documentId && row.extractionFactId === extractionFactId);
    if (!mapped) refuse("unknown_fact", "Accept the field before labeling its measurement role.");
    const expected = this.fieldRoles.get(`${mapped.entityId}\0${mapped.fieldId}`);
    if (expected !== role) refuse("invalid_arguments", "That field does not use this measurement role.");
    const proposal = { documentId, extractionFactId, role: role as MeasurementProposal["role"] };
    const existing = this.measurements.findIndex((item) => item.documentId === documentId && item.extractionFactId === extractionFactId);
    if (existing >= 0) this.measurements[existing] = proposal;
    else this.measurements.push(proposal);
    return { kind: "measurement", extractionFactId, role };
  }

  private factIsKnown(id: string): boolean {
    return this.mapping.acceptedMappings().some((row) => row.extractionFactId === id);
  }

  private factIds(value: unknown, requireAccepted: boolean): string[] {
    if (!Array.isArray(value)) refuse("invalid_arguments", "Fact ids must be a list.");
    const ids = value.map((item) => identifier(item));
    if (ids.some((id) => !id)) refuse("invalid_arguments", "A fact id is not valid.");
    const unique = [...new Set(ids as string[])];
    if (requireAccepted && unique.some((id) => !this.factIsKnown(id))) refuse("unknown_fact", "Cite a fact that was already accepted.");
    return unique;
  }

  private proposeAssessment(args: ObjectMap): Record<string, unknown> {
    const statement = typeof args.statement === "string" ? args.statement.trim() : "";
    if (statement.length === 0 || CLOSED_LEGAL.test(statement)) refuse("invalid_arguments", "An assessment cannot state a legal conclusion.");
    const factIds = this.factIds(args.factIds, true);
    if (factIds.length === 0) refuse("unknown_fact", "An assessment needs an accepted fact.");
    this.assessments.push({ statement, factIds });
    return { kind: "assessment", open: false };
  }

  private proposeDetermination(args: ObjectMap): Record<string, unknown> {
    const statement = typeof args.statement === "string" ? args.statement.trim() : "";
    if (statement.length === 0) refuse("invalid_arguments", "The determination needs a statement.");
    this.determinations.push({ statement: statement.replace(CLOSED_LEGAL, "a professional decision") });
    return { kind: "determination", status: "OPEN" };
  }

  private proposeConflict(args: ObjectMap): Record<string, unknown> {
    const statement = typeof args.statement === "string" ? args.statement.trim() : "";
    const factIds = this.factIds(args.factIds, true);
    if (statement.length === 0 || factIds.length < 2) refuse("invalid_arguments", "A conflict needs a statement and two facts.");
    this.conflicts.push({ statement, factIds });
    return { kind: "conflict", factIds };
  }

  private proposeGap(args: ObjectMap): Record<string, unknown> {
    const kind = typeof args.kind === "string" ? args.kind : "";
    const statement = typeof args.statement === "string" ? args.statement.trim() : "";
    if (!GAP_KINDS.has(kind) || statement.length === 0) refuse("invalid_arguments", "The gap needs a kind and a statement.");
    const documentKindId = args.documentKindId === undefined ? undefined : identifier(args.documentKindId) ?? undefined;
    const entityId = args.entityId === undefined ? undefined : identifier(args.entityId) ?? undefined;
    const fieldId = args.fieldId === undefined ? undefined : identifier(args.fieldId) ?? undefined;
    if (args.documentKindId !== undefined && !documentKindId) refuse("unknown_catalog_id", "That document kind is not valid.");
    if (documentKindId && !this.pack.definitions.some((definition) => definition.kind === "document" && definition.id === documentKindId)) {
      refuse("unknown_catalog_id", "That document kind is not in the catalog.");
    }
    this.gaps.push({ kind: kind as GapProposal["kind"], statement, documentKindId, entityId, fieldId });
    return { kind: "gap", gapKind: kind };
  }

  private proposeAnswer(args: ObjectMap): Record<string, unknown> {
    const questionId = typeof args.questionId === "string" ? args.questionId.trim() : "";
    const audience = typeof args.audience === "string" ? args.audience : "";
    if (!AUDIENCES.has(audience) || questionId.length === 0) refuse("invalid_arguments", "The answer needs a question and an audience.");
    const intentQuestion = /^intent:[1-9][0-9]{0,2}$/.test(questionId);
    if (!intentQuestion && !this.questionIds.has(questionId)) refuse("unknown_question", "That question is not in the catalog or the request.");
    const factIds = this.factIds(args.factIds, true);
    const uncertainty = typeof args.uncertainty === "string" && args.uncertainty.trim() !== "" ? args.uncertainty.trim() : undefined;
    if (factIds.length === 0 && !uncertainty) refuse("invalid_arguments", "An unanswered question must say what is uncertain.");
    if (uncertainty && SEARCH_CLAIM.test(uncertainty) && !this.corpusExamined) {
      refuse("invalid_arguments", "Do not say the pages were searched. Call search_case or read_pages before using that claim.");
    }
    const proposal = { questionId, audience: audience as AnswerProposal["audience"], factIds, uncertainty };
    const existing = this.answers.findIndex((item) => item.questionId === questionId);
    if (existing >= 0) this.answers[existing] = proposal;
    else this.answers.push(proposal);
    return { kind: "answer", questionId };
  }

  private completionGaps(): {
    scheduleError: string | null;
    unpresentedWindows: number;
    documentsWithoutRole: string[];
    unreadAnchorPages: { documentId: string; page: number }[];
    unansweredShownQuestions: string[];
    unansweredIntentQuestions: string[];
  } {
    const schedule = this.schedule;
    const documentsWithoutRole: string[] = [];
    const unreadAnchorPages: { documentId: string; page: number }[] = [];
    const unansweredShownQuestions: string[] = [];
    const unansweredIntentQuestions: string[] = [];
    if (!schedule) {
      return {
        scheduleError: this.scheduleError,
        unpresentedWindows: 0,
        documentsWithoutRole,
        unreadAnchorPages,
        unansweredShownQuestions,
        unansweredIntentQuestions,
      };
    }
    let unpresentedWindows = 0;
    for (let index = 0; index < schedule.windowCount; index += 1) {
      if (!this.presentedWindows.has(index)) unpresentedWindows += 1;
    }
    for (const documentId of [...schedule.documentIds].sort()) {
      if (!this.quotable(documentId)) continue;
      if (!this.documentRoles.some((role) => role.documentId === documentId)) documentsWithoutRole.push(documentId);
    }
    for (const role of this.documentRoles) {
      if (role.role !== "ANCHOR") continue;
      const document = this.pages.find((item) => item.documentId === role.documentId);
      if (!document) continue;
      for (const page of document.pages) {
        if (page.text.trim() === "") continue;
        if (!this.pagesRead.has(`${role.documentId}\0${page.pageNumber}`)) {
          unreadAnchorPages.push({ documentId: role.documentId, page: page.pageNumber });
        }
      }
    }
    unreadAnchorPages.sort((left, right) => left.documentId.localeCompare(right.documentId) || left.page - right.page);
    for (const questionId of [...this.shownQuestionIds].sort()) {
      const answer = this.answers.find((item) => item.questionId === questionId);
      if (!answer || (answer.factIds.length === 0 && !answer.uncertainty)) unansweredShownQuestions.push(questionId);
    }
    const intentCount = intentQuestionCount(this.intentText);
    for (let index = 1; index <= intentCount; index += 1) {
      const questionId = `intent:${index}`;
      const answer = this.answers.find((item) => item.questionId === questionId);
      if (!answer || (answer.factIds.length === 0 && !answer.uncertainty)) unansweredIntentQuestions.push(questionId);
    }
    return {
      scheduleError: null,
      unpresentedWindows,
      documentsWithoutRole,
      unreadAnchorPages,
      unansweredShownQuestions,
      unansweredIntentQuestions,
    };
  }

  /** A role can be quoted only from a page that has text. A blank document is not a role to invent. */
  private quotable(documentId: string): boolean {
    const document = this.pages.find((item) => item.documentId === documentId);
    return !!document?.pages.some((page) => page.text.trim() !== "");
  }

  private answerSettled(questionId: string): boolean {
    const answer = this.answers.find((item) => item.questionId === questionId);
    return !!answer && (answer.factIds.length > 0 || !!answer.uncertainty);
  }

  private unfinishedCompletion(): string | null {
    const gaps = this.completionGaps();
    if (gaps.scheduleError) return gaps.scheduleError;
    const blocking = gaps.unpresentedWindows > 0
      || gaps.documentsWithoutRole.length > 0
      || gaps.unreadAnchorPages.length > 0
      || gaps.unansweredShownQuestions.length > 0
      || gaps.unansweredIntentQuestions.length > 0;
    if (!blocking) return null;
    return this.completionFeedback();
  }

  private finish(args: ObjectMap): Record<string, unknown> {
    if (args.ready !== true) refuse("invalid_arguments", "finish_investigation requires ready true.");
    const unfinished = this.unfinishedCompletion();
    if (unfinished) refuse("investigation_incomplete", unfinished, false);
    const done = this.mapping.execute({
      id: `finish:${this.toolCallCount}`,
      name: "finish_mapping",
      arguments: JSON.stringify({ ready: true }),
    });
    if (!done.ok) {
      const parsed = JSON.parse(done.content) as { error?: string; message?: string };
      refuse((REJECTION_CODES.has(parsed.error ?? "") ? parsed.error : "mapping_incomplete") as InvestigationRejectionCode, parsed.message ?? "Investigation is incomplete.");
    }
    return { kind: "finished", fields: this.mapping.acceptedFieldCount };
  }
}
