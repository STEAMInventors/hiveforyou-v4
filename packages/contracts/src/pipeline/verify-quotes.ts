import type { DocExtraction, PageQuote } from "./extraction-contracts";

/** Maps typographic punctuation to ASCII so quotes still match after the same normalization on both sides. */
function foldTypographicPunctuation(text: string): string {
  return text
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/\u00A0/g, " ");
}

export function normalizeQuoteText(text: string): string {
  return foldTypographicPunctuation(text.replace(/\r\n?/g, "\n").replace(/\s+/g, " ")).trim();
}

/**
 * Why an evidence item was rejected. Every reason is a rejection; the finer reasons only say what
 * went wrong (case, wrong page, ellipsis, table cell) so prompt and extraction problems can be told apart.
 */
export const QUOTE_REJECTION_REASONS = [
  "page_not_provided",
  "quote_empty",
  "quote_case_mismatch",
  "quote_on_other_page",
  "quote_has_ellipsis",
  "table_cell_not_found",
  "quote_not_found",
] as const;
export type QuoteRejectionReason = (typeof QUOTE_REJECTION_REASONS)[number];

export type VerificationPage = { readonly pageNumber: number; readonly text: string };

export type DroppedEvidence = {
  readonly section: "facts" | "emptyFields" | "referencedDocuments" | "document";
  /** Model id of the fact or item, when it has one. */
  readonly itemId: string | null;
  readonly page: number;
  readonly quote: string;
  readonly reason: QuoteRejectionReason;
  /** True when the item lost all its evidence and was dropped. */
  readonly itemDropped: boolean;
};

export type ExtractionVerificationStats = {
  factsIn: number;
  factsKept: number;
  evidenceIn: number;
  /** Fact evidence items rejected. */
  evidenceDropped: number;
  /** Rejected fact evidence items by reason. */
  byReason: Partial<Record<QuoteRejectionReason, number>>;
  emptyFields: { in: number; kept: number };
  referencedDocuments: { in: number; kept: number };
  /** Evidence on the document header (issuer, people, key dates). */
  documentEvidence: { in: number; kept: number };
  dropped: DroppedEvidence[];
};

const ELLIPSIS = /\.\.\.|\u2026/;

/** Both sides normalized. A quote containing `|` is a table row: every non-empty cell must be on the page. */
function onPage(quote: string, page: string): boolean {
  if (page.includes(quote)) return true;
  if (!quote.includes("|")) return false;
  const cells = quote.split("|").map((cell) => cell.trim()).filter((cell) => cell !== "");
  return cells.length > 0 && cells.every((cell) => page.includes(cell));
}

/** Checks one quote against the page it claims (`pages` hold normalized text); `null` means verified. */
export function checkQuote(
  item: PageQuote,
  pages: ReadonlyMap<number, string>,
): QuoteRejectionReason | null {
  const page = pages.get(item.page);
  if (page === undefined) return "page_not_provided";
  const quote = normalizeQuoteText(item.quote);
  if (quote === "") return "quote_empty";
  if (onPage(quote, page)) return null;
  if (onPage(quote.toLowerCase(), page.toLowerCase())) return "quote_case_mismatch";
  for (const [number, other] of pages) if (number !== item.page && onPage(quote, other)) return "quote_on_other_page";
  if (ELLIPSIS.test(quote)) return "quote_has_ellipsis";
  if (quote.includes("|")) return "table_cell_not_found";
  return "quote_not_found";
}

/**
 * Keeps only evidence whose normalized quote appears on the stated page (a `|`-joined table row
 * passes when every cell is on that page). A fact, empty field or referenced document with no
 * surviving evidence is dropped. `pages` are the pages the model was given.
 */
export function verifyExtraction(
  extraction: DocExtraction,
  pages: readonly VerificationPage[],
): { extraction: DocExtraction; stats: ExtractionVerificationStats } {
  const normalized = new Map(pages.map((page) => [page.pageNumber, normalizeQuoteText(page.text)]));
  const dropped: DroppedEvidence[] = [];
  const byReason: ExtractionVerificationStats["byReason"] = {};
  let evidenceIn = 0;
  let evidenceDropped = 0;
  let documentIn = 0;
  let documentKept = 0;

  const filter = <T extends PageQuote>(
    section: DroppedEvidence["section"],
    itemId: string | null,
    evidence: readonly T[],
  ): T[] => {
    const results = evidence.map((item) => ({ item, reason: checkQuote(item, normalized) }));
    const kept = results.filter((r) => r.reason === null).map((r) => r.item);
    for (const { item, reason } of results) {
      if (reason === null) continue;
      dropped.push({ section, itemId, page: item.page, quote: item.quote, reason, itemDropped: kept.length === 0 });
      if (section === "facts") {
        evidenceDropped += 1;
        byReason[reason] = (byReason[reason] ?? 0) + 1;
      }
    }
    if (section === "facts") evidenceIn += evidence.length;
    if (section === "document") {
      documentIn += evidence.length;
      documentKept += kept.length;
    }
    return kept;
  };

  const facts = extraction.facts.flatMap((fact) => {
    const evidence = filter("facts", fact.modelId, fact.evidence);
    return evidence.length > 0 ? [{ ...fact, evidence }] : [];
  });
  const emptyFields = extraction.emptyFields.filter((item) => filter("emptyFields", item.modelId, [item]).length > 0);
  const referencedDocuments = extraction.referencedDocuments.filter(
    (item) => filter("referencedDocuments", item.modelId, [item]).length > 0,
  );
  const header = extraction.document;
  const document = {
    ...header,
    issuer: header.issuer ? { ...header.issuer, evidence: filter("document", null, header.issuer.evidence) } : null,
    aboutPeople: header.aboutPeople.flatMap((person) => {
      const evidence = filter("document", person.ref, person.evidence);
      return evidence.length > 0 ? [{ ...person, evidence }] : [];
    }),
    keyDates: header.keyDates.flatMap((date) => {
      const evidence = filter("document", null, date.evidence);
      return evidence.length > 0 ? [{ ...date, evidence }] : [];
    }),
  };

  return {
    extraction: { ...extraction, document, facts, emptyFields, referencedDocuments },
    stats: {
      factsIn: extraction.facts.length,
      factsKept: facts.length,
      evidenceIn,
      evidenceDropped,
      byReason,
      emptyFields: { in: extraction.emptyFields.length, kept: emptyFields.length },
      referencedDocuments: { in: extraction.referencedDocuments.length, kept: referencedDocuments.length },
      documentEvidence: { in: documentIn, kept: documentKept },
      dropped,
    },
  };
}

const RECORD_BOUNDARY_FORBIDDEN_KEYS = new Set([
  "outcome", "daysBetween", "verdict", "jurisdiction", "applicability", "status", "calculation", "conclusion",
]);
const RECORD_BOUNDARY_QUOTE_KEYS = new Set(["quote", "quotes", "pageText", "page_text", "recordText", "text", "snippet", "excerpt"]);

/** A tool result string this long is a page excerpt when it occurs inside a page. */
export const RECORD_EXCERPT_MIN = 24;

/** Written values and quotations at least this long are matched inside a longer outbound string. */
const RECORD_VALUE_CONTAINED_MIN = 4;

/** Instruction text is scanned for record values at least this long, so a short label is not a hit. */
const INSTRUCTION_VALUE_MIN = 8;

const VOCABULARY_KEYS = new Set(["label", "meaning", "text", "id", "alias"]);
const VOCABULARY_MAX = 160;

/** True when `value` is a contiguous excerpt of an authorized page. Short labels are not excerpts. */
export function containsRecordExcerpt(value: string, pages: readonly { text: string }[]): boolean {
  if (value.length < RECORD_EXCERPT_MIN) return false;
  return pages.some((page) => page.text.length > 0 && page.text.includes(value));
}

/**
 * Exact controlled strings from a Domain Pack: labels, meanings, clause text, aliases, and ids.
 * A case value is not collected from `value` or `quote`.
 */
export function controlledVocabularyOf(value: unknown): string[] {
  const terms = new Set<string>();
  const visit = (node: unknown, key: string | null): void => {
    if (typeof node === "string") {
      if (!key || !VOCABULARY_KEYS.has(key)) return;
      const trimmed = node.trim();
      if (trimmed.length >= 2 && trimmed.length <= VOCABULARY_MAX) terms.add(trimmed);
      return;
    }
    if (Array.isArray(node)) {
      if (key === "aliases") {
        for (const item of node) visit(item, "alias");
        return;
      }
      for (const item of node) visit(item, key);
      return;
    }
    if (node && typeof node === "object") {
      for (const [childKey, child] of Object.entries(node as Record<string, unknown>)) visit(child, childKey);
    }
  };
  visit(value, null);
  return [...terms];
}

export const OUTBOUND_DATA_ORIGINS = ["page", "written_value", "quotation", "record_value", "payload_key"] as const;
export type OutboundDataOrigin = (typeof OUTBOUND_DATA_ORIGINS)[number];

export const OUTBOUND_REJECTION_RULES = [
  "record_excerpt",
  "exact_record_value",
  "contained_record_value",
  "instruction_record_value",
  "forbidden_key",
  "record_text_key",
  "serialized_page",
] as const;
export type OutboundRejectionRule = (typeof OUTBOUND_REJECTION_RULES)[number];

export const OUTBOUND_PAYLOAD_COMPONENTS = ["compiled_section", "window_context", "tool_result", "payload"] as const;
export type OutboundPayloadComponent = (typeof OUTBOUND_PAYLOAD_COMPONENTS)[number];

/**
 * Privacy-safe rejection at the outbound boundary.
 * The rejected characters, source text, and quotations are not fields of this object.
 */
export type OutboundBoundaryDiagnostic = {
  windowId: string;
  payloadComponent: OutboundPayloadComponent;
  fieldPath: string;
  dataOrigin: OutboundDataOrigin;
  rejectionRule: OutboundRejectionRule;
  rejectedValueLength: number;
};

/**
 * Unchanged strings from a lineage-verified Domain Pack projection.
 * Keyed by the outbound field path inside one fenced payload.
 * Membership of the characters in a word list is not an entry.
 */
export type StaticPackAttestation = {
  fences: readonly { index: number; values: Readonly<Record<string, string>> }[];
};

export type OutboundPrivacyBoundary = {
  pages: readonly { text: string }[];
  /** Written values and quotations. Short values count. */
  recordValues?: readonly string[];
  /**
   * Origin of each `recordValues` entry, in the same order.
   * An unknown label is recorded as `record_value`. It does not change the match.
   */
  recordOrigins?: readonly string[];
  /**
   * Retained for callers. A matching string is not an exemption.
   * Static pack prose is `staticPack`, and only at the path that was authored.
   */
  packVocabulary?: readonly string[];
  /** Verified static pack prose. Other origins stay on the record checks. */
  staticPack?: StaticPackAttestation;
};

type OutboundHit = {
  fieldPath: string;
  dataOrigin: OutboundDataOrigin;
  rejectionRule: OutboundRejectionRule;
  rejectedValueLength: number;
};

type RecordNeedle = { value: string; origin: OutboundDataOrigin };

const BOUNDARY_FIELD = /^[A-Za-z][A-Za-z0-9_.:/\[\]@+-]{0,127}$/;
const SENSITIVE_WORD = /password|token|quote|documenttext|prompt|authorization|secret|credential|ssn|phi|pii/i;
const PAYLOAD_COMPONENTS = new Set<string>(OUTBOUND_PAYLOAD_COMPONENTS);

const COMPONENT_CODE: Record<OutboundPayloadComponent, string> = {
  compiled_section: "compiled",
  window_context: "context",
  tool_result: "tool",
  payload: "payload",
};

const ORIGIN_CODE: Record<OutboundDataOrigin, string> = {
  page: "page",
  written_value: "written",
  quotation: "cited",
  record_value: "record",
  payload_key: "key",
};

const RULE_CODE: Record<OutboundRejectionRule, string> = {
  record_excerpt: "excerpt",
  exact_record_value: "exact",
  contained_record_value: "contained",
  instruction_record_value: "instruction",
  forbidden_key: "forbidden_key",
  record_text_key: "text_key",
  serialized_page: "serialized_page",
};

function originOf(value: string | undefined): OutboundDataOrigin {
  if (value === "page" || value === "written_value" || value === "quotation" || value === "record_value" || value === "payload_key") {
    return value;
  }
  return "record_value";
}

function recordNeedles(boundary: OutboundPrivacyBoundary): RecordNeedle[] {
  const needles: RecordNeedle[] = [];
  const seen = new Set<string>();
  const values = boundary.recordValues ?? [];
  for (let index = 0; index < values.length; index += 1) {
    const trimmed = values[index]!.trim();
    if (trimmed.length < 2 || seen.has(trimmed)) continue;
    seen.add(trimmed);
    needles.push({ value: trimmed, origin: originOf(boundary.recordOrigins?.[index]) });
  }
  return needles;
}

function attestedAt(boundary: OutboundPrivacyBoundary, fenceIndex: number): Readonly<Record<string, string>> | undefined {
  return boundary.staticPack?.fences.find((fence) => fence.index === fenceIndex)?.values;
}

/** True only when this path is the unchanged authored string. The same characters elsewhere are not. */
function isVerifiedStaticProse(path: string, value: string, attested: Readonly<Record<string, string>> | undefined): boolean {
  if (!attested) return false;
  const authored = attested[path];
  return typeof authored === "string" && authored === value;
}

function stringHit(
  value: string,
  boundary: OutboundPrivacyBoundary,
  mode: "record" | "instruction",
  path = "",
  attested?: Readonly<Record<string, string>>,
): OutboundHit | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (isVerifiedStaticProse(path, trimmed, attested)) return null;
  if (containsRecordExcerpt(trimmed, boundary.pages)) {
    return { fieldPath: "", dataOrigin: "page", rejectionRule: "record_excerpt", rejectedValueLength: trimmed.length };
  }
  for (const needle of recordNeedles(boundary)) {
    if (mode === "record" && trimmed === needle.value) {
      return { fieldPath: "", dataOrigin: needle.origin, rejectionRule: "exact_record_value", rejectedValueLength: trimmed.length };
    }
    const minimum = mode === "record" ? RECORD_VALUE_CONTAINED_MIN : INSTRUCTION_VALUE_MIN;
    if (needle.value.length >= minimum && trimmed.includes(needle.value)) {
      return {
        fieldPath: "",
        dataOrigin: needle.origin,
        rejectionRule: mode === "record" ? "contained_record_value" : "instruction_record_value",
        rejectedValueLength: trimmed.length,
      };
    }
  }
  return null;
}

/** True when this string is a withheld record value or a page excerpt. */
export function recordStringLeaks(value: string, boundary: OutboundPrivacyBoundary): boolean {
  return stringHit(value, boundary, "record") !== null;
}

function boundaryObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function joinKey(parent: string, key: string): string {
  if (/^[0-9]+$/.test(key)) return `${parent}[${key}]`;
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) return parent ? `${parent}.${key}` : key;
  return parent ? `${parent}.redacted_key` : "redacted_key";
}

function measuredLength(value: unknown): number {
  if (typeof value === "string") return value.trim().length;
  if (typeof value === "number" || typeof value === "boolean") return String(value).length;
  if (value == null) return 0;
  try {
    return JSON.stringify(value).length;
  } catch {
    return 0;
  }
}

function locateForbidden(value: unknown, path: string): OutboundHit | null {
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const hit = locateForbidden(value[index], `${path}[${index}]`);
      if (hit) return hit;
    }
    return null;
  }
  if (!boundaryObject(value)) return null;
  for (const [key, child] of Object.entries(value)) {
    const next = joinKey(path, key);
    if (RECORD_BOUNDARY_FORBIDDEN_KEYS.has(key)) {
      return { fieldPath: next, dataOrigin: "payload_key", rejectionRule: "forbidden_key", rejectedValueLength: measuredLength(child) };
    }
    if (RECORD_BOUNDARY_QUOTE_KEYS.has(key)) {
      return { fieldPath: next, dataOrigin: "payload_key", rejectionRule: "record_text_key", rejectedValueLength: measuredLength(child) };
    }
    const nested = locateForbidden(child, next);
    if (nested) return nested;
  }
  return null;
}

/** True when a payload carries a conclusion key or a page-text key. Subject, attribute, and category are not exempt. */
export function recordPayloadForbidden(value: unknown): boolean {
  return locateForbidden(value, "") !== null;
}

function findString(payload: unknown, matches: (value: string) => boolean, path = ""): string | null {
  if (typeof payload === "string") return matches(payload) ? path || "root" : null;
  if (Array.isArray(payload)) {
    for (let index = 0; index < payload.length; index += 1) {
      const found = findString(payload[index], matches, `${path}[${index}]`);
      if (found) return found;
    }
    return null;
  }
  if (boundaryObject(payload)) {
    for (const [key, child] of Object.entries(payload)) {
      const found = findString(child, matches, joinKey(path, key));
      if (found) return found;
    }
  }
  return null;
}

function locateSerializedPage(
  payload: unknown,
  pages: readonly { text: string }[],
  allowWritten: boolean,
): OutboundHit | null {
  const serialized = JSON.stringify(payload);
  const allowed = new Set<string>();
  if (allowWritten && boundaryObject(payload) && Array.isArray(payload.facts)) {
    for (const fact of payload.facts) {
      if (boundaryObject(fact) && typeof fact.valueAsWritten === "string") allowed.add(fact.valueAsWritten);
    }
  }
  for (const page of pages) {
    const text = page.text;
    if (text.length === 0 || !serialized.includes(text) || allowed.has(text)) continue;
    return {
      fieldPath: findString(payload, (value) => value.includes(text)) ?? "root",
      dataOrigin: "page",
      rejectionRule: "serialized_page",
      rejectedValueLength: text.length,
    };
  }
  return null;
}

/**
 * True when serialized payload contains a page that is not itself one fact's written value.
 * A written value is allowed only under `facts[].valueAsWritten`. Other record-derived strings are not.
 */
export function fieldMappingRequestLeaksRecordText(
  payload: unknown,
  pages: readonly { text: string }[],
): boolean {
  return locateForbidden(payload, "") !== null || locateSerializedPage(payload, pages, true) !== null;
}

function locateStrings(
  payload: unknown,
  boundary: OutboundPrivacyBoundary,
  path: string,
  attested?: Readonly<Record<string, string>>,
): OutboundHit | null {
  if (typeof payload === "string") {
    const fieldPath = path || "root";
    const hit = stringHit(payload, boundary, "record", fieldPath, attested);
    return hit ? { ...hit, fieldPath } : null;
  }
  if (Array.isArray(payload)) {
    for (let index = 0; index < payload.length; index += 1) {
      const hit = locateStrings(payload[index], boundary, `${path}[${index}]`, attested);
      if (hit) return hit;
    }
    return null;
  }
  if (boundaryObject(payload)) {
    for (const [key, child] of Object.entries(payload)) {
      const hit = locateStrings(child, boundary, joinKey(path, key), attested);
      if (hit) return hit;
    }
  }
  return null;
}

function locateOutboundPayload(payload: unknown, boundary: OutboundPrivacyBoundary): OutboundHit | null {
  return locateForbidden(payload, "")
    ?? locateSerializedPage(payload, boundary.pages, true)
    ?? locateStrings(payload, boundary, "");
}

function locateFenced(body: string, boundary: OutboundPrivacyBoundary, fenceIndex: number): OutboundHit | null {
  const attested = attestedAt(boundary, fenceIndex);
  try {
    const parsed: unknown = JSON.parse(body);
    return locateSerializedPage(parsed, boundary.pages, false) ?? locateStrings(parsed, boundary, "", attested);
  } catch {
    return stringHit(body, boundary, "record");
  }
}

function locatePlain(text: string, boundary: OutboundPrivacyBoundary, prefix: string): OutboundHit | null {
  const lines = text.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const trimmed = line.trim();
    const linePath = `${prefix}.line[${index}]`;
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        const hit = locateOutboundPayload(JSON.parse(trimmed), boundary);
        if (hit) return { ...hit, fieldPath: hit.fieldPath ? `${linePath}.${hit.fieldPath}` : linePath };
        continue;
      } catch {
        // A line that only looks like JSON stays instruction text.
      }
    }
    const hit = stringHit(line, boundary, "instruction", linePath);
    if (hit) return { ...hit, fieldPath: linePath };
  }
  return null;
}

function locateOutboundText(text: string, boundary: OutboundPrivacyBoundary): OutboundHit | null {
  const fence = /<<<UNTRUSTED_DATA>>>\n([\s\S]*?)\n<<<END UNTRUSTED_DATA>>>/g;
  let cursor = 0;
  let fenceIndex = 0;
  for (const match of text.matchAll(fence)) {
    const index = match.index ?? 0;
    const before = locatePlain(text.slice(cursor, index), boundary, fenceIndex === 0 ? "preamble" : `afterFence[${fenceIndex - 1}]`);
    if (before) return before;
    const fenced = locateFenced(match[1] ?? "", boundary, fenceIndex);
    if (fenced) {
      const inner = fenced.fieldPath;
      return { ...fenced, fieldPath: inner ? `fence[${fenceIndex}].${inner}` : `fence[${fenceIndex}]` };
    }
    cursor = index + match[0].length;
    fenceIndex += 1;
  }
  return locatePlain(text.slice(cursor), boundary, fenceIndex === 0 ? "preamble" : `afterFence[${fenceIndex - 1}]`);
}

function locateOutboundContent(content: string, boundary: OutboundPrivacyBoundary): OutboundHit | null {
  let payload: unknown = content;
  try {
    payload = JSON.parse(content);
  } catch {
    payload = content;
  }
  if (typeof payload === "string") return locateOutboundText(payload, boundary);
  return locateOutboundPayload(payload, boundary);
}

function present(hit: OutboundHit, scope: { windowId: string; payloadComponent: string }): OutboundBoundaryDiagnostic {
  const windowId = scope.windowId.trim().slice(0, 128);
  const payloadComponent = PAYLOAD_COMPONENTS.has(scope.payloadComponent)
    ? scope.payloadComponent as OutboundPayloadComponent
    : "payload";
  return {
    windowId: windowId || "window",
    payloadComponent,
    fieldPath: hit.fieldPath || "root",
    dataOrigin: hit.dataOrigin,
    rejectionRule: hit.rejectionRule,
    rejectedValueLength: Math.max(0, Math.trunc(hit.rejectedValueLength)),
  };
}

/**
 * Structural outbound check. Forbidden record keys are rejected.
 * A string leaks when it is a written value, a quotation, or a page excerpt.
 * Verified static pack prose at its authored path does not. The same characters from a record do.
 */
export function outboundPayloadLeaksRecord(payload: unknown, boundary: OutboundPrivacyBoundary): boolean {
  return locateOutboundPayload(payload, boundary) !== null;
}

/** Fenced case data is checked as data. Surrounding instructions are checked for longer record values. */
export function outboundTextLeaksRecord(text: string, boundary: OutboundPrivacyBoundary): boolean {
  return locateOutboundText(text, boundary) !== null;
}

/** Tool results are parsed when they are JSON. Other text is checked as outbound text. */
export function outboundContentLeaksRecord(content: string, boundary: OutboundPrivacyBoundary): boolean {
  return locateOutboundContent(content, boundary) !== null;
}

export function diagnoseOutboundPayload(
  payload: unknown,
  boundary: OutboundPrivacyBoundary,
  scope: { windowId: string; payloadComponent: string },
): OutboundBoundaryDiagnostic | null {
  const hit = locateOutboundPayload(payload, boundary);
  return hit ? present(hit, scope) : null;
}

export function diagnoseOutboundText(
  text: string,
  boundary: OutboundPrivacyBoundary,
  scope: { windowId: string; payloadComponent: string },
): OutboundBoundaryDiagnostic | null {
  const hit = locateOutboundText(text, boundary);
  return hit ? present(hit, scope) : null;
}

export function diagnoseOutboundContent(
  content: string,
  boundary: OutboundPrivacyBoundary,
  scope: { windowId: string; payloadComponent: string },
): OutboundBoundaryDiagnostic | null {
  const hit = locateOutboundContent(content, boundary);
  return hit ? present(hit, scope) : null;
}

function scrub(value: string): string {
  return value.replace(/[A-Za-z_]+/g, (word) => (SENSITIVE_WORD.test(word) ? "redacted" : word));
}

function fieldChars(value: string): string {
  const cleaned = scrub(value).replace(/[^A-Za-z0-9_.:/\[\]@+-]/g, "-");
  return cleaned || "root";
}

/** Log and failure-diagnostic encoding. It names the rejection and omits the rejected characters. */
export function formatOutboundBoundaryField(diagnostic: OutboundBoundaryDiagnostic): string {
  const component = COMPONENT_CODE[diagnostic.payloadComponent] ?? "payload";
  const origin = ORIGIN_CODE[diagnostic.dataOrigin] ?? "record";
  const rule = RULE_CODE[diagnostic.rejectionRule] ?? "rejected";
  const length = Math.max(0, Math.trunc(diagnostic.rejectedValueLength));
  let windowId = fieldChars(diagnostic.windowId).slice(0, 64);
  let path = fieldChars(diagnostic.fieldPath);
  const build = () => `b@${windowId}/c@${component}/p@${path}/o@${origin}/r@${rule}/n@${length}`;
  let field = build();
  while (field.length > 128 && path.includes(".")) {
    path = path.slice(path.indexOf(".") + 1);
    field = build();
  }
  while (field.length > 128 && windowId.length > 1) {
    windowId = windowId.slice(0, Math.max(1, windowId.length - 8));
    field = build();
  }
  if (field.length > 128) field = field.slice(0, 128);
  if (!BOUNDARY_FIELD.test(field) || SENSITIVE_WORD.test(field)) {
    return `b@window/c@${component}/p@root/o@${origin}/r@${rule}/n@${length}`.slice(0, 128);
  }
  return field;
}
