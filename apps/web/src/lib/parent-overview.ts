export type ParentOverviewSummary = {
  /** Papers are still being read. */
  reading: boolean;
  documentsDone: number;
  documentsTotal: number;
  /** Papers already in the hive. Zero and not reading is the empty state. */
  paperCount: number;
  /** Things missing inside papers the parent gave, and checks that could not be answered. */
  missingInside: number;
  toReview: number;
  /** Required papers the pack would expect that are not here yet. */
  papersToCome: number;
};

export type ParentOverviewPrimary = "missing" | "review" | "report";

export const PARENT_OVERVIEW_ACTIONS = {
  missing: "See what's missing",
  review: "See what needs your eye",
  report: "Read the report",
} as const;

export type ParentGapItem = {
  id: string;
  title: string;
};

export type ParentGapStep = {
  id: string;
  kind: string;
  title: string;
  /** Checklist id, document type, or spine id, when the study gave one. */
  checklistId?: string | null;
  documentType?: string | null;
  spineId?: string | null;
};

export type ParentGapChecklistItem = {
  id: string;
  title: string;
  status: string;
  documentType?: string | null;
  spineId?: string | null;
};

/** `skip` is a paper the pack says not to ask for. It is not in either list. */
export type ParentPaperFlag = "required" | "optional" | "skip";

export type ParentGapFlags = {
  /** Keys are a checklist id, a document type, a spine id, or a normalised title. */
  byKey: Readonly<Record<string, ParentPaperFlag>>;
};

export type ParentGaps = {
  missingInside: ParentGapItem[];
  papersToCome: ParentGapItem[];
  mightHelp: ParentGapItem[];
};

export type ParentMissingPreviewRow =
  | { kind: "inside"; id: string; title: string }
  | { kind: "paper"; id: string; title: string }
  | { kind: "papers"; id: string; title: string; count: number };

const OPEN_ITEM_PREFIX = /^(?:gap|request)-/;

function countClause(count: number, one: string, many: (n: number) => string): string | null {
  if (count === 1) return ` ${one}`;
  if (count > 1) return ` ${many(count)}`;
  return null;
}

/**
 * One sentence for the parent Overview. Null when there are no papers and nothing is being read
 * (that screen uses the empty state).
 */
export function parentOverviewSentence(summary: ParentOverviewSummary): string | null {
  if (summary.reading) {
    return `We're reading your papers. ${summary.documentsDone} of ${summary.documentsTotal} are done.`;
  }
  if (summary.paperCount <= 0) return null;
  const missing = countClause(
    summary.missingInside,
    "1 thing in them needs an answer.",
    (n) => `${n} things in them need an answer.`,
  );
  const review = countClause(
    summary.toReview,
    "One thing needs your eye.",
    (n) => `${n} things need your eye.`,
  );
  const later = countClause(
    summary.papersToCome,
    "1 paper we'd expect isn't here yet.",
    (n) => `${n} papers we'd expect aren't here yet.`,
  );
  const quiet = !missing && !review && !later ? " Nothing is missing." : "";
  return `Your papers are read.${missing ?? ""}${review ?? ""}${later ?? ""}${quiet}`;
}

export function parentOverviewPrimary(summary: ParentOverviewSummary): ParentOverviewPrimary {
  if (summary.missingInside > 0 || summary.papersToCome > 0) return "missing";
  if (summary.toReview > 0) return "review";
  return "report";
}

/** Lowercase, punctuation dropped, and a trailing "notice" or "form" dropped. */
export function normalizePaperTitle(title: string): string {
  const cleaned = title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.replace(/ (?:notice|form)$/u, "").trim();
}

export function flagsFromDocumentRows(
  rows: readonly {
    document: string;
    plainLabel?: string | null;
    aliases?: readonly string[] | null;
    mode?: "ask" | "ifYouHaveIt" | "never" | null;
  }[],
): ParentGapFlags | null {
  if (!rows.some((row) => row.mode)) return null;
  const byKey: Record<string, ParentPaperFlag> = {};
  for (const row of rows) {
    const flag: ParentPaperFlag = row.mode === "ifYouHaveIt" ? "optional" : row.mode === "never" ? "skip" : "required";
    const names = [row.document, row.plainLabel ?? "", ...(row.aliases ?? [])];
    for (const name of names) {
      const key = normalizePaperTitle(name);
      if (key !== "") byKey[key] = flag;
    }
  }
  return { byKey };
}

function hasExplicitSource(step: ParentGapStep): boolean {
  return [step.checklistId, step.documentType, step.spineId].some((value) => (value ?? "").trim() !== "");
}

function explicitIds(step: ParentGapStep): string[] {
  return [step.checklistId, step.documentType, step.spineId]
    .map((value) => (value ?? "").trim())
    .filter((value) => value !== "");
}

function itemIds(item: ParentGapChecklistItem): string[] {
  return [item.id, item.documentType, item.spineId]
    .map((value) => (value ?? "").trim())
    .filter((value) => value !== "");
}

function derivedIds(step: ParentGapStep): string[] {
  const id = step.id.trim();
  if (id === "") return [];
  const stripped = id.replace(OPEN_ITEM_PREFIX, "");
  return stripped === id ? [id] : [id, stripped];
}

function sameTitle(left: string, right: string): boolean {
  const a = normalizePaperTitle(left);
  const b = normalizePaperTitle(right);
  return a !== "" && a === b;
}

function matchChecklistItem(step: ParentGapStep, checklist: readonly ParentGapChecklistItem[]): ParentGapChecklistItem | null {
  if (hasExplicitSource(step)) {
    const ids = new Set(explicitIds(step));
    const byId = checklist.find((item) => itemIds(item).some((id) => ids.has(id)));
    if (byId) return byId;
  } else {
    const derived = new Set(derivedIds(step));
    const byId = checklist.find((item) => itemIds(item).some((id) => derived.has(id)));
    if (byId) return byId;
  }
  return checklist.find((item) => sameTitle(step.title, item.title)) ?? null;
}

function flagFor(item: ParentGapChecklistItem, flags: ParentGapFlags | null): ParentPaperFlag | null {
  if (!flags || Object.keys(flags.byKey).length === 0) return null;
  const keys = [...itemIds(item), normalizePaperTitle(item.title)].filter((key) => key !== "");
  for (const key of keys) {
    const flag = flags.byKey[key];
    if (flag) return flag;
  }
  return "required";
}

function dedupe(items: readonly ParentGapItem[]): ParentGapItem[] {
  const seen = new Set<string>();
  const out: ParentGapItem[] = [];
  for (const item of items) {
    const key = normalizePaperTitle(item.title) || item.id;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * One row per gap. A paper on the checklist is not also listed as something missing inside.
 * With no pack flag, every `not_in` paper stays in `papersToCome` and `mightHelp` stays empty.
 */
export function parentGaps(
  reviewSteps: readonly ParentGapStep[],
  checklist: readonly ParentGapChecklistItem[],
  flags: ParentGapFlags | null = null,
): ParentGaps {
  const papersToCome: ParentGapItem[] = [];
  const mightHelp: ParentGapItem[] = [];
  for (const item of checklist) {
    if (item.status !== "not_in") continue;
    const title = item.title.trim();
    if (title === "") continue;
    const flag = flagFor(item, flags);
    const row = { id: item.id, title };
    if (flag === "skip") continue;
    if (flag === "optional") mightHelp.push(row);
    else papersToCome.push(row);
  }
  const missingInside: ParentGapItem[] = [];
  for (const step of reviewSteps) {
    if (step.kind !== "missing") continue;
    const title = step.title.trim();
    if (title === "") continue;
    if (matchChecklistItem(step, checklist)) continue;
    missingInside.push({ id: step.id, title });
  }
  return {
    missingInside: dedupe(missingInside),
    papersToCome: dedupe(papersToCome),
    mightHelp: dedupe(mightHelp),
  };
}

export function papersToComeSentence(count: number): string {
  return count === 1 ? "1 paper we'd expect isn't here yet" : `${count} papers we'd expect aren't here yet`;
}

/** At most three rows. Papers collapse into one row when they would pass that. */
export function parentMissingPreview(
  missingInside: readonly ParentGapItem[],
  papersToCome: readonly ParentGapItem[],
): ParentMissingPreviewRow[] {
  const paperRows: ParentMissingPreviewRow[] = papersToCome.map((item) => ({
    kind: "paper",
    id: item.id,
    title: item.title,
  }));
  const insideRows: ParentMissingPreviewRow[] = missingInside.map((item) => ({
    kind: "inside",
    id: item.id,
    title: item.title,
  }));
  if (insideRows.length + paperRows.length <= 3) return [...insideRows, ...paperRows];
  const shownInside = insideRows.slice(0, papersToCome.length > 0 ? 2 : 3);
  if (papersToCome.length === 0) return shownInside;
  return [
    ...shownInside,
    {
      kind: "papers",
      id: "papers-to-come",
      title: papersToComeSentence(papersToCome.length),
      count: papersToCome.length,
    },
  ];
}

/** Question text only. A check statement is never used in its place. */
export function parentQuestionLines(
  rows: readonly { statement?: string | null }[],
  checkTexts: readonly string[] = [],
): string[] {
  const checks = new Set(checkTexts.map((text) => text.trim().toLowerCase()).filter((text) => text !== ""));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const row of rows) {
    const text = (row.statement ?? "").trim();
    if (text === "" || !text.endsWith("?")) continue;
    const key = text.toLowerCase();
    if (checks.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}
