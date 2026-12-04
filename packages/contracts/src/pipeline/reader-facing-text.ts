/**
 * Reader-facing cleanup for study views. Internal ids become the pack definition label, or disappear.
 * Dates in prose render as a short month, day, and year.
 */

const TOKEN = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g;
const ISO_DATE = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function validIso(iso: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = Date.UTC(year, month - 1, day);
  if (!Number.isSafeInteger(utc)) return false;
  const probe = new Date(utc);
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
}

function tidyReplaced(text: string): string {
  return text
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\(\s*\)/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/** Replace an internal id with its definition label. Drop the id when the pack has no definition with that id. */
export function replaceInternalTokens(text: string, labels: ReadonlyMap<string, string>): string {
  if (!text.includes("_")) return text;
  let matched = false;
  const next = text.replace(TOKEN, (token) => {
    matched = true;
    return labels.get(token) ?? "";
  });
  return matched ? tidyReplaced(next) : text;
}

/** Format ISO dates that are real calendar days. Leave every other string, including an impossible date, as written. */
export function formatTableDates(text: string): string {
  if (!text.includes("-")) return text;
  return text.replace(ISO_DATE, (iso, year: string, month: string, day: string) => {
    if (!validIso(iso)) return iso;
    return `${MONTHS[Number(month) - 1]} ${Number(day)}, ${year}`;
  });
}

export function readerFacingText(text: string, labels: ReadonlyMap<string, string>): string {
  return formatTableDates(replaceInternalTokens(text, labels));
}
