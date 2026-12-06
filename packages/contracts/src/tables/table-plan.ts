import { TABLE_PART_CHAR_CAP } from "./table-spec";

export type PlannedPage = { pageNumber: number; text: string };

export type PlannedPart = { pageRange: string; pages: PlannedPage[] };

/** Consecutive pages, at most `pageBatch` pages and `charCap` characters. One over-cap page is its own part. */
export function planTableParts(pages: readonly PlannedPage[], pageBatch: number, charCap = TABLE_PART_CHAR_CAP): PlannedPart[] {
  const ordered = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const groups: PlannedPage[][] = [];
  let current: PlannedPage[] = [];
  let chars = 0;
  const flush = () => {
    if (current.length === 0) return;
    groups.push(current);
    current = [];
    chars = 0;
  };
  for (const page of ordered) {
    const consecutive = current.length === 0 || page.pageNumber === current[current.length - 1]!.pageNumber + 1;
    const fits = current.length < pageBatch && chars + page.text.length <= charCap;
    if (current.length > 0 && (!consecutive || !fits)) flush();
    current.push(page);
    chars += page.text.length;
  }
  flush();
  return groups.map((group) => {
    const first = group[0]!.pageNumber;
    const last = group[group.length - 1]!.pageNumber;
    return { pageRange: first === last ? String(first) : `${first}-${last}`, pages: group };
  });
}

export function renderPageRange(part: PlannedPart, pageCount: number): string {
  const first = part.pages[0]?.pageNumber;
  const last = part.pages[part.pages.length - 1]?.pageNumber;
  if (first === 1 && last === pageCount) return "all";
  return part.pageRange;
}
