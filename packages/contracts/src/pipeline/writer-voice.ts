/**
 * Compiles a reader voice into the writer system prompt and checks the sentences that come back.
 * Pure. No model call. Pack text is data inside the Voice section.
 */
import { createHash } from "node:crypto";

import type { ReaderVoice } from "./domain-pack-source";
import { acceptReadingGradeRewrite } from "./reading-grade";

export const READER_VOICE_PLACEHOLDER = "{{READER_VOICE}}";

/** One framing sentence per section, and three in the whole report. */
export const FRAMING_PER_SECTION = 1;
export const FRAMING_PER_REPORT = 3;

/** General advice: three sentences per section, eight in the whole report. */
export const GENERAL_PER_SECTION = 3;
export const GENERAL_PER_REPORT = 8;

/**
 * Unnamed-subject fallbacks. The professional phrase is the noun the writer contract requires
 * when the study does not name a person. Domain-word lint skips this file for that phrase.
 */
const UNNAMED_CUSTOMER_SUBJECT = "your child";
const UNNAMED_PROFESSIONAL_SUBJECT = "the student";

/** Domain-agnostic phrases the writer must not lean on. Matched case-insensitively. */
export const CORE_AI_TICS = [
  "it's important to note",
  "it is important to note",
  "overall,",
  "in summary",
  "in conclusion",
  "rest assured",
  "don't worry",
  "navigate",
  "journey",
  "empower",
  "delve",
  "rest easy",
  "please note",
] as const;

export type WriterVoiceContext = {
  readonly firstName: string | null;
  readonly audience: "customer" | "professional";
};

export type CompiledWriterPrompt = {
  readonly text: string;
  readonly digest: string;
};

export type VoiceSentence = {
  readonly text: string;
  readonly factIds: readonly string[];
  readonly kind?: "framing" | "general" | "judgment";
  readonly basis?: readonly string[];
};

export type VoiceGradeSection = {
  readonly heading: string;
  readonly sentences: readonly VoiceSentence[];
};

export type VoiceIssue = { readonly code: string; readonly message: string };

/** Drops lines that start with `#` so pack text cannot add a heading that looks like a system section. */
export function stripPackHeadingLines(value: string): string {
  return value
    .split(/\r?\n/)
    .filter((line) => !line.startsWith("#"))
    .join("\n")
    .trim();
}

function sha256Digest(text: string): string {
  return `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`;
}

/** The name report headings use, or the audience fallback when the study does not name anyone. */
export function voiceSubjectName(context: WriterVoiceContext): string {
  const named = context.firstName?.trim() ?? "";
  if (named !== "") return named;
  return context.audience === "professional" ? UNNAMED_PROFESSIONAL_SUBJECT : UNNAMED_CUSTOMER_SUBJECT;
}

function fillFirstName(template: string, name: string): string {
  return template.replace(/\{first name\}/gi, name).trim();
}

function cleanedList(values: readonly string[]): string[] {
  return values.map((value) => stripPackHeadingLines(value)).filter((value) => value !== "");
}

/** Reassurances with `{first name}` filled. These are the only uncited sentences the writer may copy. */
export function filledReassurances(voice: ReaderVoice | null | undefined, context: WriterVoiceContext): string[] {
  if (!voice) return [];
  const name = voiceSubjectName(context);
  return voice.reassurances.map((line) => fillFirstName(stripPackHeadingLines(line), name)).filter((line) => line !== "");
}

export function voiceAvoidWords(voice: ReaderVoice | null | undefined): string[] {
  if (!voice) return [];
  return cleanedList(voice.avoidWords);
}

function quoteList(values: readonly string[]): string {
  return values.map((value) => `"${value}"`).join(", ");
}

function renderVoice(voice: ReaderVoice, context: WriterVoiceContext): string {
  const order = cleanedList(voice.order);
  const avoid = voiceAvoidWords(voice);
  const prefer = cleanedList(voice.preferPhrases);
  const reassurances = filledReassurances(voice, context);
  const guidance = cleanedList(voice.guidance ?? []);
  const examples = voice.examples.flatMap((example) => {
    const before = stripPackHeadingLines(example.before);
    const after = stripPackHeadingLines(example.after);
    if (before === "" || after === "") return [];
    return [`Before: ${before}`, `After: ${after}`];
  });
  const lines = [
    "## Voice",
    `Write as ${stripPackHeadingLines(voice.writerRole)}. Address ${stripPackHeadingLines(voice.address)}. Tone: ${stripPackHeadingLines(voice.stance)}.`,
    "In each section, go in this order:",
    ...order.map((item, index) => `${index + 1}. ${item}`),
    `Never use these words or phrases: ${quoteList(avoid)}.`,
    `Reach for phrases like: ${quoteList(prefer)}.`,
    "Approved reassurances (the only sentences you may write without a fact; copy exactly):",
    reassurances.length === 0 ? "None." : reassurances.join("\n"),
    "These examples show the voice. Never copy their facts:",
    ...examples,
  ];
  if (guidance.length > 0) {
    lines.push("General advice you may use or adapt (only in sections that allow general advice):");
    lines.push(...guidance);
  }
  return lines.join("\n");
}

/**
 * Replaces `{{READER_VOICE}}` with the Voice section, or with an empty string when the pack has no voice.
 * The digest is of the text actually sent, so a report can record which voice wrote it.
 */
export function compileWriterSystemPrompt(
  basePrompt: string,
  voice: ReaderVoice | null | undefined,
  context: WriterVoiceContext,
): CompiledWriterPrompt {
  const section = voice ? renderVoice(voice, context) : "";
  const text = basePrompt.split(READER_VOICE_PLACEHOLDER).join(section);
  return { text, digest: sha256Digest(text) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function voiceText(value: unknown): boolean {
  return typeof value === "string" && stripPackHeadingLines(value) !== "";
}

function voiceTextList(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => voiceText(item));
}

/** A written range such as "2 or 3" is allowed. Any other digit is not. */
function guidanceHasStrayDigits(line: string): boolean {
  return /\d/.test(line.replace(/\b\d+\s+or\s+\d+\b/gi, ""));
}

/** Compile-time checks. Every string is non-empty, examples have both sides, reassurances have no digits. */
export function validateReaderVoice(raw: unknown): VoiceIssue[] {
  const issues: VoiceIssue[] = [];
  if (!isRecord(raw)) {
    issues.push({ code: "voice_invalid", message: "Voice must be an object." });
    return issues;
  }
  const allowed = ["writerRole", "address", "stance", "order", "avoidWords", "preferPhrases", "reassurances", "guidance", "recordPhrases", "examples"];
  for (const key of Object.keys(raw)) {
    if (!allowed.includes(key)) issues.push({ code: "unknown_field", message: "Field is not part of the voice contract: " + key });
  }
  for (const key of ["writerRole", "address", "stance"] as const) {
    if (!voiceText(raw[key])) issues.push({ code: "voice_invalid", message: "Voice " + key + " must be non-empty text." });
  }
  for (const key of ["order", "avoidWords", "preferPhrases", "reassurances"] as const) {
    if (!voiceTextList(raw[key])) issues.push({ code: "voice_invalid", message: "Voice " + key + " must be non-empty strings." });
  }
  if (Array.isArray(raw.reassurances)) {
    for (const line of raw.reassurances) {
      if (typeof line === "string" && /\d/.test(line)) {
        issues.push({ code: "voice_reassurance_digits", message: "A reassurance cannot contain a digit." });
      }
    }
  }
  if (raw.recordPhrases !== undefined && !voiceTextList(raw.recordPhrases)) {
    issues.push({ code: "voice_record_phrases", message: "Voice recordPhrases must be non-empty strings." });
  }
  if (raw.guidance !== undefined) {
    if (!Array.isArray(raw.guidance)) {
      issues.push({ code: "voice_guidance", message: "Voice guidance must be a list of strings." });
    } else {
      raw.guidance.forEach((line, index) => {
        if (!voiceText(line)) {
          issues.push({ code: "voice_guidance", message: "Voice guidance " + index + " must be non-empty text." });
          return;
        }
        if (typeof line === "string" && /\{first name\}/i.test(line)) {
          issues.push({ code: "voice_guidance", message: "Voice guidance cannot name the subject." });
        }
        if (typeof line === "string" && guidanceHasStrayDigits(line)) {
          issues.push({ code: "voice_guidance", message: "Voice guidance cannot contain a digit except a written range." });
        }
      });
    }
  }
  if (!Array.isArray(raw.examples)) {
    issues.push({ code: "voice_invalid", message: "Voice examples must be a list." });
  } else {
    raw.examples.forEach((example, index) => {
      if (!isRecord(example)) {
        issues.push({ code: "voice_invalid", message: "Voice example " + index + " must be an object." });
        return;
      }
      for (const key of Object.keys(example)) {
        if (key !== "before" && key !== "after") {
          issues.push({ code: "unknown_field", message: "Voice example field is not part of the contract: " + key });
        }
      }
      if (!voiceText(example.before) || !voiceText(example.after)) {
        issues.push({ code: "voice_example", message: "Voice example " + index + " needs both a before and an after." });
      }
    });
  }
  return issues;
}

export type FramingDropResult<T extends { readonly paragraphs: readonly { readonly sentences: readonly VoiceSentence[] }[] }> = {
  readonly sections: T[];
  readonly dropped: number;
};

/** Drops framing sentences that are not an exact compiled reassurance, and any beyond the caps. */
export function dropInvalidFraming<T extends { readonly paragraphs: readonly { readonly sentences: readonly VoiceSentence[] }[] }>(
  sections: readonly T[],
  reassurances: readonly string[],
): FramingDropResult<T> {
  const allowed = new Set(reassurances);
  let reportKept = 0;
  let dropped = 0;
  const next = sections.map((section) => {
    let sectionKept = 0;
    const paragraphs = section.paragraphs.flatMap((paragraph) => {
      const sentences = paragraph.sentences.filter((sentence) => {
        if (sentence.kind !== "framing") return true;
        const exact = sentence.factIds.length === 0 && allowed.has(sentence.text);
        if (!exact || sectionKept >= FRAMING_PER_SECTION || reportKept >= FRAMING_PER_REPORT) {
          dropped += 1;
          return false;
        }
        sectionKept += 1;
        reportKept += 1;
        return true;
      });
      return sentences.length > 0 ? [{ ...paragraph, sentences }] : [];
    });
    return { ...section, paragraphs };
  });
  return { sections: next, dropped };
}

const MONTH_NAMES =
  "january|february|march|april|may|june|july|august|september|october|november|december";
const DATE_IN_SENTENCE = new RegExp(
  `\\b(?:${MONTH_NAMES})\\b\\s+\\d{1,2}(?:st|nd|rd|th)?\\b|\\b\\d{1,2}/\\d{1,2}/\\d{2,4}\\b|\\b\\d{4}-\\d{2}-\\d{2}\\b`,
  "i",
);

export type GeneralAdviceFact = {
  readonly quote: string;
  readonly valueAsWritten: string;
};

function digitSequences(text: string): string[] {
  return text.replace(/,/g, "").match(/\d+/g) ?? [];
}

function namesSubject(text: string, firstName: string | null): boolean {
  const name = firstName?.trim() ?? "";
  if (name === "") return false;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`, "i").test(text);
}

export type GeneralDropResult<T extends { readonly paragraphs: readonly { readonly sentences: readonly VoiceSentence[] }[] }> = {
  readonly sections: T[];
  readonly kept: number;
  readonly dropped: number;
};

/**
 * Drops a general sentence when the section does not allow it, it names the subject,
 * it contains a number from the facts, it contains a date, it cites a fact, or it is past the caps.
 */
export function dropInvalidGeneral<T extends { readonly paragraphs: readonly { readonly sentences: readonly VoiceSentence[] }[] }>(
  sections: readonly T[],
  input: {
    readonly allowsGeneral: readonly boolean[];
    readonly firstName: string | null;
    readonly facts: readonly GeneralAdviceFact[];
  },
): GeneralDropResult<T> {
  const factNumbers = new Set(input.facts.flatMap((fact) => [...digitSequences(fact.quote), ...digitSequences(fact.valueAsWritten)]));
  let reportKept = 0;
  let kept = 0;
  let dropped = 0;
  const next = sections.map((section, sectionIndex) => {
    const allowed = input.allowsGeneral[sectionIndex] === true;
    let sectionKept = 0;
    const paragraphs = section.paragraphs.flatMap((paragraph) => {
      const sentences = paragraph.sentences.filter((sentence) => {
        if (sentence.kind !== "general") return true;
        const numbers = digitSequences(sentence.text);
        const invalid =
          !allowed ||
          sentence.factIds.length > 0 ||
          namesSubject(sentence.text, input.firstName) ||
          numbers.some((number) => factNumbers.has(number)) ||
          DATE_IN_SENTENCE.test(sentence.text) ||
          sectionKept >= GENERAL_PER_SECTION ||
          reportKept >= GENERAL_PER_REPORT;
        if (invalid) {
          dropped += 1;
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

function forMatch(text: string): string {
  return text.replace(/[’‘]/g, "'");
}

function containsPhrase(text: string, phrase: string): boolean {
  const trimmed = phrase.trim();
  if (trimmed === "") return false;
  const escaped = forMatch(trimmed).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const trailing = /[\p{L}\p{N}]$/u.test(trimmed) ? "\\b" : "";
  const leading = /^[\p{L}\p{N}]/u.test(trimmed) ? "\\b" : "";
  return new RegExp(`${leading}${escaped}${trailing}`, "i").test(forMatch(text));
}

/** An em dash anywhere, or an en dash with a space on each side. An unspaced en dash between two words or numbers is kept. */
export function sentenceHasReportDash(text: string): boolean {
  return text.includes("\u2014") || /\s\u2013\s/.test(text);
}

export type UnitConstraint = {
  readonly label: string;
  readonly value: string;
  readonly unit: string;
  readonly wrongUnits: readonly string[];
};

function amountToken(value: string): string | null {
  const match = value.replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  return match?.[0] ?? null;
}

/** The calculation's value, then within the next three words one of its wrong units. */
export function matchingWrongUnits(text: string, constraints: readonly UnitConstraint[]): UnitConstraint[] {
  return constraints.filter((constraint) => {
    const token = amountToken(constraint.value);
    if (!token || constraint.wrongUnits.length === 0 || constraint.unit.trim() === "") return false;
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`(?<![\\d.])${escaped}(?![\\d.])`, "gu");
    for (const match of text.matchAll(pattern)) {
      const end = (match.index ?? 0) + match[0].length;
      const words = text.slice(end).match(/[%A-Za-z0-9]+(?:[-'][%A-Za-z0-9]+)*/g) ?? [];
      const window = words.slice(0, 3).map((word) => word.toLowerCase());
      const hit = constraint.wrongUnits.some((unit) => {
        const needle = unit.trim().toLowerCase();
        if (needle === "") return false;
        return window.some((word) => word === needle || word.split("-").includes(needle));
      });
      if (hit) return true;
    }
    return false;
  });
}

export function unitRewriteInstruction(constraint: UnitConstraint): string {
  return `State ${constraint.label} in ${constraint.unit}. It is not measured in ${constraint.wrongUnits.join(" or ")}.`;
}

/**
 * Customer fallback after the style rewrite. A dash pair around an aside becomes
 * commas. A single dash before a clause becomes a comma and a space.
 */
export function replaceRemainingReportDashes<T extends { paragraphs: readonly { sentences: readonly { text: string }[] }[] }>(
  sections: readonly T[],
): { sections: T[]; replaced: number } {
  let replaced = 0;
  const swap = (pattern: RegExp, text: string) => text.replace(pattern, () => {
    replaced += 1;
    return ", ";
  });
  const next = sections.map((section) => ({
    ...section,
    paragraphs: section.paragraphs.map((paragraph) => ({
      ...paragraph,
      sentences: paragraph.sentences.map((sentence) => {
        const text = swap(/\u2014/g, swap(/ \u2014 | \u2013 /g, sentence.text));
        return text === sentence.text ? sentence : { ...sentence, text };
      }),
    })),
  }));
  return { sections: next as T[], replaced };
}

/** Avoid-list, exclamation, core tic, and dash hits on one sentence. Both audiences flag dashes. */
export function sentenceStyleFlags(
  text: string,
  avoidWords: readonly string[],
  audience?: "customer" | "professional",
): string[] {
  const reasons: string[] = [];
  if (text.includes("!")) reasons.push("exclamation");
  if (avoidWords.some((word) => containsPhrase(text, word))) reasons.push("avoid");
  if (CORE_AI_TICS.some((tic) => containsPhrase(text, tic))) reasons.push("tic");
  if ((audience === "customer" || audience === "professional") && sentenceHasReportDash(text)) reasons.push("dash");
  return reasons;
}

function openingKey(text: string): string | null {
  const words = forMatch(text).trim().match(/[A-Za-z0-9]+(?:'[A-Za-z0-9]+)?/g) ?? [];
  if (words.length < 3) return null;
  return words.slice(0, 3).join(" ").toLowerCase();
}

export type FlaggedVoiceSentence = VoiceSentence & {
  readonly sectionHeading: string;
  readonly index: number;
  readonly reason: string;
};

/** Style flags for both audiences. Framing sentences that survived the exact-match check are left as written. */
export function flagStyleSentences(
  sections: readonly VoiceGradeSection[],
  avoidWords: readonly string[],
  audience?: "customer" | "professional",
  extraReasons?: (sentence: VoiceSentence, sectionHeading: string, index: number) => readonly string[],
): FlaggedVoiceSentence[] {
  const counts = new Map<string, number>();
  const out: FlaggedVoiceSentence[] = [];
  for (const section of sections) {
    section.sentences.forEach((sentence, index) => {
      const extra = extraReasons?.(sentence, section.heading, index) ?? [];
      const reasons = sentence.kind === "framing" ? [...extra] : [...sentenceStyleFlags(sentence.text, avoidWords, audience), ...extra];
      const key = openingKey(sentence.text);
      if (key) {
        const seen = (counts.get(key) ?? 0) + 1;
        counts.set(key, seen);
        if (sentence.kind !== "framing" && seen >= 3) reasons.push("opening");
      }
      if (reasons.length === 0) return;
      if (sentence.kind === "framing" && extra.length === 0) return;
      out.push({
        sectionHeading: section.heading,
        index,
        text: sentence.text,
        factIds: [...sentence.factIds],
        ...(sentence.kind ? { kind: sentence.kind } : {}),
        reason: reasons.join(","),
      });
    });
  }
  return out;
}

export type SentenceRewrite = {
  readonly sectionHeading: string;
  readonly index: number;
  readonly text: string;
  readonly factIds: readonly string[];
  readonly basis?: readonly string[];
};

/**
 * Keeps a rewrite when the fact ids match, the sentence is no longer style-flagged,
 * it would not be a third repeated opening, and it meets the reading grade when one is set.
 */
export function applyVoiceRewrites<T extends VoiceGradeSection>(
  sections: readonly T[],
  rewrites: readonly SentenceRewrite[],
  input: {
    readonly targetGrade: number | null;
    readonly avoidWords: readonly string[];
    readonly styleFlagged: ReadonlySet<string>;
    readonly audience?: "customer" | "professional";
  },
): { sections: T[]; rewritten: number; kept: number; voiceRewritten: number } {
  const byKey = new Map(rewrites.map((row) => [`${row.sectionHeading}\n${row.index}`, row]));
  const openings = new Map<string, number>();
  let rewritten = 0;
  let kept = 0;
  let voiceRewritten = 0;
  const next = sections.map((section) => ({
    ...section,
    sentences: section.sentences.map((sentence, index) => {
      const key = `${section.heading}\n${index}`;
      const candidate = byKey.get(key);
      const styleFlagged = input.styleFlagged.has(key);
      let text = sentence.text;
      let factIds = sentence.factIds;
      if (candidate) {
        const factsOk = candidate.factIds.length === sentence.factIds.length && candidate.factIds.every((id, at) => id === sentence.factIds[at]);
        const basis = sentence.basis ?? [];
        const basisOk = candidate.basis == null || (candidate.basis.length === basis.length && candidate.basis.every((id, at) => id === basis[at]));
        const gradeOk = input.targetGrade == null || acceptReadingGradeRewrite(sentence.factIds, candidate, input.targetGrade);
        const styleOk = sentenceStyleFlags(candidate.text, input.avoidWords, input.audience).length === 0;
        const opening = openingKey(candidate.text);
        const openingOk = opening == null || (openings.get(opening) ?? 0) < 2;
        if (factsOk && basisOk && gradeOk && styleOk && openingOk) {
          text = candidate.text;
          factIds = [...candidate.factIds];
          rewritten += 1;
          if (styleFlagged) voiceRewritten += 1;
        } else {
          kept += 1;
        }
      }
      const used = openingKey(text);
      if (used) openings.set(used, (openings.get(used) ?? 0) + 1);
      return { ...sentence, text, factIds: [...factIds] };
    }),
  }));
  return { sections: next, rewritten, kept, voiceRewritten };
}
