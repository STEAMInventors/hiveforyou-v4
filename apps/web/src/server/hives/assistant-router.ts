export type RoutedIntent = { kind: "timeline" } | null;

/**
 * Whole-question phrasings for the sequence of dated events.
 * A mention of one date, or of timeline content, does not match.
 */
export const TIMELINE_QUESTION_PATTERNS: readonly RegExp[] = [
  /^(?:please\s+)?(?:(?:give|show)(?:\s+me)?\s+)?(?:the\s+)?time\s*lines?(?:\s+please)?$/,
  /^(?:please\s+)?(?:(?:give|show)(?:\s+me)?\s+)?(?:the\s+)?chronology(?:\s+please)?$/,
  /^(?:please\s+)?(?:(?:give|show)(?:\s+me)?\s+)?(?:the\s+)?order of events(?:\s+please)?$/,
  /^(?:please\s+)?in order(?:\s+please)?$/,
  /^(?:please\s+)?what happened when(?:\s+please)?$/,
  /^(?:please\s+)?(?:(?:list|give|show)(?:\s+me)?\s+)?(?:all the dates|the dates|key dates)(?:\s+please)?$/,
  /^(?:please\s+)?all the dates(?:\s+please)?$/,
  /^(?:please\s+)?key dates(?:\s+please)?$/,
];

function normalizeAssistantQuestion(question: string): string {
  return question
    .trim()
    .toLowerCase()
    .replace(/^[\s.?!,;:'"“”]+|[\s.?!,;:'"“”]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function routeAssistantQuestion(question: string): RoutedIntent {
  const normalized = normalizeAssistantQuestion(question);
  if (!normalized) return null;
  return TIMELINE_QUESTION_PATTERNS.some((pattern) => pattern.test(normalized)) ? { kind: "timeline" } : null;
}
