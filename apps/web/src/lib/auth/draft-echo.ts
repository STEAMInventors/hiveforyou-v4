const ECHO_LENGTH = 80;
const WHO_QUOTE_LENGTH = 70;

/** Grey quote on the "Who is this for?" step. Null when the box is empty. */
export function whoQuoteLine(intentText: string, fileCount: number): string | null {
  const trimmed = intentText.replace(/\s+/g, " ").trim();
  if (!trimmed) return null;
  const characters = Array.from(trimmed);
  const head = characters.slice(0, WHO_QUOTE_LENGTH).join("");
  const more = characters.length > WHO_QUOTE_LENGTH;
  const quote = `"${head}${more ? "…" : ""}"`;
  if (fileCount > 0) {
    const noun = fileCount === 1 ? "document" : "documents";
    return `${quote} · ${fileCount} ${noun}`;
  }
  return quote;
}

/** One line inside the sign-in panel. Empty when the person has not typed a request. */
export function draftEchoLine(intentText: string): string | null {
  const trimmed = intentText.replace(/\s+/g, " ").trim();
  if (!trimmed) return null;
  const characters = Array.from(trimmed);
  const head = characters.slice(0, ECHO_LENGTH).join("");
  const more = characters.length > ECHO_LENGTH;
  return `We'll start with: ${head}${more ? "…" : ""}`;
}
