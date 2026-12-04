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

export type JudgmentDropReason = "a" | "b" | "c" | "d" | "e" | "f" | "g" | "h";

export type JudgmentDrop = { readonly reason: JudgmentDropReason };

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

export type JudgmentBasisKind = "calculation" | "check" | "chain" | "note" | "referenceTable";

export type JudgmentGuardInput = {
  readonly audience: "customer" | "professional";
  /** Parallel to sections. Absent or empty means the section allows no judgments. */
  readonly judgmentBasis: readonly (readonly string[] | null | undefined)[];
  readonly facts: readonly { readonly id: string; readonly quote: string; readonly valueAsWritten: string }[];
  readonly calculations: readonly { readonly id: string; readonly value: string }[];
  readonly checks: readonly { readonly id: string; readonly verdict: string }[];
  readonly chains: readonly { readonly id: string; readonly rows: number }[];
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

function directionFailure(text: string, basis: readonly string[], rules: readonly JudgmentRule[], values: ReadonlyMap<string, string>): boolean {
  for (const rule of rules) {
    if (rule.basis.length === 0 || !rule.basis.every((id) => basis.includes(id))) continue;
    const value = difference(rule, values);
    if (value == null) return true;
    const label = matchingLabel(rule, value);
    if (!label) return true;
    const hasLabelWord = label.words.some((word) => containsWhole(text, word));
    const otherWords = rule.labels.filter((item) => item !== label).flatMap((item) => item.words);
    const hasOther = otherWords.some((word) => containsWhole(text, word));
    if (!hasLabelWord || hasOther) return true;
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
};

function prepare(input: JudgmentGuardInput): Prepared {
  return {
    facts: new Map(input.facts.map((fact) => [fact.id, { quote: fact.quote, value: fact.valueAsWritten }])),
    knownFacts: new Set(input.facts.map((fact) => fact.id)),
    calculations: new Map(input.calculations.filter((row) => row.value.trim() !== "").map((row) => [row.id, row.value])),
    checks: new Map(input.checks.filter((row) => row.verdict.trim() !== "").map((row) => [row.id, row.verdict])),
    chains: new Map(input.chains.map((row) => [row.id, row.rows])),
    kinds: new Map(input.basisKinds.map((row) => [row.id, row.kind])),
  };
}

function basisPresent(id: string, prepared: Prepared): boolean {
  const kind = prepared.kinds.get(id) ?? (id.startsWith("note:") ? "note" : id.startsWith("referenceTable:") ? "referenceTable" : id.startsWith("calculation:") ? "calculation" : id.startsWith("check:") ? "check" : id.startsWith("chain:") ? "chain" : null);
  if (kind === "note" || kind === "referenceTable") return true;
  if (kind === "calculation") return prepared.calculations.has(id);
  if (kind === "check") return prepared.checks.has(id);
  if (kind === "chain") return (prepared.chains.get(id) ?? 0) > 0;
  return false;
}

function structuralFailure(
  sentence: JudgmentSentence,
  allowed: readonly string[] | null | undefined,
  prepared: Prepared,
): JudgmentDropReason | null {
  const basis = sentence.basis ?? [];
  if (!allowed || allowed.length === 0 || basis.length === 0 || basis.some((id) => !allowed.includes(id))) return "a";
  if (sentence.factIds.length === 0 || sentence.factIds.some((id) => !prepared.knownFacts.has(id))) return "b";
  if (basis.some((id) => !basisPresent(id, prepared))) return "c";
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
    let sectionKept = 0;
    const paragraphs = section.paragraphs.flatMap((paragraph) => {
      const sentences = paragraph.sentences.filter((sentence) => {
        if (sentence.kind !== "judgment") return true;
        const structural = structuralFailure(sentence, allowed, prepared);
        const overCap = sectionKept >= caps.section || reportKept >= caps.report;
        const basis = sentence.basis ?? [];
        const reason: JudgmentDropReason | null =
          structural ??
          (overCap ? "e" : null) ??
          (numberFailure(sentence.text, sentence.factIds, basis, prepared.facts, prepared.calculations) ? "f" : null) ??
          (directionFailure(sentence.text, basis, input.rules, prepared.calculations) ? "g" : null);
        if (reason) {
          dropped.push({ reason });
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

/** Reasons f and g on one judgment that already passed a–e. Null means the text still holds. */
export function rewrittenJudgmentFailure(
  sentence: JudgmentSentence,
  input: JudgmentGuardInput,
): "f" | "g" | null {
  if (sentence.kind !== "judgment") return null;
  const prepared = prepare(input);
  const basis = sentence.basis ?? [];
  if (numberFailure(sentence.text, sentence.factIds, basis, prepared.facts, prepared.calculations)) return "f";
  if (directionFailure(sentence.text, basis, input.rules, prepared.calculations)) return "g";
  return null;
}

export function normalizeRepeatedSentence(text: string): string {
  return straight(text).toLowerCase().replace(/\s+/g, " ").trim().replace(/\.+$/, "");
}

/** Drops a sentence whose normalised text equals an earlier sentence in the same report. */
export function dropRepeatedSentences<T extends { readonly paragraphs: readonly { readonly sentences: readonly { readonly text: string }[] }[] }>(
  sections: readonly T[],
): { sections: T[]; dropped: number } {
  const seen = new Set<string>();
  let dropped = 0;
  const next = sections.map((section) => {
    const paragraphs = section.paragraphs.flatMap((paragraph) => {
      const sentences = paragraph.sentences.filter((sentence) => {
        const key = normalizeRepeatedSentence(sentence.text);
        if (key !== "" && seen.has(key)) {
          dropped += 1;
          return false;
        }
        if (key !== "") seen.add(key);
        return true;
      });
      return sentences.length > 0 ? [{ ...paragraph, sentences }] : [];
    });
    return { ...section, paragraphs };
  });
  return { sections: next, dropped };
}
