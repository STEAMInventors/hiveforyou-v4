/**
 * Assembles pack-driven report sections: every template section in order, with narrative and
 * template blocks. A section is omitted only when it has no narrative and every block is empty.
 */

import { formatMeasuredValue, storedCalculationValue, type CanonicalStudy } from "./canonical-study-contracts";
import type { Pack, PackAudience, PackReportBlockRef, PackReportSection } from "./pack-contracts";
import {
  buildAbbreviationRows,
  buildChainBlockRows,
  buildChecklistRows,
  buildGeneralNotesRowsForIds,
  buildQuestionRows,
  buildTermsRows,
  buildUnansweredRows,
  redactCustomerPackBlockRows,
} from "./pack-study-view";
import { buildOpenIssues } from "./open-issues";
import { CUSTOMER_QUESTION_CAP, PROFESSIONAL_QUESTION_CAP, headingMatchKeys, sectionAsksForNarrative, sectionTemplateText } from "./pack-write";
import type { StudyViewDocumentRequestList } from "./study-view-contracts";
import type {
  StudyViewBlock,
  StudyViewBlockName,
  StudyViewContext,
  StudyViewRow,
  StudyViewSection,
  StudyViewSentence,
  WriteFactRecord,
  WriteSection,
} from "./study-view-contracts";

export type StudyViewPackBlock =
  | StudyViewBlock
  | { readonly name: "gaps"; readonly rows: readonly [] }
  | { readonly name: "computed"; readonly rows: readonly StudyViewRow[] };

export type StudyViewPackSection = {
  readonly order: number;
  readonly heading: string;
  readonly paragraphs: StudyViewSection["paragraphs"];
  readonly blocks: readonly StudyViewPackBlock[];
  readonly documentRequestList?: StudyViewDocumentRequestList;
  /** Omitted on views saved before paragraph styles. Those render as plain paragraphs. */
  readonly paragraphStyle?: "plain" | "numbered" | "list";
  /** Pack definition ids a judgment in this section may rest on. Omitted means no judgments. */
  readonly judgmentBasis?: readonly string[];
  /** This section is the list of questions to ask. Set from a questions block or a question menu. */
  readonly asksQuestions?: boolean;
};

export type PackReportAssemblyDrops = {
  packSectionsOmitted: number;
  packBlocksSkippedNotBuilt: number;
  packBlocksUnknown: number;
  documentRequestSentencesDropped: number;
};

const PACK_BLOCK_ALIASES: Record<string, StudyViewBlockName | "gaps" | "computed"> = {
  documents: "documents",
  spine_table: "spine_table",
  conflicts: "conflicts",
  timeline: "timeline",
  outside_spine: "outside_spine",
  checklist: "checklist",
  chains: "chains",
  questions: "questions",
  unanswered: "unanswered",
  terms: "terms",
  general_notes: "general_notes",
  abbreviations: "abbreviations",
  gaps: "gaps",
  computed: "computed",
  calculations: "computed",
};

function normalizeHeading(template: string, firstName: string | null, subjectNoun?: string | null): string {
  const name = firstName?.trim() ?? "";
  const noun = subjectNoun?.trim() ?? "";
  const replacement = name !== "" ? name : noun;
  if (replacement !== "") return template.replace(/\{first name\}/gi, replacement);
  return template
    .replace(/\{first name\}(?:['’]s)?/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.:;!?])/g, "$1")
    .trim();
}

function expandIdArgs(args: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of args) {
    const part = raw.trim();
    const range = /^([A-Za-z]+)(\d+)-(\1)(\d+)$/i.exec(part);
    if (range) {
      const prefix = range[1].toUpperCase();
      const start = Number.parseInt(range[2], 10);
      const end = Number.parseInt(range[3], 10);
      if (Number.isFinite(start) && Number.isFinite(end)) {
        const lo = Math.min(start, end);
        const hi = Math.max(start, end);
        for (let n = lo; n <= hi; n++) out.push(`${prefix}${n}`);
        continue;
      }
    }
    if (part !== "") out.push(part);
  }
  return out;
}

function filterChainRows(
  study: CanonicalStudy,
  pack: Pack,
  facts: ReadonlyMap<string, WriteFactRecord>,
  args: readonly string[],
): StudyViewRow[] {
  const chains = buildChainBlockRows(study, pack, facts);
  const want = new Set(expandIdArgs(args).map((id) => id.toUpperCase()));
  const picked = want.size === 0 ? chains : chains.filter((chain) => want.has(chain.chainId.toUpperCase()));
  return picked.flatMap((chain) =>
    chain.rows.map((row) => ({
      ...row,
      id: `${chain.chainId}:${row.id}`,
      label: `${chain.label} · ${row.label ?? ""}`.trim(),
    })),
  );
}

function filterSpineRows(rows: StudyViewRow[], args: readonly string[]): StudyViewRow[] {
  if (args.length === 0) return rows;
  const hint = args.join(" ").toLowerCase();
  if (hint.includes("goal")) return rows.filter((row) => (row.kind ?? "").toLowerCase().includes("goal") || /goal/i.test(row.label ?? ""));
  if (hint.includes("service")) return rows.filter((row) => /service|minute|week/i.test(`${row.label ?? ""} ${row.kind ?? ""}`));
  return rows;
}

type PrebuiltBlocks = ReadonlyMap<StudyViewBlockName, readonly StudyViewRow[]>;

const QUESTION_STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "of", "to", "for", "in", "on", "with", "is", "are", "was", "were",
  "be", "been", "being", "this", "that", "it", "its", "my", "your", "our", "what", "who", "when",
  "where", "how", "why", "do", "does", "did", "not", "no", "at", "by", "from", "as", "if", "we",
  "they", "them", "their", "i", "you", "me", "will", "can", "could", "would", "should", "about",
  "into", "than", "then", "so", "but", "just",
]);

function contentWords(text: string): Set<string> {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(words.filter((word) => word.length > 1 && !QUESTION_STOPWORDS.has(word)));
}

function sharesMostWords(rowText: string, sentence: string): boolean {
  const rowWords = contentWords(rowText);
  if (rowWords.size === 0) return false;
  const sentenceWords = contentWords(sentence);
  let shared = 0;
  for (const word of rowWords) if (sentenceWords.has(word)) shared += 1;
  return shared / rowWords.size >= 0.6;
}

function questionIdsMatch(sectionId: string, coverageId: string): boolean {
  const left = sectionId.trim().toLowerCase();
  const right = coverageId.trim().toLowerCase();
  if (left === "" || right === "") return false;
  return left === right || left.endsWith(`:${right}`) || right.endsWith(`:${left}`);
}

function coverageFactIdsForSection(study: CanonicalStudy, questionIds: readonly string[]): Set<string> | null {
  if (questionIds.length === 0) return null;
  const ids = new Set<string>();
  for (const row of study.personaCoverage ?? []) {
    if (row.audience !== "customer") continue;
    if (!questionIds.some((questionId) => questionIdsMatch(questionId, row.questionId))) continue;
    for (const factId of row.factIds) ids.add(factId);
  }
  return ids;
}

function spineRowFactIds(row: StudyViewRow, study: CanonicalStudy): string[] {
  const element = study.spine.find((item) => item.id === row.id);
  if (element) return [...element.supportingFactIds, ...element.updatingFactIds];
  return row.values
    .filter((value) => value.relation === "supporting" || value.relation === "updating")
    .map((value) => value.factId);
}

function isCustomerQuestionSentence(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.endsWith("?") || /^ask\b/i.test(trimmed);
}

export function capSectionQuestions(rows: readonly StudyViewRow[], narrative: readonly string[], cap: number): StudyViewRow[] {
  const narrativeQuestions = narrative.filter(isCustomerQuestionSentence).length;
  const budget = Math.max(0, cap - narrativeQuestions);
  const kept = [...rows];
  const dropFromEnd = (predicate: (row: StudyViewRow) => boolean) => {
    for (let index = kept.length - 1; index >= 0 && kept.length > budget; index -= 1) {
      if (predicate(kept[index]!)) kept.splice(index, 1);
    }
  };
  if (kept.length > budget) {
    dropFromEnd((row) => row.values.length === 0);
    dropFromEnd(() => true);
  }
  return kept;
}

function calculationArgMatches(id: string, arg: string): boolean {
  const needle = arg.trim();
  return needle !== "" && (id === needle || id.endsWith(`:${needle}`));
}

function calculationBlockRows(
  study: CanonicalStudy,
  pack: NonNullable<StudyViewContext["pack"]>,
  facts: ReadonlyMap<string, WriteFactRecord>,
  args: readonly string[],
): StudyViewRow[] {
  const labels = new Map(pack.computedValues.map((row) => [row.id, row.label]));
  return (study.calculations ?? []).flatMap((row) => {
    const value = storedCalculationValue(row);
    if (value === "") return [];
    if (args.length > 0 && !args.some((arg) => calculationArgMatches(row.id, arg))) return [];
    const cited = row.inputFactIds ?? row.inputs?.flatMap((item) => (item.factId ? [item.factId] : [])) ?? [];
    return [{
      id: row.instance ? `${row.id}:${row.instance}` : row.id,
      label: labels.get(row.id) ?? row.id,
      statement: formatMeasuredValue(value, row.unit),
      status: row.outcome ?? "COMPUTED",
      values: cited.flatMap((factId) => {
        const fact = facts.get(factId);
        if (!fact) return [];
        return [{
          factId,
          valueAsWritten: fact.valueAsWritten,
          sourceRef: { sourceDocumentId: fact.sourceDocumentId, pageNumber: fact.pageNumber, quote: fact.quote },
        }];
      }),
    }];
  });
}

function rowsForTemplateBlock(
  ref: PackReportBlockRef,
  section: PackReportSection,
  narrativeSentences: readonly string[],
  reportNarrative: string,
  study: CanonicalStudy,
  facts: ReadonlyMap<string, WriteFactRecord>,
  context: StudyViewContext,
  prebuilt: PrebuiltBlocks,
  drops: PackReportAssemblyDrops,
): { name: string; rows: StudyViewRow[] } | null {
  const canonical = PACK_BLOCK_ALIASES[ref.name.trim().toLowerCase()];
  if (!canonical) {
    drops.packBlocksUnknown += 1;
    return null;
  }
  if (canonical === "computed") {
    const pack = context.pack;
    if (context.reportAudience !== "professional" || !pack) {
      drops.packBlocksSkippedNotBuilt += 1;
      return null;
    }
    const rows = calculationBlockRows(study, pack, facts, ref.args);
    if (rows.length === 0) {
      drops.packBlocksSkippedNotBuilt += 1;
      return null;
    }
    return { name: "computed", rows };
  }
  if (canonical === "gaps") {
    return { name: "gaps", rows: [] };
  }
  const pack = context.pack;
  const audience = context.reportAudience;
  if (!pack) return { name: canonical, rows: [] };
  if (canonical === "chains" && audience === "customer") return { name: "chains", rows: [] };
  let rows: StudyViewRow[] = [];
  if (canonical === "chains") {
    rows = filterChainRows(study, pack, facts, ref.args);
  } else if (canonical === "general_notes") {
    rows = buildGeneralNotesRowsForIds(pack, noteIdsInTemplate(section));
  } else if (canonical === "questions") {
    rows = [...buildQuestionRows(study, pack, facts, context.reportAudience ?? "professional")];
  } else if (canonical === "unanswered") {
    rows = buildUnansweredRows(study, pack, context.reportAudience ?? "professional", facts);
  } else if (canonical === "checklist") {
    rows = buildChecklistRows(study, pack, facts, context.reportAudience ?? "professional");
  } else if (canonical === "terms") {
    rows = buildTermsRows(pack, [...facts.values()]);
  } else if (canonical === "abbreviations") {
    rows = buildAbbreviationRows(pack, [...facts.values()], reportNarrative);
  } else {
    rows = [...(prebuilt.get(canonical) ?? [])];
    if (canonical === "spine_table") {
      if (audience === "customer") {
        const allowed = coverageFactIdsForSection(study, section.questionIds);
        if (allowed) rows = rows.filter((row) => spineRowFactIds(row, study).some((factId) => allowed.has(factId)));
      }
      rows = filterSpineRows(rows, ref.args);
    }
  }
  if (audience === "customer") {
    rows = redactCustomerPackBlockRows(canonical, rows, pack);
  }
  if (canonical === "questions" && (audience === "customer" || audience === "professional")) {
    const narrative = narrativeSentences.map((sentence) => sentence.trim()).filter((sentence) => sentence !== "");
    rows = rows.filter((row) => !narrative.some((sentence) => sharesMostWords(row.statement ?? row.label ?? "", sentence)));
    rows = capSectionQuestions(rows, narrative, audience === "customer" ? CUSTOMER_QUESTION_CAP : PROFESSIONAL_QUESTION_CAP);
  }
  return { name: canonical, rows };
}

function isQuestionsSection(template: PackReportSection): boolean {
  return template.blocks.some((block) => block.name.trim().toLowerCase() === "questions");
}

function keepSentences(
  paragraphs: StudyViewSection["paragraphs"],
  count: number,
): StudyViewSection["paragraphs"] {
  const sentences = paragraphs.flatMap((paragraph) => paragraph.sentences);
  if (sentences.length <= count) return paragraphs;
  return [{ sentences: sentences.slice(0, count) }];
}

function rendersDocumentRequests(template: PackReportSection): boolean {
  return template.blocks.some((block) => block.name.trim().toLowerCase() === "gaps");
}

export function emptySectionFallback(study: CanonicalStudy): string {
  const documents = study.documents.length;
  const asked = study.gaps.filter((gap) => gap.kind === "REQUESTABLE_DOCUMENT").length;
  const checklist = study.checklist ?? [];
  const notAssessed = checklist.filter((item) => item.verdict === "NOT_ASSESSED").length;
  const notApplicable = checklist.filter((item) => item.verdict === "NOT_APPLICABLE").length;
  const pages = (study as CanonicalStudy & { pagesOmitted?: number }).pagesOmitted;
  const parts = [
    `${documents} document${documents === 1 ? "" : "s"} reviewed.`,
    `${asked} document${asked === 1 ? "" : "s"} to ask for.`,
    `${notAssessed} check${notAssessed === 1 ? "" : "s"} not assessed.`,
    `${notApplicable} check${notApplicable === 1 ? "" : "s"} do not apply.`,
  ];
  if (typeof pages === "number" && pages > 0) parts.push(`${pages} page${pages === 1 ? "" : "s"} left out.`);
  return parts.join(" ");
}

function noteIdsInTemplate(section: PackReportSection): string[] {
  const named = sectionTemplateText(section).match(/\bnote:[A-Za-z0-9]+\b/gi) ?? [];
  if (named.length > 0) return [...new Set(named)];
  const args = section.blocks
    .filter((block) => block.name.trim().toLowerCase() === "general_notes")
    .flatMap((block) => block.args.map((arg) => arg.trim()).filter((arg) => arg !== ""));
  return [...new Set(args)];
}

function narrativeForTemplate(
  template: PackReportSection,
  writeByHeading: ReadonlyMap<string, WriteSection>,
  firstName: string | null,
  _subjectNoun: string | null,
  labels: ReadonlyMap<string, string>,
): StudyViewSection["paragraphs"] {
  const section = headingMatchKeys(template.heading, firstName)
    .map((key) => writeByHeading.get(key))
    .find((item) => item != null);
  if (!section) return [];
  return section.paragraphs.map((paragraph) => ({
    sentences: paragraph.sentences.map(
      (sentence): StudyViewSentence => ({
        text: sentence.text,
        factIds: [...sentence.factIds],
        ...(sentence.kind === "framing" || sentence.kind === "general" || sentence.kind === "judgment" ? { kind: sentence.kind } : {}),
        ...(sentence.kind === "judgment" && sentence.basis && sentence.basis.length > 0
          ? { basis: sentence.basis.map((id) => ({ id, label: labels.get(id) ?? id })) }
          : {}),
      }),
    ),
  }));
}

function blockHasContent(block: StudyViewPackBlock, list?: StudyViewDocumentRequestList): boolean {
  if (block.name === "gaps" && list) {
    return list.items.length > 0 || (list.legacyLines?.length ?? 0) > 0 || (list.otherUsefulRecords?.length ?? 0) > 0;
  }
  return block.rows.length > 0;
}

function sectionHasNarrative(paragraphs: StudyViewSection["paragraphs"]): boolean {
  return paragraphs.some((paragraph) => paragraph.sentences.some((sentence) => sentence.text.trim() !== ""));
}

export function assemblePackReportSections(input: {
  readonly pack: Pack;
  readonly audience: PackAudience;
  readonly study: CanonicalStudy;
  readonly facts: readonly WriteFactRecord[];
  readonly writeSections: readonly WriteSection[];
  readonly prebuilt: PrebuiltBlocks;
  readonly context: StudyViewContext;
  readonly documentRequestList?: StudyViewDocumentRequestList;
  readonly firstName?: string | null;
}): { sections: StudyViewPackSection[]; drops: PackReportAssemblyDrops } {
  const drops: PackReportAssemblyDrops = {
    packSectionsOmitted: 0,
    packBlocksSkippedNotBuilt: 0,
    packBlocksUnknown: 0,
    documentRequestSentencesDropped: 0,
  };
  const report = input.audience === "customer" ? input.pack.customerReport : input.pack.professionalReport;
  const template = report?.sections ?? [];
  if (template.length === 0) return { sections: [], drops };

  const factMap = new Map(input.facts.map((fact) => [fact.id, fact]));
  const firstName = input.firstName ?? null;
  const writeByHeading = new Map<string, WriteSection>();
  for (const section of input.writeSections) {
    for (const key of headingMatchKeys(section.heading, firstName)) {
      if (!writeByHeading.has(key)) writeByHeading.set(key, section);
    }
  }
  const subjectNoun = report?.subjectNoun ?? null;
  const basisLabels = new Map((input.pack.basisLabels ?? []).map((row) => [row.id, row.label]));
  for (const issue of buildOpenIssues(input.study, input.pack)) basisLabels.set(issue.id, issue.label);
  const reportNarrative = input.writeSections
    .flatMap((section) => section.paragraphs.flatMap((paragraph) => paragraph.sentences.map((sentence) => sentence.text)))
    .join("\n");
  const sections: StudyViewPackSection[] = [];
  const emittedGeneralNoteIds = new Set<string>();

  for (const spec of [...template].sort((a, b) => a.order - b.order)) {
    const heading = normalizeHeading(spec.heading, firstName, subjectNoun);
    let paragraphs = narrativeForTemplate(spec, writeByHeading, firstName, subjectNoun, basisLabels);
    const asksForNarrative = sectionAsksForNarrative(spec);
    if (!asksForNarrative) {
      paragraphs = [];
    } else if (isQuestionsSection(spec)) {
      paragraphs = keepSentences(paragraphs, 1);
    } else if (rendersDocumentRequests(spec)) {
      const sentences = paragraphs.flatMap((paragraph) => paragraph.sentences);
      if (sentences.length > 2) {
        drops.documentRequestSentencesDropped += sentences.length - 2;
        paragraphs = [{ sentences: sentences.slice(0, 2) }];
      }
    }
    if (asksForNarrative && input.audience !== "customer" && !sectionHasNarrative(paragraphs)) {
      paragraphs = [{ sentences: [{ text: emptySectionFallback(input.study), factIds: [], generated: true }] }];
    }
    const narrativeSentences = paragraphs.flatMap((paragraph) => paragraph.sentences.map((sentence) => sentence.text));
    const blocks: StudyViewPackBlock[] = [];
    let gapsList: StudyViewDocumentRequestList | undefined;
    for (const ref of spec.blocks) {
      const built = rowsForTemplateBlock(
        ref,
        spec,
        narrativeSentences,
        reportNarrative,
        input.study,
        factMap,
        input.context,
        input.prebuilt,
        drops,
      );
      if (!built) continue;
      if (built.name === "general_notes" && input.context.reportAudience === "customer") {
        built.rows = built.rows.filter((row) => {
          const noteId = row.id.trim().toUpperCase();
          if (emittedGeneralNoteIds.has(noteId)) return false;
          emittedGeneralNoteIds.add(noteId);
          return true;
        });
      }
      if (built.name === "gaps" && input.documentRequestList) {
        gapsList = input.documentRequestList;
        blocks.push({ name: "gaps", rows: [] });
        continue;
      }
      if (built.name === "computed") {
        blocks.push({ name: "computed", rows: built.rows });
        continue;
      }
      blocks.push({ name: built.name as StudyViewBlockName, rows: built.rows });
    }
    const hasNarrative = sectionHasNarrative(paragraphs);
    const hasBlock = blocks.some((block, index) =>
      blockHasContent(block, block.name === "gaps" ? gapsList : undefined),
    );
    if (!hasNarrative && !hasBlock) {
      drops.packSectionsOmitted += 1;
      continue;
    }
    const asksQuestions =
      isQuestionsSection(spec) ||
      ((spec.paragraphStyle ?? "plain") === "numbered" && /\bquestion menu\b/i.test(sectionTemplateText(spec)));
    sections.push({
      order: spec.order,
      heading,
      paragraphs,
      blocks,
      paragraphStyle: spec.paragraphStyle ?? "plain",
      ...(spec.judgmentBasis ? { judgmentBasis: [...spec.judgmentBasis] } : {}),
      ...(asksQuestions ? { asksQuestions: true } : {}),
      ...(gapsList ? { documentRequestList: gapsList } : {}),
    });
  }

  return { sections, drops };
}

export function packReportSectionHeadings(sections: readonly StudyViewPackSection[]): string[] {
  return sections.map((section) => `${section.order}. ${section.heading}`);
}
