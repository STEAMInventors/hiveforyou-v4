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
