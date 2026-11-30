const ECHO_LENGTH = 80;

/** One line inside the sign-in panel. Empty when the person has not typed a request. */
export function draftEchoLine(intentText: string): string | null {
  const trimmed = intentText.replace(/\s+/g, " ").trim();
  if (!trimmed) return null;
  const characters = Array.from(trimmed);
  const head = characters.slice(0, ECHO_LENGTH).join("");
  const more = characters.length > ECHO_LENGTH;
  return `We'll start with: ${head}${more ? "…" : ""}`;
}
