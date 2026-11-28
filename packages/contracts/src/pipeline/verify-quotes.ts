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

export type OutboundPrivacyBoundary = {
  pages: readonly { text: string }[];
  /** Written values and quotations. Short values count. Pack terms are not sensitive. */
  recordValues?: readonly string[];
  /** Exact Domain Pack strings. They stay even when the same words appear in a record. */
  packVocabulary?: readonly string[];
};

function packSet(boundary: OutboundPrivacyBoundary): Set<string> {
  return new Set(boundary.packVocabulary ?? []);
}

function recordNeedles(boundary: OutboundPrivacyBoundary, pack: ReadonlySet<string>): string[] {
  const needles: string[] = [];
  const seen = new Set<string>();
  for (const value of boundary.recordValues ?? []) {
    const trimmed = value.trim();
    if (trimmed.length < 2 || pack.has(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    needles.push(trimmed);
  }
  return needles;
}

/** True when this string is a withheld record value or a page excerpt, and not a pack term. */
export function recordStringLeaks(value: string, boundary: OutboundPrivacyBoundary): boolean {
  const trimmed = value.trim();
  const pack = packSet(boundary);
  if (pack.has(trimmed)) return false;
  if (containsRecordExcerpt(trimmed, boundary.pages)) return true;
  for (const needle of recordNeedles(boundary, pack)) {
    if (trimmed === needle) return true;
    if (needle.length >= RECORD_VALUE_CONTAINED_MIN && trimmed.includes(needle)) return true;
  }
  return false;
}

function instructionStringLeaks(value: string, boundary: OutboundPrivacyBoundary): boolean {
  const trimmed = value.trim();
  const pack = packSet(boundary);
  if (trimmed === "" || pack.has(trimmed)) return false;
  if (containsRecordExcerpt(trimmed, boundary.pages)) return true;
  for (const needle of recordNeedles(boundary, pack)) {
    if (needle.length >= INSTRUCTION_VALUE_MIN && trimmed.includes(needle)) return true;
  }
  return false;
}

function boundaryObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** True when a payload carries a conclusion key or a page-text key. Subject, attribute, and category are not exempt. */
export function recordPayloadForbidden(value: unknown): boolean {
  if (Array.isArray(value)) return value.some((item) => recordPayloadForbidden(item));
  if (!boundaryObject(value)) return false;
  return Object.entries(value).some(([key, child]) =>
    RECORD_BOUNDARY_FORBIDDEN_KEYS.has(key) || RECORD_BOUNDARY_QUOTE_KEYS.has(key) || recordPayloadForbidden(child));
}

/**
 * True when serialized payload contains a page that is not itself one fact's written value.
 * A written value is allowed only under `facts[].valueAsWritten`. Other record-derived strings are not.
 */
export function fieldMappingRequestLeaksRecordText(
  payload: unknown,
  pages: readonly { text: string }[],
): boolean {
  if (recordPayloadForbidden(payload)) return true;
  const serialized = JSON.stringify(payload);
  const allowed = new Set<string>();
  if (boundaryObject(payload) && Array.isArray(payload.facts)) {
    for (const fact of payload.facts) {
      if (boundaryObject(fact) && typeof fact.valueAsWritten === "string") allowed.add(fact.valueAsWritten);
    }
  }
  return pages.some((page) => {
    const text = page.text;
    return text.length > 0 && serialized.includes(text) && !allowed.has(text);
  });
}

function payloadStringsLeak(payload: unknown, boundary: OutboundPrivacyBoundary): boolean {
  if (typeof payload === "string") return recordStringLeaks(payload, boundary);
  if (Array.isArray(payload)) return payload.some((item) => payloadStringsLeak(item, boundary));
  if (boundaryObject(payload)) return Object.values(payload).some((item) => payloadStringsLeak(item, boundary));
  return false;
}

/**
 * Structural outbound check. Forbidden record keys are rejected.
 * A string leaks when it is a written value, a quotation, or a page excerpt.
 * An exact Domain Pack term does not leak.
 */
export function outboundPayloadLeaksRecord(payload: unknown, boundary: OutboundPrivacyBoundary): boolean {
  if (recordPayloadForbidden(payload)) return true;
  if (fieldMappingRequestLeaksRecordText(payload, boundary.pages)) return true;
  return payloadStringsLeak(payload, boundary);
}

/** Fenced case data is checked as data. Surrounding instructions are checked for longer record values. */
export function outboundTextLeaksRecord(text: string, boundary: OutboundPrivacyBoundary): boolean {
  const fence = /<<<UNTRUSTED_DATA>>>\n([\s\S]*?)\n<<<END UNTRUSTED_DATA>>>/g;
  let cursor = 0;
  for (const match of text.matchAll(fence)) {
    const index = match.index ?? 0;
    if (plainTextLeaks(text.slice(cursor, index), boundary)) return true;
    if (fencedPayloadLeaks(match[1] ?? "", boundary)) return true;
    cursor = index + match[0].length;
  }
  return plainTextLeaks(text.slice(cursor), boundary);
}

function fencedPayloadLeaks(body: string, boundary: OutboundPrivacyBoundary): boolean {
  try {
    const parsed: unknown = JSON.parse(body);
    const serialized = JSON.stringify(parsed);
    if (boundary.pages.some((page) => page.text.length > 0 && serialized.includes(page.text))) return true;
    return payloadStringsLeak(parsed, boundary);
  } catch {
    return recordStringLeaks(body, boundary);
  }
}

function plainTextLeaks(text: string, boundary: OutboundPrivacyBoundary): boolean {
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        if (outboundPayloadLeaksRecord(JSON.parse(trimmed), boundary)) return true;
        continue;
      } catch {
        // A line that only looks like JSON stays instruction text.
      }
    }
    if (instructionStringLeaks(line, boundary)) return true;
  }
  return false;
}
