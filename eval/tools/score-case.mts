/**
 * Scores one hive.eval-case/1 answer key against a Canonical Study.
 * No I/O. Domain terms come from the case key and the pack source.
 *
 * A requestable gap is mapped to a pack document by check-id overlap first,
 * then by a title that equals or contains the document label, plain label, or alias.
 * findPackRowForModelGap in document-gap-reconcile.ts is a different matcher
 * (token overlap, and a check-id hit only when a title token also matches),
 * so this scorer does not call it.
 */
import { storedCalculationValue, type CanonicalStudy } from "@hiveforyou/contracts";

export type EvalCaseKey = {
  schema?: string;
  caseId?: string;
  packId?: string;
  packVersion?: string;
  intent?: string;
  files?: string[];
  stage?: string;
  chapterRecorded?: boolean;
  checks?: Record<string, string[]>;
  missingDocuments?: (string | string[])[];
  allowedExtraMissing?: string[];
  mustNotBeMissing?: string[];
  timeline?: { date: string; file: string; page?: number; quoteFragment?: string }[];
  calculations?: Record<string, string | number>;
  conflicts?: { about: string; files: string[]; evidence?: unknown }[];
  duplicates?: string[][];
  customerReportMustNot?: string[];
};

export type ScorePackDocument = {
  kind: string;
  id: string;
  label?: string;
  aliases?: readonly string[];
  plainLabel?: string;
  settlesCheckIds?: readonly string[];
};

export type ScorePackSource = {
  definitions?: readonly ScorePackDocument[];
};

export type ScoreCaseInput = {
  caseKey: EvalCaseKey;
  packSource: ScorePackSource;
  study: CanonicalStudy | null;
  fileNameBySourceDocumentId: ReadonlyMap<string, string> | Readonly<Record<string, string>>;
  sourceDocumentIdByFactId: ReadonlyMap<string, string> | Readonly<Record<string, string>>;
  customerReportText: string | null;
};

export type CheckScore = {
  id: string;
  expected: string[];
  actual: string;
  ok: boolean;
};

export type MissingEntryScore = {
  label: string;
  documentIds: string[];
  found: boolean;
};

export type MappedGapScore = {
  documentId: string;
  gapId: string;
  title: string;
};

export type UnmappedGapScore = {
  gapId: string;
  title: string;
};

export type TimelineScore = {
  date: string;
  file: string;
  dateFound: boolean;
  sourceFound: boolean;
};

export type CalculationScore = {
  id: string;
  expected: string;
  actual: string;
  ok: boolean;
};

export type ConflictScore = {
  about: string;
  files: string[];
  ok: boolean;
};

export type ScoreCaseResult = {
  checks: { items: CheckScore[]; accuracy: number };
  missing: {
    expected: MissingEntryScore[];
    recall: number;
    falseMissing: MappedGapScore[];
    unmapped: UnmappedGapScore[];
  };
  timeline: TimelineScore[];
  calculations: CalculationScore[];
  conflicts: ConflictScore[];
  duplicates: string[][];
  report: { violations: string[] } | null;
  errors: string[];
};

type PackDoc = {
  id: string;
  names: string[];
  settles: Set<string>;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function bare(id: string, prefix: string): string {
  const text = id.trim();
  const lead = `${prefix}:`;
  return text.toLowerCase().startsWith(lead.toLowerCase()) ? text.slice(lead.length) : text;
}

function loose(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

function baseName(name: string): string {
  const slash = Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\"));
  return (slash >= 0 ? name.slice(slash + 1) : name).trim().toLowerCase();
}

function asMap(value: ReadonlyMap<string, string> | Readonly<Record<string, string>> | undefined): Map<string, string> {
  const out = new Map<string, string>();
  const entries = value instanceof Map ? value.entries() : Object.entries(value ?? {});
  for (const [key, item] of entries) {
    if (typeof key !== "string" || typeof item !== "string") continue;
    const id = key.trim().toLowerCase();
    if (id !== "") out.set(id, item);
  }
  return out;
}

function ratio(ok: number, total: number): number {
  return total === 0 ? 1 : ok / total;
}

function packDocs(source: ScorePackSource): PackDoc[] {
  const docs: PackDoc[] = [];
  for (const definition of source.definitions ?? []) {
    if (definition.kind !== "document" || typeof definition.id !== "string") continue;
    const id = bare(definition.id, "document");
    if (id === "") continue;
    const names = [definition.label, definition.plainLabel, ...(definition.aliases ?? [])].filter(
      (name): name is string => typeof name === "string" && name.trim() !== "",
    );
    const settles = new Set(
      (definition.settlesCheckIds ?? []).map((checkId) => bare(checkId, "check")).filter((checkId) => checkId !== ""),
    );
    docs.push({ id, names, settles });
  }
  return docs;
}

function missingEntries(value: (string | string[])[] | undefined): { label: string; documentIds: string[] }[] {
  const entries: { label: string; documentIds: string[] }[] = [];
  for (const item of value ?? []) {
    if (typeof item === "string" && item.trim() !== "") {
      const id = bare(item, "document");
      entries.push({ label: id, documentIds: [id] });
      continue;
    }
    if (!Array.isArray(item)) continue;
    const ids = item
      .filter((id): id is string => typeof id === "string" && id.trim() !== "")
      .map((id) => bare(id, "document"));
    if (ids.length > 0) entries.push({ label: ids.join(" | "), documentIds: ids });
  }
  return entries;
}

function bySettles(checkIds: ReadonlySet<string>, docs: readonly PackDoc[]): PackDoc | undefined {
  let best: PackDoc | undefined;
  let bestCount = 0;
  for (const doc of docs) {
    let count = 0;
    for (const checkId of checkIds) if (doc.settles.has(checkId)) count += 1;
    if (count > bestCount) {
      best = doc;
      bestCount = count;
    }
  }
  return best;
}

function byTitle(title: string, docs: readonly PackDoc[]): PackDoc | undefined {
  const hay = loose(title);
  if (hay === "") return undefined;
  let best: PackDoc | undefined;
  let bestRank = 0;
  let bestLength = 0;
  for (const doc of docs) {
    for (const name of doc.names) {
      const needle = loose(name);
      if (needle === "") continue;
      const exact = hay === needle;
      if (!exact && !hay.includes(needle)) continue;
      const rank = exact ? 2 : 1;
      if (rank > bestRank || (rank === bestRank && needle.length > bestLength)) {
        best = doc;
        bestRank = rank;
        bestLength = needle.length;
      }
    }
  }
  return best;
}

function filesForFacts(factIds: readonly string[], facts: ReadonlyMap<string, string>, files: ReadonlyMap<string, string>): Set<string> {
  const names = new Set<string>();
  for (const factId of factIds) {
    const documentId = facts.get(factId.trim().toLowerCase());
    if (!documentId) continue;
    const fileName = files.get(documentId.trim().toLowerCase());
    if (fileName) names.add(baseName(fileName));
  }
  return names;
}

function coversFiles(factIds: readonly string[], expectedFiles: readonly string[], facts: ReadonlyMap<string, string>, files: ReadonlyMap<string, string>): boolean {
  const expected = new Set(expectedFiles.map(baseName));
  let count = 0;
  for (const name of filesForFacts(factIds, facts, files)) if (expected.has(name)) count += 1;
  return count >= 2;
}

function valuesEqual(expected: string, actual: string): boolean {
  const left = expected.trim();
  const right = actual.trim();
  if (left === "") return false;
  if (ISO_DATE.test(left)) return right === left;
  const strippedLeft = left.replace(/[$,\s]/g, "");
  const strippedRight = right.replace(/[$,\s]/g, "");
  return strippedLeft !== "" && strippedLeft === strippedRight;
}

function phraseFound(text: string, phrase: string): boolean {
  const escaped = phrase.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  if (escaped === "") return false;
  return new RegExp(`(?:^|\\W)${escaped}(?:$|\\W)`, "i").test(text);
}

export function scoreCase(input: ScoreCaseInput): ScoreCaseResult {
  const study = input.study;
  const errors = study ? [] : ["no study"];
  const files = asMap(input.fileNameBySourceDocumentId);
  const facts = asMap(input.sourceDocumentIdByFactId);
  const docs = packDocs(input.packSource);
  const checklist = study?.checklist ?? [];
  const checkItems: CheckScore[] = [];
  for (const [id, expectedRaw] of Object.entries(input.caseKey.checks ?? {})) {
    const expected = (expectedRaw ?? []).map((verdict) => verdict.trim()).filter((verdict) => verdict !== "");
    const wanted = bare(id, "check");
    const item = checklist.find((row) => bare(row.checkId, "check") === wanted);
    const actual = item?.verdict ?? "ABSENT";
    checkItems.push({ id: bare(id, "check"), expected, actual, ok: expected.includes(actual) });
  }

  const entries = missingEntries(input.caseKey.missingDocuments);
  const expectedIds = new Set(entries.flatMap((entry) => entry.documentIds));
  const allowed = new Set((input.caseKey.allowedExtraMissing ?? []).map((id) => bare(id, "document")));
  const mustNot = new Set((input.caseKey.mustNotBeMissing ?? []).map((id) => bare(id, "document")));
  const mappedIds = new Set<string>();
  const falseMissing: MappedGapScore[] = [];
  const unmapped: UnmappedGapScore[] = [];
  for (const gap of study?.gaps ?? []) {
    if (gap.kind !== "REQUESTABLE_DOCUMENT") continue;
    const settles = new Set((gap.settlesCheckIds ?? []).map((id) => bare(id, "check")).filter((id) => id !== ""));
    const mapped = bySettles(settles, docs) ?? byTitle(gap.title ?? "", docs);
    if (!mapped) {
      unmapped.push({ gapId: gap.id, title: gap.title ?? "" });
      continue;
    }
    mappedIds.add(mapped.id);
    if (mustNot.has(mapped.id) || (!expectedIds.has(mapped.id) && !allowed.has(mapped.id))) {
      falseMissing.push({ documentId: mapped.id, gapId: gap.id, title: gap.title ?? "" });
    }
  }
  const expected = entries.map((entry) => ({
    ...entry,
    found: entry.documentIds.some((id) => mappedIds.has(id)),
  }));

  const timeline = (input.caseKey.timeline ?? []).map((entry) => {
    const dated = (study?.timeline ?? []).filter((item) => item.date === entry.date);
    return {
      date: entry.date,
      file: entry.file,
      dateFound: dated.length > 0,
      sourceFound: dated.some((item) => filesForFacts(item.factIds, facts, files).has(baseName(entry.file))),
    };
  });

  const calculations = Object.entries(input.caseKey.calculations ?? {}).map(([id, raw]) => {
    const expectedValue = String(raw);
    const wanted = bare(id, "calculation");
    const rows = (study?.calculations ?? []).filter((row) => bare(row.id, "calculation") === wanted);
    const actuals = rows.map((row) => storedCalculationValue(row)).filter((value) => value !== "");
    const match = actuals.find((value) => valuesEqual(expectedValue, value));
    const actual = match ?? actuals[0] ?? "ABSENT";
    return { id, expected: expectedValue, actual, ok: valuesEqual(expectedValue, actual) };
  });

  const conflicts = (input.caseKey.conflicts ?? []).map((item) => {
    const fromConflict = (study?.conflicts ?? []).some((conflict) => coversFiles(conflict.factIds, item.files, facts, files));
    const fromChecklist = checklist.some(
      (row) => row.verdict === "CONFLICT" && coversFiles(row.factIds, item.files, facts, files),
    );
    return { about: item.about, files: [...item.files], ok: fromConflict || fromChecklist };
  });

  const duplicates = (input.caseKey.duplicates ?? [])
    .filter((pair) => Array.isArray(pair))
    .map((pair) => pair.filter((name): name is string => typeof name === "string"));

  const report =
    input.customerReportText == null
      ? null
      : {
          violations: (input.caseKey.customerReportMustNot ?? []).filter(
            (phrase) => typeof phrase === "string" && phrase.trim() !== "" && phraseFound(input.customerReportText ?? "", phrase),
          ),
        };

  return {
    checks: { items: checkItems, accuracy: ratio(checkItems.filter((item) => item.ok).length, checkItems.length) },
    missing: {
      expected,
      recall: ratio(expected.filter((entry) => entry.found).length, expected.length),
      falseMissing,
      unmapped,
    },
    timeline,
    calculations,
    conflicts,
    duplicates,
    report,
    errors,
  };
}
