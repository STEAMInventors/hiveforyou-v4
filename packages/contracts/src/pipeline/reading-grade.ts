/**
 * Flesch–Kincaid grade level. Pure. Not a gate.
 * Grade = 0.39 × (words / sentences) + 11.8 × (syllables / words) − 15.59.
 */

function syllablesInWord(word: string): number {
  const cleaned = word.toLowerCase().replace(/[^a-z]/g, "");
  if (cleaned.length === 0) return 0;
  if (cleaned.length <= 3) return 1;
  let body = cleaned.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "");
  if (body.length === 0) body = cleaned;
  const groups = body.match(/[aeiouy]+/g);
  return Math.max(1, groups?.length ?? 1);
}

function sentencesIn(text: string): string[] {
  return text
    .split(/[.!?]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function wordsIn(text: string): string[] {
  return text.match(/[A-Za-z0-9]+(?:'[A-Za-z0-9]+)?/g) ?? [];
}

/** Grade level of `text`. Empty text is 0. A fragment with no sentence mark counts as one sentence. */
export function readingGrade(text: string): number {
  const words = wordsIn(text);
  if (words.length === 0) return 0;
  const sentences = Math.max(1, sentencesIn(text).length);
  const syllables = words.reduce((sum, word) => sum + syllablesInWord(word), 0);
  return 0.39 * (words.length / sentences) + 11.8 * (syllables / words.length) - 15.59;
}

/** Compact log field: section index and one-decimal grade, then the average. No section text. */
export function formatReadingGradeLog(grades: readonly number[]): string {
  const average = grades.length === 0 ? 0 : grades.reduce((sum, grade) => sum + grade, 0) / grades.length;
  return [...grades.map((grade, index) => `${index + 1}:${grade.toFixed(1)}`), `avg:${average.toFixed(1)}`].join(",");
}

export function sectionReadingGrades(sections: readonly { readonly text: string }[]): number[] {
  return sections.map((section) => readingGrade(section.text));
}

/** Pipeline words the writer must not use. Matched as whole words. */
export const BANNED_READING_WORDS = [
  "study",
  "revision",
  "spine",
  "check",
  "verdict",
  "overlay",
  "pack",
  "fact",
  "window",
] as const;

const SPELLED_NUMBER_ABOVE_TEN =
  /\b(?:eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)(?:[-\s](?:one|two|three|four|five|six|seven|eight|nine))?\b/i;

const BANNED_WORD = new RegExp(`\\b(?:${BANNED_READING_WORDS.join("|")})\\b`, "i");

export type ReadingGradeSentence = {
  readonly sectionHeading: string;
  readonly index: number;
  readonly text: string;
  readonly factIds: readonly string[];
  readonly grade: number;
  readonly reason: string;
};

export type WrittenGradeSection = {
  readonly heading: string;
  readonly sentences: readonly { readonly text: string; readonly factIds: readonly string[] }[];
};

function sentenceReasons(text: string, targetGrade: number): string[] {
  const reasons: string[] = [];
  const grade = readingGrade(text);
  if (grade > targetGrade + 4) reasons.push("grade");
  if (SPELLED_NUMBER_ABOVE_TEN.test(text)) reasons.push("numeral");
  if (BANNED_WORD.test(text)) reasons.push("banned");
  return reasons;
}

/** Sentences the one rewrite call should replace. Section average uses the joined section text. */
export function offendingReadingSentences(
  sections: readonly WrittenGradeSection[],
  targetGrade: number,
): ReadingGradeSentence[] {
  const out: ReadingGradeSentence[] = [];
  for (const section of sections) {
    const joined = section.sentences.map((sentence) => sentence.text).join(" ");
    const sectionHigh = readingGrade(joined) > targetGrade + 1.5;
    section.sentences.forEach((sentence, index) => {
      const own = sentenceReasons(sentence.text, targetGrade);
      const reasons = sectionHigh ? ["section", ...own] : own;
      if (reasons.length === 0) return;
      out.push({
        sectionHeading: section.heading,
        index,
        text: sentence.text,
        factIds: [...sentence.factIds],
        grade: readingGrade(sentence.text),
        reason: reasons.join(","),
      });
    });
  }
  return out;
}

function sameFactIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

/** A rewrite is kept only when the fact ids are identical and the sentence no longer offends on its own. */
export function acceptReadingGradeRewrite(
  originalFactIds: readonly string[],
  rewritten: { readonly text: string; readonly factIds: readonly string[] },
  targetGrade: number,
): boolean {
  if (!sameFactIds(originalFactIds, rewritten.factIds)) return false;
  return sentenceReasons(rewritten.text, targetGrade).length === 0;
}

export function applyReadingGradeRewrites<T extends WrittenGradeSection>(
  sections: readonly T[],
  rewrites: readonly { readonly sectionHeading: string; readonly index: number; readonly text: string; readonly factIds: readonly string[] }[],
  targetGrade: number,
): { sections: T[]; rewritten: number; kept: number } {
  const byKey = new Map(rewrites.map((row) => [`${row.sectionHeading}\n${row.index}`, row]));
  let rewritten = 0;
  let kept = 0;
  const next = sections.map((section) => ({
    ...section,
    sentences: section.sentences.map((sentence, index) => {
      const candidate = byKey.get(`${section.heading}\n${index}`);
      if (!candidate) return sentence;
      if (acceptReadingGradeRewrite(sentence.factIds, candidate, targetGrade)) {
        rewritten += 1;
        return { ...sentence, text: candidate.text, factIds: [...candidate.factIds] };
      }
      kept += 1;
      return sentence;
    }),
  }));
  return { sections: next, rewritten, kept };
}

/** Last full sentence that fits, or the last comma or semicolon before the limit. Never ends with an ellipsis. */
export function cutAtSentenceBoundary(text: string, limit: number): string {
  const value = text.replace(/\s+/g, " ").trim();
  if (value.length <= limit) return value.replace(/[…]+$/u, "").trim();
  const sentences = value.split(/(?<=[.!?])\s+/);
  let kept = "";
  for (const sentence of sentences) {
    const next = kept === "" ? sentence : `${kept} ${sentence}`;
    if (next.length > limit) break;
    kept = next;
  }
  if (kept !== "") return kept.trim();
  const window = value.slice(0, limit);
  const comma = Math.max(window.lastIndexOf(","), window.lastIndexOf(";"));
  const cut = (comma > 0 ? window.slice(0, comma) : window).replace(/[…]+$/u, "").trim();
  return cut;
}
