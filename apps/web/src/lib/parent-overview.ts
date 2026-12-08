export type ParentOverviewSummary = {
  /** Papers are still being read. */
  reading: boolean;
  documentsDone: number;
  documentsTotal: number;
  /** Papers already in the hive. Zero and not reading is the empty state. */
  paperCount: number;
  /**
   * Things missing inside papers the parent already gave.
   * The overview has no such source yet, so this stays 0 and the sentence leaves it out.
   */
  missingInside: number;
  toReview: number;
  /** Required papers the pack would expect that are not here yet. */
  papersToCome: number;
};

export type ParentOverviewPrimary = "missing" | "review" | "report";

export const PARENT_OVERVIEW_ACTIONS = {
  missing: "See papers to find",
  review: "See what needs your eye",
  report: "Read the report",
} as const;

/** The only sentence this screen may write itself. */
export const PARENT_OVERVIEW_LEAD_FALLBACK = "We read your papers. Here's what to ask for next.";

export type ParentGapItem = {
  id: string;
  title: string;
};

export type ParentPaperKind = "REQUESTABLE_DOCUMENT" | "FUTURE_RECORD" | "OBSERVATION";

export type ParentRequestMode = "ask" | "ifYouHaveIt" | "never";

export type ParentGapStep = {
  id: string;
  kind: string;
  title: string;
  /** Checklist id, document type, or spine id, when the study gave one. */
  checklistId?: string | null;
  documentType?: string | null;
  spineId?: string | null;
  /** Gap kind or request-list kind, then the pack row's kind when the item has none. */
  gapKind?: ParentPaperKind | null;
  /** Holder category. `COURT_RECORD` is left off the overview. */
  holderType?: string | null;
  /** Request mode from the request row, then from the matched pack document. */
  requestMode?: ParentRequestMode | null;
  /** Timing text. A future kind, or a when that says later, is not due yet. */
  when?: string | null;
  /** This row came from the document request list. */
  fromRequestList?: boolean;
};

/** A stored gap or a document-request row, keyed by its own id. */
export type ParentGapSource = {
  id: string;
  title?: string | null;
  kind?: string | null;
  holderType?: string | null;
  when?: string | null;
  requestMode?: ParentRequestMode | null;
};

/** One pack document, used when the open item does not carry the field itself. */
export type ParentPackPaper = {
  document: string;
  plainLabel?: string | null;
  aliases?: readonly string[] | null;
  gapKind?: string | null;
  holderType?: string | null;
  when?: string | null;
  mode?: ParentRequestMode | null;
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

export type ParentGapTrace = {
  /** Open items of kind `missing` with a title. */
  missingOpenItems: number;
  /** Those that matched a checklist row, by id then by title. */
  matchedChecklist: number;
  futureOrNotDue: number;
  courtOrNever: number;
  /** Unmatched request-list rows the parent was asked for. */
  requestAdded: number;
  /** Unmatched papers we could place from kind, mode, or an explicit pack flag. */
  knownPaper: number;
  /** Unmatched `ifYouHaveIt` papers. */
  optional: number;
  /** No field said what the paper was. Counted with papers to come, and logged once. */
  unknown: number;
};

export type ParentGaps = {
  missingInside: ParentGapItem[];
  papersToCome: ParentGapItem[];
  mightHelp: ParentGapItem[];
  trace: ParentGapTrace;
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
  const review = countClause(
    summary.toReview,
    "1 thing needs your eye.",
    (n) => `${n} things need your eye.`,
  );
  const later = countClause(
    summary.papersToCome,
    "1 paper we'd expect isn't here yet.",
    (n) => `${n} papers we'd expect aren't here yet.`,
  );
  const quiet = !review && !later ? " Nothing is missing." : "";
  return `Your papers are read.${review ?? ""}${later ?? ""}${quiet}`;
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

function paperKind(value: string | null | undefined): ParentPaperKind | null {
  if (value === "REQUESTABLE_DOCUMENT" || value === "FUTURE_RECORD" || value === "OBSERVATION") return value;
  return null;
}

function paperMode(value: string | null | undefined): ParentRequestMode | null {
  if (value === "ask" || value === "ifYouHaveIt" || value === "never") return value;
  return null;
}

function sourceFor(id: string, sources: readonly ParentGapSource[]): ParentGapSource | null {
  const stripped = id.replace(OPEN_ITEM_PREFIX, "");
  return sources.find((source) => source.id === id || source.id === stripped) ?? null;
}

function packPaperFor(title: string, rows: readonly ParentPackPaper[]): ParentPackPaper | null {
  const key = normalizePaperTitle(title);
  if (key === "") return null;
  for (const row of rows) {
    const names = [row.document, row.plainLabel ?? "", ...(row.aliases ?? [])];
    if (names.some((name) => normalizePaperTitle(name) === key)) return row;
  }
  return null;
}

export type ParentGapStepInput = {
  id: string;
  kind?: string;
  title: string;
  checklistId?: string | null;
  documentType?: string | null;
  spineId?: string | null;
  gapKind?: ParentPaperKind | null;
  holderType?: string | null;
  requestMode?: ParentRequestMode | null;
  when?: string | null;
  fromRequestList?: boolean;
};

/**
 * Copy kind, holder, mode, and timing onto each open item.
 * An id that starts with `request-` is read from the request list. Anything else is read from the gaps.
 * A field already set on the item is kept. A blank field is filled from the pack row with the same title.
 */
export function parentGapSteps(
  items: readonly ParentGapStepInput[],
  sources: {
    gaps?: readonly ParentGapSource[];
    requests?: readonly ParentGapSource[];
    packRows?: readonly ParentPackPaper[];
  } = {},
): ParentGapStep[] {
  const gaps = sources.gaps ?? [];
  const requests = sources.requests ?? [];
  const packRows = sources.packRows ?? [];
  return items.map((item) => {
    const fromRequestList = item.fromRequestList === true || item.id.startsWith("request-");
    const source = fromRequestList ? sourceFor(item.id, requests) : sourceFor(item.id, gaps);
    const pack = packPaperFor((source?.title ?? "").trim() || item.title, packRows);
    return {
      id: item.id,
      kind: item.kind ?? "missing",
      title: item.title,
      checklistId: item.checklistId,
      documentType: item.documentType,
      spineId: item.spineId,
      gapKind: item.gapKind ?? paperKind(source?.kind) ?? paperKind(pack?.gapKind) ?? null,
      holderType: item.holderType ?? source?.holderType ?? pack?.holderType ?? null,
      requestMode: item.requestMode ?? paperMode(source?.requestMode) ?? paperMode(pack?.mode) ?? null,
      when: item.when ?? source?.when ?? pack?.when ?? null,
      fromRequestList,
    };
  });
}

function explicitPaperFlag(step: ParentGapStep, flags: ParentGapFlags | null): ParentPaperFlag | null {
  if (!flags) return null;
  const keys = [...explicitIds(step), normalizePaperTitle(step.title)].filter((key) => key !== "");
  for (const key of keys) {
    const flag = flags.byKey[key];
    if (flag) return flag;
  }
  return null;
}

function isNotYetDue(step: ParentGapStep): boolean {
  if (step.gapKind === "FUTURE_RECORD") return true;
  const when = (step.when ?? "").trim().toLowerCase();
  return when.includes("(later)") || when === "later" || when.startsWith("later ");
}

function isCourtRecord(step: ParentGapStep): boolean {
  return (step.holderType ?? "").trim().toUpperCase() === "COURT_RECORD";
}

type UnmatchedPlace = "future" | "court" | "optional" | "paper" | "unknown";

function placeUnmatched(step: ParentGapStep, flags: ParentGapFlags | null): UnmatchedPlace {
  const flag = explicitPaperFlag(step, flags);
  const mode = step.requestMode ?? null;
  if (isNotYetDue(step)) return "future";
  if (isCourtRecord(step) || mode === "never" || flag === "skip") return "court";
  if (mode === "ifYouHaveIt" || flag === "optional") return "optional";
  if (step.fromRequestList || mode === "ask" || step.gapKind === "REQUESTABLE_DOCUMENT" || flag === "required") {
    return "paper";
  }
  return "unknown";
}

const unknownPaperLogged = new Set<string>();

/** Test hook. A page load logs each unknown paper once. */
export function resetParentOverviewDebugLog(): void {
  unknownPaperLogged.clear();
}

function logUnknownPaper(id: string): void {
  if (id === "" || unknownPaperLogged.has(id)) return;
  unknownPaperLogged.add(id);
  console.debug("parent-overview: unmatched paper", id);
}

function emptyTrace(): ParentGapTrace {
  return {
    missingOpenItems: 0,
    matchedChecklist: 0,
    futureOrNotDue: 0,
    courtOrNever: 0,
    requestAdded: 0,
    knownPaper: 0,
    optional: 0,
    unknown: 0,
  };
}

/**
 * One row per paper. An open item of kind `missing` is always a paper, never something inside a paper.
 * A checklist match uses that row's flag. An unmatched item uses its own kind, holder, mode, and timing.
 * With no pack flag, every `not_in` paper stays in `papersToCome` and `mightHelp` stays empty.
 */
export function parentGaps(
  reviewSteps: readonly ParentGapStep[],
  checklist: readonly ParentGapChecklistItem[],
  flags: ParentGapFlags | null = null,
): ParentGaps {
  const papersToCome: ParentGapItem[] = [];
  const mightHelp: ParentGapItem[] = [];
  const trace = emptyTrace();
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
  for (const step of reviewSteps) {
    if (step.kind !== "missing") continue;
    const title = step.title.trim();
    if (title === "") continue;
    trace.missingOpenItems += 1;
    if (matchChecklistItem(step, checklist)) {
      trace.matchedChecklist += 1;
      continue;
    }
    const row = { id: step.id, title };
    const place = placeUnmatched(step, flags);
    if (place === "future") {
      trace.futureOrNotDue += 1;
      continue;
    }
    if (place === "court") {
      trace.courtOrNever += 1;
      continue;
    }
    if (place === "optional") {
      trace.optional += 1;
      mightHelp.push(row);
      continue;
    }
    if (place === "unknown") {
      trace.unknown += 1;
      logUnknownPaper(step.id);
    } else if (step.fromRequestList) {
      trace.requestAdded += 1;
    } else {
      trace.knownPaper += 1;
    }
    papersToCome.push(row);
  }
  return {
    missingInside: [],
    papersToCome: dedupe(papersToCome),
    mightHelp: dedupe(mightHelp),
    trace,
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

export type ParentLeadSentence = {
  text: string;
  factIds: readonly string[];
};

export type ParentOverviewLead = {
  /** Opening section heading, when the report has one. */
  heading: string | null;
  sentences: readonly ParentLeadSentence[];
  fallback: boolean;
};

type LeadSentenceInput = {
  text?: string | null;
  kind?: string | null;
  factIds?: readonly string[] | null;
};

type LeadSectionInput = {
  heading?: string | null;
  order?: number | null;
  paragraphs?: readonly { readonly sentences?: readonly LeadSentenceInput[] | null }[] | null;
};

/**
 * One or two sentences from the customer report's opening section.
 * Framing and general sentences are skipped. Anything else is kept as written.
 */
export function parentOverviewLead(
  view: { sections?: readonly LeadSectionInput[] | null; packSections?: readonly LeadSectionInput[] | null } | null,
): ParentOverviewLead {
  const packSections = view?.packSections ?? [];
  const sections = packSections.length > 0 ? [...packSections].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) : [...(view?.sections ?? [])];
  const opening = sections[0] ?? null;
  const sentences: ParentLeadSentence[] = [];
  for (const paragraph of opening?.paragraphs ?? []) {
    for (const sentence of paragraph.sentences ?? []) {
      if (sentence.kind === "framing" || sentence.kind === "general") continue;
      const text = (sentence.text ?? "").trim();
      if (text === "") continue;
      sentences.push({ text, factIds: (sentence.factIds ?? []).filter((id) => id.trim() !== "") });
      if (sentences.length === 2) break;
    }
    if (sentences.length === 2) break;
  }
  if (sentences.length === 0) {
    return { heading: opening?.heading?.trim() || null, sentences: [], fallback: true };
  }
  return { heading: opening?.heading?.trim() || null, sentences, fallback: false };
}

export type ParentPackDocument = {
  id: string | null;
  document: string;
  plainLabel: string | null;
  aliases: readonly string[];
  holder: string | null;
  mode: ParentRequestMode | null;
  priority: 1 | 2 | 3 | null;
  why: string | null;
  packOrder: number;
};

type PackSourceDocument = {
  kind?: string;
  id?: string;
  label?: string;
  aliases?: readonly string[];
  plainLabel?: string;
  holder?: string;
  customerRequest?: { mode?: string; priority?: number; why?: string } | null;
};

/** Document rows from a domain-pack source, in pack order, with their definition ids. */
export function documentsFromPackSource(source: { definitions?: readonly PackSourceDocument[] | null } | null): ParentPackDocument[] {
  const rows: ParentPackDocument[] = [];
  for (const definition of source?.definitions ?? []) {
    if (definition.kind !== "document") continue;
    const mode = paperMode(definition.customerRequest?.mode);
    const priority = definition.customerRequest?.priority;
    rows.push({
      id: definition.id?.trim() || null,
      document: (definition.label ?? "").trim(),
      plainLabel: definition.plainLabel?.trim() || null,
      aliases: (definition.aliases ?? []).map((alias) => alias.trim()).filter((alias) => alias !== ""),
      holder: definition.holder?.trim() || null,
      mode,
      priority: priority === 1 || priority === 2 || priority === 3 ? priority : null,
      why: definition.customerRequest?.why?.trim() || null,
      packOrder: rows.length,
    });
  }
  return rows;
}

function namesOf(row: ParentPackDocument): string[] {
  return [row.document, row.plainLabel ?? "", ...row.aliases];
}

function samePaperName(left: string, right: string): boolean {
  const key = normalizePaperTitle(left);
  return key !== "" && key === normalizePaperTitle(right);
}

/**
 * Match a study document to the fallback edition.
 * An id matches only an id. Alias and title are used only when the study row has no id.
 */
function matchFallbackDocument(row: ParentPackDocument, fallback: readonly ParentPackDocument[]): ParentPackDocument | null {
  if (row.id) return fallback.find((item) => item.id === row.id) ?? null;
  const byTitle = fallback.find((item) => namesOf(item).some((name) => samePaperName(name, row.document)));
  if (byTitle) return byTitle;
  return fallback.find((item) => row.aliases.some((alias) => namesOf(item).some((name) => samePaperName(name, alias)))) ?? null;
}

function blank(value: string | null | undefined): boolean {
  return (value ?? "").trim() === "";
}

/**
 * Fill mode, priority, why, and holder from the newest edition when the study edition left them out.
 * A value the study edition already has is kept. plainLabel is never copied.
 */
export function overlayParentPapers(
  studyRows: readonly ParentPackDocument[],
  fallback: { edition: string; rows: readonly ParentPackDocument[] } | null,
): { rows: ParentPackDocument[]; suppliedEdition: string | null } {
  if (!fallback) return { rows: studyRows.map((row) => ({ ...row, aliases: [...row.aliases] })), suppliedEdition: null };
  let filled = false;
  const rows = studyRows.map((row) => {
    const source = matchFallbackDocument(row, fallback.rows);
    if (!source) return { ...row, aliases: [...row.aliases] };
    const next: ParentPackDocument = { ...row, aliases: [...row.aliases] };
    if (next.mode == null && source.mode != null) {
      next.mode = source.mode;
      filled = true;
    }
    if (next.priority == null && source.priority != null) {
      next.priority = source.priority;
      filled = true;
    }
    if (blank(next.why) && !blank(source.why)) {
      next.why = source.why;
      filled = true;
    }
    if (blank(next.holder) && !blank(source.holder)) {
      next.holder = source.holder;
      filled = true;
    }
    return next;
  });
  return { rows, suppliedEdition: filled ? fallback.edition : null };
}

export type ParentPaperRow = {
  id: string;
  title: string;
  why: string;
  holder: string;
  priority: 1 | 2 | 3;
  packOrder: number;
};

function catalogMatch(title: string, catalog: readonly ParentPackDocument[]): ParentPackDocument | null {
  return catalog.find((row) => namesOf(row).some((name) => samePaperName(name, title))) ?? null;
}

/**
 * An open request matches a paper by document id, otherwise by normalised title.
 * The note replaces that paper's holder: "<first name> asked for this".
 */
export function openRequestAskedNote(
  paper: { id: string; title: string },
  catalog: readonly ParentPackDocument[],
  requests: readonly { title: string; packRowKey?: string | null }[],
  firstName: string | null,
): string | null {
  const name = firstName?.trim() ?? "";
  if (name === "") return null;
  const row = catalogMatch(paper.title, catalog);
  const catalogId = row?.id?.trim() ?? "";
  const paperIds = [...new Set([catalogId, paper.id.trim()].filter((id) => id !== ""))];
  const titles = [paper.title, ...(row ? namesOf(row) : [])];
  const matched = requests.some((request) => {
    const requestId = request.packRowKey?.trim() ?? "";
    if (requestId !== "") {
      if (paperIds.includes(requestId)) return true;
      if (catalogId !== "") return false;
    }
    const key = normalizePaperTitle(request.title);
    return key !== "" && titles.some((title) => normalizePaperTitle(title) === key);
  });
  return matched ? `${name} asked for this` : null;
}

/** Ask and at-home rows in priority order, then pack order. The title is the plain label when the pack has one. */
export function presentParentPapers(items: readonly ParentGapItem[], catalog: readonly ParentPackDocument[] = []): ParentPaperRow[] {
  return items
    .map((item, index) => {
      const row = catalogMatch(item.title, catalog);
      const priority = row?.priority === 1 || row?.priority === 2 || row?.priority === 3 ? row.priority : 3;
      return {
        id: item.id,
        title: row?.plainLabel?.trim() || item.title,
        why: row?.why?.trim() || "",
        holder: row?.holder?.trim() || "",
        priority,
        packOrder: row?.packOrder ?? index,
      };
    })
    .sort((a, b) => a.priority - b.priority || a.packOrder - b.packOrder || a.title.localeCompare(b.title));
}

/** The holder named in the tally and the papers heading. Null when the ask rows do not share one. */
export function askHolderPhrase(rows: readonly { holder: string }[]): string | null {
  const holders = rows.map((row) => row.holder.trim()).filter((holder) => holder !== "");
  if (holders.length !== rows.length || holders.length === 0) return null;
  const first = holders[0]!.toLocaleLowerCase("en-US");
  return holders.every((holder) => holder.toLocaleLowerCase("en-US") === first) ? first : null;
}

/** "<n> papers read · <a> papers to ask <holder> for · <h> you may have at home". Parts at 0 are left out. compactAsk drops the ask noun, as the phone drawing does. */
export function parentOverviewTally(input: {
  papersRead: number;
  ask: readonly { holder: string }[];
  home: number;
  compactAsk?: boolean;
}): string {
  const parts: string[] = [];
  if (input.papersRead === 1) parts.push("1 paper read");
  else if (input.papersRead > 1) parts.push(`${input.papersRead} papers read`);
  const askCount = input.ask.length;
  if (askCount > 0) {
    const holder = askHolderPhrase(input.ask);
    const amount = input.compactAsk ? String(askCount) : `${askCount} ${askCount === 1 ? "paper" : "papers"}`;
    parts.push(holder ? `${amount} to ask ${holder} for` : `${amount} to ask for`);
  }
  if (input.home === 1) parts.push("1 you may have at home");
  else if (input.home > 1) parts.push(`${input.home} you may have at home`);
  return parts.join(" · ");
}

export function papersAskHeading(holder: string | null): string {
  return holder ? `Papers to ask ${holder} for` : "Papers to ask for";
}

/** First at-home plain label, lower-cased, for the "like …" clause. */
export function homeLikeLabel(rows: readonly { title: string; packOrder: number }[]): string | null {
  const first = [...rows].sort((a, b) => a.packOrder - b.packOrder)[0];
  const label = first?.title.trim() ?? "";
  return label === "" ? null : label.toLocaleLowerCase("en-US");
}
