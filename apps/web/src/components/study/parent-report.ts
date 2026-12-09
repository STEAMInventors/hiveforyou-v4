import type { StudyViewGlossaryEntry, StudyViewPackSection, StudyViewRow } from "@hiveforyou/contracts";

export type ReportTileKind = "questions" | "gaps" | "notes";

export type ReportTile = {
  readonly id: string;
  readonly kind: ReportTileKind;
  readonly heading: string;
  readonly count: number;
  readonly helper: string;
};

const TILE_HELPER: Record<ReportTileKind, string> = {
  questions: "Ready to read out loud",
  gaps: "We'll write the request",
  notes: "Things to check first",
};

const DATE_START =
  /^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},\s+\d{4}\b/i;

export function showYouAsked(title: string, intent: string | undefined, packTitle: string | undefined): boolean {
  const question = intent?.replace(/\s+/g, " ").trim() ?? "";
  if (question === "") return false;
  const heading = title.replace(/\s+/g, " ").trim();
  if (heading !== "" && question.toLowerCase() === heading.toLowerCase()) return false;
  const pack = packTitle?.replace(/\s+/g, " ").trim() ?? "";
  if (pack !== "" && heading.toLowerCase() === pack.toLowerCase()) return false;
  return true;
}

function paragraphCount(section: StudyViewPackSection): number {
  return section.paragraphs.filter((paragraph) => paragraph.sentences.some((sentence) => sentence.text.trim() !== "")).length;
}

function blockCount(section: StudyViewPackSection, name: string): number {
  return section.blocks
    .filter((block) => block.name === name)
    .reduce((sum, block) => sum + (block.name === "gaps" ? 0 : block.rows.length), 0);
}

export function selectReportTiles(
  sections: readonly StudyViewPackSection[],
  paperCount: number,
): ReportTile[] {
  const questionsIndex = sections.findIndex(
    (section) => section.asksQuestions === true || section.blocks.some((block) => block.name === "questions"),
  );
  const questions =
    questionsIndex >= 0
      ? sections[questionsIndex]
      : sections.find((section, index) => {
          if (section.paragraphStyle !== "numbered" || section.blocks.length > 0) return false;
          return sections.slice(0, index).some((earlier) => earlier.blocks.some((block) => block.name === "general_notes"));
        });
  const gaps = sections.find((section) => section.blocks.some((block) => block.name === "gaps"));
  const questionsAt = questions ? sections.indexOf(questions) : -1;
  const notes =
    questionsAt >= 0
      ? sections.slice(questionsAt + 1).find((section) => section.blocks.some((block) => block.name === "general_notes"))
      : undefined;
  const tiles: ReportTile[] = [];
  if (questions) {
    const fromBlock = blockCount(questions, "questions");
    const count = fromBlock > 0 ? fromBlock : paragraphCount(questions);
    tiles.push({
      id: `pack-section-${questions.order}`,
      kind: "questions",
      heading: questions.heading,
      count,
      helper: TILE_HELPER.questions,
    });
  }
  if (gaps) {
    tiles.push({
      id: `pack-section-${gaps.order}`,
      kind: "gaps",
      heading: gaps.heading,
      count: paperCount,
      helper: TILE_HELPER.gaps,
    });
  }
  if (notes) {
    const fromBlock = blockCount(notes, "general_notes");
    const count = fromBlock > 0 ? fromBlock : paragraphCount(notes);
    tiles.push({
      id: `pack-section-${notes.order}`,
      kind: "notes",
      heading: notes.heading,
      count,
      helper: TILE_HELPER.notes,
    });
  }
  return tiles.length >= 2 ? tiles.slice(0, 3) : [];
}

export function shortContentsLabel(heading: string): string {
  return heading
    .replace(/,?\s*step by step/gi, "")
    .replace(/,?\s*and why it matters/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function paragraphStartsWithDate(text: string): boolean {
  return DATE_START.test(text.trim());
}

export function isDatedStepSection(section: StudyViewPackSection): boolean {
  const texts = section.paragraphs
    .map((paragraph) => paragraph.sentences.map((sentence) => sentence.text).join(" ").trim())
    .filter((text) => text !== "");
  return texts.length > 0 && texts.every((text) => paragraphStartsWithDate(text));
}

export function splitDatedStep(text: string): { date: string; rest: string } | null {
  const match = DATE_START.exec(text.trim());
  if (!match) return null;
  const date = match[0];
  const rest = text.trim().slice(date.length).replace(/^[\s,.:;—-]+/, "").trim();
  return { date, rest: rest === "" ? text.trim() : rest };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function glossaryForms(entry: StudyViewGlossaryEntry): string[] {
  const forms = [entry.label, ...(entry.abbreviation && entry.abbreviation !== entry.label ? [entry.abbreviation] : []), ...entry.alsoWritten];
  if (entry.match === "expansion" && entry.expansion && entry.expansion.trim() !== "") forms.push(entry.expansion);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const form of forms) {
    const text = form.trim();
    const key = text.toLowerCase();
    if (text === "" || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out.sort((a, b) => b.length - a.length);
}

function quoteRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const openers = new Map<string, string>([
    ['"', '"'],
    ["“", "”"],
    ["‘", "’"],
  ]);
  let start = -1;
  let closer = "";
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] ?? "";
    if (start < 0) {
      const next = openers.get(char);
      if (next) {
        start = index;
        closer = next;
      }
      continue;
    }
    if (char === closer) {
      ranges.push([start, index]);
      start = -1;
    }
  }
  return ranges;
}

function insideRange(index: number, ranges: ReadonlyArray<readonly [number, number]>): boolean {
  return ranges.some(([start, end]) => index > start && index < end);
}

export type TermSegment = { readonly kind: "text"; readonly text: string } | { readonly kind: "term"; readonly text: string; readonly entry: StudyViewGlossaryEntry };

/** First use of each pack word in this text. Whole words only, and never inside a quote. */
export function linkTerms(text: string, entries: readonly StudyViewGlossaryEntry[], used: ReadonlySet<string>): { segments: TermSegment[]; used: Set<string> } {
  const nextUsed = new Set(used);
  const available = entries.filter((entry) => !nextUsed.has(entry.label.toLowerCase()));
  if (text === "" || available.length === 0) return { segments: [{ kind: "text", text }], used: nextUsed };
  const ranges = quoteRanges(text);
  type Hit = { start: number; end: number; entry: StudyViewGlossaryEntry };
  const hits: Hit[] = [];
  for (const entry of available) {
    for (const form of glossaryForms(entry)) {
      const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(form)}(?![\\p{L}\\p{N}])`, "giu");
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) {
        if (insideRange(match.index, ranges)) continue;
        hits.push({ start: match.index, end: match.index + match[0].length, entry });
        break;
      }
    }
  }
  hits.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
  const taken: Hit[] = [];
  const claimed = new Set<string>();
  for (const hit of hits) {
    const key = hit.entry.label.toLowerCase();
    if (claimed.has(key)) continue;
    if (taken.some((earlier) => hit.start < earlier.end && hit.end > earlier.start)) continue;
    claimed.add(key);
    taken.push(hit);
  }
  taken.sort((a, b) => a.start - b.start);
  const segments: TermSegment[] = [];
  let cursor = 0;
  for (const hit of taken) {
    if (hit.start > cursor) segments.push({ kind: "text", text: text.slice(cursor, hit.start) });
    segments.push({ kind: "term", text: text.slice(hit.start, hit.end), entry: hit.entry });
    nextUsed.add(hit.entry.label.toLowerCase());
    cursor = hit.end;
  }
  if (cursor < text.length) segments.push({ kind: "text", text: text.slice(cursor) });
  if (segments.length === 0) segments.push({ kind: "text", text });
  return { segments, used: nextUsed };
}

export function glossaryMatches(entry: StudyViewGlossaryEntry, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === "") return true;
  const haystack = [entry.label, entry.abbreviation ?? "", entry.expansion ?? "", entry.meaning, ...entry.alsoWritten]
    .join("\n")
    .toLowerCase();
  return haystack.includes(needle);
}

export function tickedPaperCount(selectedIds: ReadonlySet<string>): number {
  return selectedIds.size;
}

export function glossaryAnchor(label: string): string {
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `glossary-${slug || "word"}`;
}

export function packShortName(title: string | undefined): string | null {
  const word = title?.trim().split(/\s+/)[0] ?? "";
  return /^[A-Za-z]{2,12}$/.test(word) ? word : null;
}

/** Short-form rows from every abbreviations block, including a section that is not shown on its own. */
export function abbreviationRows(sections: readonly StudyViewPackSection[]): StudyViewRow[] {
  const rows: StudyViewRow[] = [];
  const seen = new Set<string>();
  for (const section of sections) {
    for (const block of section.blocks) {
      if (block.name !== "abbreviations") continue;
      for (const row of block.rows) {
        const key = (row.label ?? "").trim().toLowerCase();
        if (key === "" || seen.has(key)) continue;
        seen.add(key);
        rows.push(row);
      }
    }
  }
  return rows;
}

export function coveredByShortForm(entry: StudyViewGlossaryEntry, labels: ReadonlySet<string>): boolean {
  const keys = [entry.label, entry.abbreviation ?? "", ...entry.alsoWritten]
    .map((value) => value.trim().toLowerCase())
    .filter((value) => value !== "");
  return keys.some((key) => labels.has(key));
}

export function glossaryOnlySection(section: StudyViewPackSection): boolean {
  if (section.paragraphs.some((paragraph) => paragraph.sentences.some((sentence) => sentence.text.trim() !== ""))) return false;
  return section.blocks.length > 0 && section.blocks.every((block) => block.name === "terms" || block.name === "abbreviations");
}

type ReportSentence = StudyViewPackSection["paragraphs"][number]["sentences"][number];

/** A sentence the parent report actually paints. An unsourced sentence with no kind is dropped. */
export function reportSentenceVisible(sentence: ReportSentence): boolean {
  if (sentence.text.trim() === "") return false;
  if (sentence.generated || sentence.kind === "framing" || sentence.kind === "general" || sentence.kind === "judgment") return true;
  return sentence.factIds.length > 0;
}

/**
 * Parent report: a section with no paragraphs, blocks, or items does not render.
 * Dated steps and questions count any written sentence. Other prose counts only
 * sentences the report will paint. Term lists count as items.
 */
export function sectionShowsInParentReport(section: StudyViewPackSection): boolean {
  const written = section.paragraphs.some((paragraph) => paragraph.sentences.some((sentence) => sentence.text.trim() !== ""));
  if ((isDatedStepSection(section) || section.asksQuestions === true) && written) return true;
  if (section.paragraphs.some((paragraph) => paragraph.sentences.some(reportSentenceVisible))) return true;
  for (const block of section.blocks) {
    if (block.name === "gaps") {
      const items = section.documentRequestList?.items ?? [];
      if (items.some((item) => item.customerRequest?.mode !== "never")) return true;
    }
    if (block.rows.length > 0) return true;
  }
  return false;
}
