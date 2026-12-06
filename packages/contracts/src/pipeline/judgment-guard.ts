/**
 * Code guard for writer judgments. A judgment stays only when its section allows the basis,
 * the cited facts are verified, the basis has a result, and the sentence stays inside the
 * pack's direction rules. The verification call is separate and fail-closed.
 */

export const JUDGMENT_CAPS = {
  customer: { section: 2, report: 6 },
  professional: { section: 3, report: 10 },
} as const;

/** Core phrases a judgment must not contain. Matched case-insensitively as whole words. */
export const JUDGMENT_FORBIDDEN_PHRASES = [
  "illegal",
  "unlawful",
  "violation",
  "violates",
  "non-compliant",
  "noncompliant",
  "lawsuit",
  "sue",
  "guarantee",
  "guaranteed",
  "definitely will",
  "will refuse",
  "will deny",
  "should sign",
  "should not sign",
  "don't sign",
  "do not sign",
] as const;

export type JudgmentDropReason = "a" | "b" | "c" | "d" | "e" | "f" | "g" | "h" | "i";

export type JudgmentCheckerVerdict = "NOT_SUPPORTED" | "UNSURE";

/** One dropped judgment, with enough of the sentence to see why. Text and checker reason stay within 400 characters. */
export type JudgmentDrop = {
  readonly reason: JudgmentDropReason;
  readonly section: string;
  readonly text: string;
  readonly factIds: readonly string[];
  readonly basis: readonly string[];
  readonly checkerVerdict?: JudgmentCheckerVerdict | null;
  readonly checkerReason?: string | null;
};

const JUDGMENT_RECORD_LIMIT = 400;

export function clipJudgmentRecord(text: string): string {
  return text.length <= JUDGMENT_RECORD_LIMIT ? text : text.slice(0, JUDGMENT_RECORD_LIMIT);
}

export function describeJudgmentDrop(
  reason: JudgmentDropReason,
  section: string,
  sentence: JudgmentSentence,
  checker?: { readonly verdict: JudgmentCheckerVerdict | null; readonly reason: string | null },
): JudgmentDrop {
  const drop: JudgmentDrop = {
    reason,
    section,
    text: clipJudgmentRecord(sentence.text),
    factIds: [...sentence.factIds],
    basis: [...(sentence.basis ?? [])],
  };
  if (reason !== "h") return drop;
  return {
    ...drop,
    checkerVerdict: checker?.verdict ?? null,
    checkerReason: checker?.reason == null ? null : clipJudgmentRecord(checker.reason),
  };
}

export type JudgmentSentence = {
  readonly text: string;
  readonly factIds: readonly string[];
  readonly kind?: "framing" | "general" | "judgment";
  readonly basis?: readonly string[];
};

export type JudgmentSection<T extends { readonly paragraphs: readonly { readonly sentences: readonly JudgmentSentence[] }[] }> = T;

type JudgmentRuleLabel = {
  readonly name: string;
  readonly min?: number;
  readonly max?: number;
  readonly words: readonly string[];
};

export type JudgmentRule = {
  readonly id: string;
  readonly basis: readonly string[];
  readonly compute: string;
  readonly labels: readonly JudgmentRuleLabel[];
};

export type JudgmentBasisKind = "calculation" | "check" | "chain" | "note" | "referenceTable" | "rankGroup";

export type JudgmentIssueRef = {
  readonly id: string;
  readonly checks: readonly { readonly id: string }[];
};

export type JudgmentGuardInput = {
  readonly audience: "customer" | "professional";
  /** Parallel to sections. Absent or empty means the section allows no judgments. */
  readonly judgmentBasis: readonly (readonly string[] | null | undefined)[];
  readonly facts: readonly { readonly id: string; readonly quote: string; readonly valueAsWritten: string }[];
  readonly calculations: readonly { readonly id: string; readonly value: string }[];
  readonly checks: readonly { readonly id: string; readonly verdict: string }[];
  readonly chains: readonly { readonly id: string; readonly rows: number; readonly missing?: boolean }[];
  /** Phrases that name the record. Absent or empty skips the record rule. */
  readonly recordPhrases?: readonly string[];
  /** Checks a requestable-document gap would settle. */
  readonly documentSettledCheckIds: readonly string[];
  /** Parallel to sections. A menu lets `rankGroup:*` cite any id in it. */
  readonly issueMenus?: readonly (readonly JudgmentIssueRef[] | null | undefined)[];
  readonly basisKinds: readonly { readonly id: string; readonly kind: JudgmentBasisKind }[];
  readonly rules: readonly JudgmentRule[];
};

export type JudgmentDropResult<T extends { readonly paragraphs: readonly { readonly sentences: readonly JudgmentSentence[] }[] }> = {
  readonly sections: T[];
  readonly kept: number;
  readonly dropped: readonly JudgmentDrop[];
};

function straight(text: string): string {
  return text.replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
}

/** Digit sequences, ignoring thousands commas and a trailing percent. */
export function judgmentDigitSequences(text: string): string[] {
  const withoutCommas = text.replace(/(\d),(?=\d)/g, "$1");
  const withoutPercent = withoutCommas.replace(/(\d+(?:\.\d+)?)%/g, "$1");
  return withoutPercent.match(/\d+/g) ?? [];
}

function containsWhole(text: string, phrase: string): boolean {
  const needle = straight(phrase).trim();
  if (needle === "") return false;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, "iu").test(straight(text));
}

export function judgmentHasForbiddenPhrase(text: string): boolean {
  return JUDGMENT_FORBIDDEN_PHRASES.some((phrase) => containsWhole(text, phrase));
}

function sameIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

/** A rewrite of a judgment is rejected when fact ids or basis differ. */
export function judgmentRewriteKeepsGrounding(
  sentence: JudgmentSentence,
  rewrite: { readonly factIds: readonly string[]; readonly basis?: readonly string[] },
): boolean {
  const factsOk = sameIds(sentence.factIds, rewrite.factIds);
  const basisOk = rewrite.basis == null || sameIds(sentence.basis ?? [], rewrite.basis);
  return factsOk && basisOk;
}

function numericValue(value: string): number | null {
  const match = value.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const number = Number(match[0]);
  return Number.isFinite(number) ? number : null;
}

function difference(rule: JudgmentRule, values: ReadonlyMap<string, string>): number | null {
  const match = /^DIFFERENCE\(\s*([^,\s]+)\s*,\s*([^)\s]+)\s*\)$/.exec(rule.compute.trim());
  const leftId = match?.[1] ?? rule.basis[0];
  const rightId = match?.[2] ?? rule.basis[1];
  if (!leftId || !rightId) return null;
  const left = values.get(leftId);
  const right = values.get(rightId);
  if (left == null || right == null) return null;
  const leftNumber = numericValue(left);
  const rightNumber = numericValue(right);
  if (leftNumber == null || rightNumber == null) return null;
  return leftNumber - rightNumber;
}

function matchingLabel(rule: JudgmentRule, value: number): JudgmentRuleLabel | null {
  const matches = rule.labels.filter((label) => {
    const min = label.min ?? Number.NEGATIVE_INFINITY;
    const max = label.max ?? Number.POSITIVE_INFINITY;
    return value >= min && value < max;
  });
  return matches.length === 1 ? matches[0]! : null;
}

/** The rule's difference and the one label whose band contains it. */
export function judgmentRuleOutcome(
  rule: JudgmentRule,
  values: ReadonlyMap<string, string>,
): { value: number; label: string } | null {
  const value = difference(rule, values);
  if (value == null) return null;
  const label = matchingLabel(rule, value);
  if (!label) return null;
  return { value, label: label.name };
}

const NEGATION_TOKENS = new Set([
  "not",
  "no",
  "never",
  "won't",
  "doesn't",
  "isn't",
  "can't",
  "cannot",
]);

const ABSENCE_WORDS = new Set(["missing", "absent", "without", "lacks", "lacking", "none"]);

/** The sentence states that something is not there. */
export function judgmentStatesAbsence(text: string): boolean {
  const words = straight(text).match(/[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)?/g) ?? [];
  return words.some((word) => {
    const plain = straight(word).toLowerCase();
    return NEGATION_TOKENS.has(plain) || plain.endsWith("n't") || ABSENCE_WORDS.has(plain);
  });
}

function negationToken(token: string): boolean {
  const word = straight(token).toLowerCase();
  return NEGATION_TOKENS.has(word) || word.endsWith("n't");
}

const WINDOW_NEGATIONS = new Set(["without", "nor", "neither"]);

/**
 * A label word is negated when, within the three words before it, there is a negation token,
 * "without", "nor", or "neither", or the adjacent pair "rather than" or "instead of".
 */
function precededByNegation(text: string, matchIndex: number): boolean {
  const words = straight(text).slice(0, matchIndex).match(/[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)?/g) ?? [];
  const window = words.slice(-3);
  if (window.some((word) => negationToken(word) || WINDOW_NEGATIONS.has(straight(word).toLowerCase()))) return true;
  const lowered = window.map((word) => straight(word).toLowerCase());
  for (let index = 0; index < lowered.length - 1; index += 1) {
    const pair = `${lowered[index]} ${lowered[index + 1]}`;
    if (pair === "rather than" || pair === "instead of") return true;
  }
  return false;
}

function phraseIndexes(text: string, phrase: string): number[] {
  const needle = straight(phrase).trim();
  if (needle === "") return [];
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(?:^|[^\\p{L}\\p{N}])(${escaped})(?=$|[^\\p{L}\\p{N}])`, "giu");
  const indexes: number[] = [];
  const plain = straight(text);
  for (const match of plain.matchAll(pattern)) {
    const word = match[1] ?? "";
    const start = match.index ?? 0;
    indexes.push(start + match[0].indexOf(word));
  }
  return indexes;
}

/** A negated closes or widens word is read as keeps. A negated keeps word matches no label. */
function effectiveLabelName(name: string, negated: boolean): string | null {
  const key = name.trim().toLowerCase();
  if (!negated) return key;
  if (key === "closes" || key === "widens") return "keeps";
  return null;
}

function labelsInText(text: string, rule: JudgmentRule): Set<string> {
  const found = new Set<string>();
  for (const label of rule.labels) {
    for (const word of label.words) {
      for (const index of phraseIndexes(text, word)) {
        const effective = effectiveLabelName(label.name, precededByNegation(text, index));
        if (effective) found.add(effective);
      }
    }
  }
  return found;
}

function directionFailure(text: string, basis: readonly string[], rules: readonly JudgmentRule[], values: ReadonlyMap<string, string>): boolean {
  for (const rule of rules) {
    if (rule.basis.length === 0 || !rule.basis.every((id) => basis.includes(id))) continue;
    const value = difference(rule, values);
    if (value == null) return true;
    const label = matchingLabel(rule, value);
    if (!label) return true;
    const present = labelsInText(text, rule);
    const expected = label.name.trim().toLowerCase();
    if (!present.has(expected)) return true;
    for (const name of present) if (name !== expected) return true;
  }
  return false;
}

function numberFailure(
  text: string,
  factIds: readonly string[],
  basis: readonly string[],
  facts: ReadonlyMap<string, { quote: string; value: string }>,
  calculations: ReadonlyMap<string, string>,
): boolean {
  const allowed = new Set<string>();
  for (const factId of factIds) {
    const fact = facts.get(factId);
    if (!fact) continue;
    for (const sequence of [...judgmentDigitSequences(fact.quote), ...judgmentDigitSequences(fact.value)]) allowed.add(sequence);
  }
  for (const id of basis) {
    const value = calculations.get(id);
    if (value == null) continue;
    for (const sequence of judgmentDigitSequences(value)) allowed.add(sequence);
  }
  return judgmentDigitSequences(text).some((sequence) => !allowed.has(sequence));
}

type Prepared = {
  facts: Map<string, { quote: string; value: string }>;
  knownFacts: Set<string>;
  calculations: Map<string, string>;
  checks: Map<string, string>;
  chains: Map<string, number>;
  kinds: Map<string, JudgmentBasisKind>;
  recordPhrases: string[];
};

function prepare(input: JudgmentGuardInput): Prepared {
  return {
    facts: new Map(input.facts.map((fact) => [fact.id, { quote: fact.quote, value: fact.valueAsWritten }])),
    knownFacts: new Set(input.facts.map((fact) => fact.id)),
    calculations: new Map(input.calculations.filter((row) => row.value.trim() !== "").map((row) => [row.id, row.value])),
    checks: new Map(input.checks.filter((row) => row.verdict.trim() !== "").map((row) => [row.id, row.verdict])),
    chains: new Map(input.chains.map((row) => [row.id, row.rows])),
    kinds: new Map(input.basisKinds.map((row) => [row.id, row.kind])),
    recordPhrases: [...(input.recordPhrases ?? [])].map((phrase) => phrase.trim()).filter((phrase) => phrase !== ""),
  };
}

function basisPresent(id: string, prepared: Prepared, menuIds: ReadonlySet<string>): boolean {
  if (id.startsWith("rankGroup:")) return menuIds.has(id);
  const kind = prepared.kinds.get(id) ?? (id.startsWith("note:") ? "note" : id.startsWith("referenceTable:") ? "referenceTable" : id.startsWith("calculation:") ? "calculation" : id.startsWith("check:") ? "check" : id.startsWith("chain:") ? "chain" : null);
  if (kind === "note" || kind === "referenceTable") return true;
  if (kind === "rankGroup") return menuIds.has(id);
  if (kind === "calculation") return prepared.calculations.has(id);
  if (kind === "check") return prepared.checks.has(id);
  if (kind === "chain") return (prepared.chains.get(id) ?? 0) > 0;
  return false;
}

function basisAllowed(id: string, allowed: readonly string[], menuIds: ReadonlySet<string>): boolean {
  if (allowed.includes(id)) return true;
  return allowed.includes("rankGroup:*") && menuIds.has(id);
}

function sectionHeading(section: object): string {
  const heading = (section as { heading?: unknown }).heading;
  return typeof heading === "string" ? heading : "";
}

function structuralFailure(
  sentence: JudgmentSentence,
  allowed: readonly string[] | null | undefined,
  prepared: Prepared,
  menu: readonly JudgmentIssueRef[] | null | undefined,
): JudgmentDropReason | null {
  const basis = sentence.basis ?? [];
  const menuIds = new Set((menu ?? []).map((item) => item.id));
  if (!allowed || allowed.length === 0 || basis.length === 0 || basis.some((id) => !basisAllowed(id, allowed, menuIds))) return "a";
  if (sentence.factIds.length === 0 || sentence.factIds.some((id) => !prepared.knownFacts.has(id))) return "b";
  if (basis.some((id) => !basisPresent(id, prepared, menuIds))) return "c";
  if (judgmentHasForbiddenPhrase(sentence.text)) return "d";
  return null;
}

/**
 * Drops a judgment for the first of a–g that fails. Later sentences see the caps of those kept.
 * Reason h is recorded by the verification call, which is not part of this function.
 */
export function dropInvalidJudgments<T extends { readonly paragraphs: readonly { readonly sentences: readonly JudgmentSentence[] }[] }>(
  sections: readonly T[],
  input: JudgmentGuardInput,
): JudgmentDropResult<T> {
  const prepared = prepare(input);
  const caps = JUDGMENT_CAPS[input.audience];
  const dropped: JudgmentDrop[] = [];
  let reportKept = 0;
  let kept = 0;
  const next = sections.map((section, sectionIndex) => {
    const allowed = input.judgmentBasis[sectionIndex];
    const menu = input.issueMenus?.[sectionIndex];
    let sectionKept = 0;
    const paragraphs = section.paragraphs.flatMap((paragraph) => {
      const sentences = paragraph.sentences.filter((sentence) => {
        if (sentence.kind !== "judgment") return true;
        const structural = structuralFailure(sentence, allowed, prepared, menu);
        const overCap = sectionKept >= caps.section || reportKept >= caps.report;
        const basis = sentence.basis ?? [];
        const reason: JudgmentDropReason | null =
          structural ??
          (overCap ? "e" : null) ??
          (numberFailure(sentence.text, sentence.factIds, basis, prepared.facts, prepared.calculations) ? "f" : null) ??
          (directionFailure(sentence.text, basis, input.rules, prepared.calculations) ? "g" : null);
        if (reason) {
          dropped.push(describeJudgmentDrop(reason, sectionHeading(section), sentence));
          return false;
        }
        sectionKept += 1;
        reportKept += 1;
        kept += 1;
        return true;
      });
      return sentences.length > 0 ? [{ ...paragraph, sentences }] : [];
    });
    return { ...section, paragraphs };
  });
  return { sections: next, kept, dropped };
}

function checksNamedByBasis(id: string, input: JudgmentGuardInput): string[] {
  if (id.startsWith("check:")) return [id];
  if (!id.startsWith("rankGroup:")) return [];
  for (const menu of input.issueMenus ?? []) {
    const item = menu?.find((row) => row.id === id);
    if (item) return item.checks.map((check) => check.id);
  }
  return [];
}

/**
 * A record phrase is required only when the judgment states an absence and rests on a check
 * that a missing requestable document would settle. A rank group counts as its checks.
 */
export function judgmentNeedsRecordPhrase(sentence: JudgmentSentence, input: JudgmentGuardInput): boolean {
  const prepared = prepare(input);
  if (prepared.recordPhrases.length === 0 || sentence.kind !== "judgment") return false;
  if (!judgmentStatesAbsence(sentence.text)) return false;
  const settled = new Set(input.documentSettledCheckIds);
  if (settled.size === 0) return false;
  for (const id of sentence.basis ?? []) {
    if (checksNamedByBasis(id, input).some((checkId) => settled.has(checkId))) return true;
  }
  return false;
}

export function judgmentHasRecordPhrase(text: string, phrases: readonly string[]): boolean {
  return phrases.some((phrase) => containsWhole(text, phrase));
}

function recordGap(sentence: JudgmentSentence, input: JudgmentGuardInput): boolean {
  const phrases = input.recordPhrases ?? [];
  return judgmentNeedsRecordPhrase(sentence, input) && !judgmentHasRecordPhrase(sentence.text, phrases);
}

/** Reasons f and g on one judgment that already passed a–e, then i when the record is still unnamed. Null means the text still holds. */
export function rewrittenJudgmentFailure(
  sentence: JudgmentSentence,
  input: JudgmentGuardInput,
): "f" | "g" | "i" | null {
  if (sentence.kind !== "judgment") return null;
  const prepared = prepare(input);
  const basis = sentence.basis ?? [];
  if (numberFailure(sentence.text, sentence.factIds, basis, prepared.facts, prepared.calculations)) return "f";
  if (directionFailure(sentence.text, basis, input.rules, prepared.calculations)) return "g";
  if (recordGap(sentence, input)) return "i";
  return null;
}

/**
 * After a rewrite. A changed sentence is checked for f, g, and i.
 * A sentence the rewrite left as written is dropped only when it still lacks a record phrase.
 */
export function judgmentFailureAfterRewrite(
  sentence: JudgmentSentence,
  previousText: string | null,
  input: JudgmentGuardInput,
): "f" | "g" | "i" | null {
  if (sentence.kind !== "judgment") return null;
  const changed = previousText != null && previousText !== sentence.text;
  if (changed) return rewrittenJudgmentFailure(sentence, input);
  return recordGap(sentence, input) ? "i" : null;
}

export function normalizeRepeatedSentence(text: string): string {
  return straight(text).toLowerCase().replace(/\s+/g, " ").trim().replace(/\.+$/, "");
}

const REPEAT_STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "of", "to", "for", "in", "on", "with", "is", "are", "was", "were",
  "be", "been", "being", "this", "that", "it", "its", "my", "your", "our", "what", "who", "when",
  "where", "how", "why", "do", "does", "did", "not", "no", "at", "by", "from", "as", "if", "we",
  "they", "them", "their", "i", "you", "me", "will", "can", "could", "would", "should", "about",
  "into", "than", "then", "so", "but", "just", "have", "has", "had", "don't", "doesn't", "didn't",
  "won't", "isn't", "it's", "that's",
]);

function contentWords(text: string): Set<string> {
  const words = straight(text).toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, " ").split(/\s+/);
  const set = new Set<string>();
  for (const word of words) {
    const cleaned = word.replace(/^'+|'+$/g, "");
    if (cleaned === "" || REPEAT_STOP_WORDS.has(cleaned)) continue;
    set.add(cleaned);
  }
  return set;
}

function jaccard(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  const union = left.size + right.size - shared;
  return union === 0 ? 0 : shared / union;
}

/**
 * Drops a sentence whose normalised text equals an earlier sentence in the report,
 * and a near-duplicate (Jaccard 0.8 or more, after stop words) of an earlier sentence in the same section.
 */
export function dropRepeatedSentences<T extends { readonly paragraphs: readonly { readonly sentences: readonly { readonly text: string }[] }[] }>(
  sections: readonly T[],
): { sections: T[]; dropped: number } {
  const seen = new Set<string>();
  let dropped = 0;
  const next = sections.map((section) => {
    const earlier = new Set<string>();
    const earlierWords: Set<string>[] = [];
    const paragraphs = section.paragraphs.flatMap((paragraph) => {
      const sentences = paragraph.sentences.filter((sentence) => {
        const key = normalizeRepeatedSentence(sentence.text);
        if (key !== "" && (seen.has(key) || earlier.has(key))) {
          dropped += 1;
          return false;
        }
        const words = contentWords(sentence.text);
        if (earlierWords.some((prior) => jaccard(words, prior) >= 0.8)) {
          dropped += 1;
          return false;
        }
        if (key !== "") {
          seen.add(key);
          earlier.add(key);
        }
        if (words.size > 0) earlierWords.push(words);
        return true;
      });
      return sentences.length > 0 ? [{ ...paragraph, sentences }] : [];
    });
    return { ...section, paragraphs };
  });
  return { sections: next, dropped };
}
