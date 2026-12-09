/**
 * `hive.study-view/1`: narrative sections from `hive-write/1` plus deterministic blocks built from
 * `hive.canonical-study/1`. The model's answer is untrusted; `parseWriteOutput` is lenient and
 * `buildStudyView` never throws on content.
 */

import { notedPackEdition, type CanonicalStudy, type SpineElement, type SpineSource } from "./canonical-study-contracts";
import type { Pack, PackAudience } from "./pack-contracts";
import {
  buildAbbreviationRows,
  buildChainBlockRows,
  buildChecklistRows,
  buildGeneralNotesRows,
  buildPersonaCoverageCard,
  buildQuestionRows,
  buildTermsRows,
  buildUnansweredRows,
  redactCustomerPackBlockRows,
  packStudyViewMeta,
  type PersonaCoverageCardRow,
  type PackStudyViewMeta,
  type StudyViewGlossaryEntry,
  packGlossary,
} from "./pack-study-view";
import { capCustomerQuestions } from "./pack-write";
import { assemblePackReportSections, type StudyViewPackSection } from "./pack-report-view";
import { primarySubjectFirstName } from "./primary-subject";
import { customerDocumentRequestGaps, documentRequestCardLines, findPackRowForModelGap, otherUsefulPackRecords, reconcilePackDocumentGaps } from "./document-gap-reconcile";
import { spineCheckAnnotation } from "./spine-check-display";
import { displayValueForWrittenText } from "./fact-display-value";
import { readerFacingText } from "./reader-facing-text";
import {
  buildDocumentRequestListData,
  DOCUMENT_REQUEST_LIST_COMPONENT,
  parseWriteDocumentRequestListProposal,
  type DocumentRequestItem,
  type DocumentRequestListData,
  type DocumentRequestObservation,
  type LegacyDocumentLine,
  type StudyViewReferencedDocument,
  type StudyViewSourceRef,
  type WriteDocumentRequestListProposal,
} from "./document-request-list-contracts";

export { matchReferencedDocuments } from "./study-view-reference-match";
export type { StudyViewReferencedDocument, StudyViewSourceRef } from "./document-request-list-contracts";
export {
  buildDocumentRequestListData,
  DOCUMENT_REQUEST_LIST_COMPONENT,
  draftRequestPlainText,
  parseWriteDocumentRequestListProposal,
  requestableDocumentCount,
  type DocumentRequestItem,
  type DocumentRequestListData,
  type DocumentRequestObservation,
  type WriteDocumentRequestListProposal,
} from "./document-request-list-contracts";

export const STUDY_VIEW_SCHEMA = "hive.study-view/1";
export const WRITE_PROMPT_ID = "hive-write/1";
export const WRITE_PROMPT_ID_V2 = "hive-write/2";
export const WRITE_PROMPT_ID_V3 = "hive-write/3";

export const STUDY_VIEW_BLOCK_NAMES = [
  "documents",
  "spine_table",
  "conflicts",
  "timeline",
  "outside_spine",
  "checklist",
  "chains",
  "questions",
  "unanswered",
  "terms",
  "general_notes",
  "abbreviations",
] as const;
export type StudyViewBlockName = (typeof STUDY_VIEW_BLOCK_NAMES)[number];

export const DEFAULT_STUDY_VIEW_BLOCK_ORDER: readonly StudyViewBlockName[] = STUDY_VIEW_BLOCK_NAMES;

const BLOCK_NAME_SET = new Set<string>(STUDY_VIEW_BLOCK_NAMES);

export type WriteFactRecord = {
  readonly id: string;
  readonly subject: string;
  readonly attribute: string;
  readonly valueAsWritten: string;
  readonly sourceDocumentId: string;
  readonly pageNumber: number;
  readonly quote: string;
};

/** How a spine value relates to its element; absent on other blocks and on views saved before it existed. */
export type StudyViewValueRelation = "supporting" | "contradicting" | "updating";

export type StudyViewValue = {
  readonly factId: string;
  readonly valueAsWritten: string;
  readonly sourceRef: StudyViewSourceRef;
  readonly relation?: StudyViewValueRelation;
};

export type StudyViewRow = {
  readonly id: string;
  readonly label?: string | null;
  readonly statement?: string | null;
  readonly status?: string | null;
  /** Checklist only: regulation or reference text for Professional renders. */
  readonly authority?: string | null;
  readonly kind?: string | null;
  readonly date?: string | null;
  readonly asWritten?: string | null;
  readonly role?: string | null;
  readonly typeInPlainWords?: string | null;
  readonly version?: string | null;
  readonly chainPosition?: number | null;
  readonly relatedSpineIds?: readonly string[];
  readonly missing?: readonly string[];
  /** Pack spine rows: checklist issue lines with verdict prefixes. */
  readonly issues?: readonly string[];
  /** Gaps only: pages of supplied documents that refer to the missing document. */
  readonly referencedBy?: readonly StudyViewSourceRef[];
  readonly values: readonly StudyViewValue[];
};

export type StudyViewSentence = {
  readonly text: string;
  readonly factIds: readonly string[];
  /** Framing is an approved reassurance. General is advice with no fact about this case. Judgment is the writer's read. */
  readonly kind?: "framing" | "general" | "judgment";
  /** Pack definitions the judgment rests on, with the definition label for the chip. */
  readonly basis?: readonly { readonly id: string; readonly label: string }[];
  /** Written by code when a narrative section came back empty. */
  readonly generated?: boolean;
};

export type StudyViewSection = {
  readonly heading: string;
  readonly paragraphs: readonly { readonly sentences: readonly StudyViewSentence[] }[];
};

export type StudyViewBlock = {
  readonly name: StudyViewBlockName;
  readonly rows: readonly StudyViewRow[];
};

export type StudyViewDocumentRequestList = {
  readonly name: typeof DOCUMENT_REQUEST_LIST_COMPONENT;
  readonly intro?: StudyViewSentence;
  readonly items: readonly DocumentRequestItem[];
  readonly intakePrompts?: readonly import("./document-request-list-contracts").DocumentIntakePrompt[];
  readonly courtRecordCount: number;
  /** When the write model proposed forbidden fields, render a plain accessible list. */
  readonly fallback?: boolean;
  /** Statement-only gaps shown as a plain list under the rebuild hint. */
  readonly legacyLines?: readonly LegacyDocumentLine[];
  /** Statement-only canonical gaps; show rebuild guidance in the list chrome. */
  readonly legacyHint?: boolean;
  /** Professional only: pack rows that settle an unsettled check and are not in the named list. */
  readonly otherUsefulRecords?: readonly { readonly label: string; readonly plainLabel: string }[];
};

export type StudyViewComponent = StudyViewDocumentRequestList;

export type StudyView = {
  readonly schema: typeof STUDY_VIEW_SCHEMA;
  readonly sections: readonly StudyViewSection[];
  readonly blocks: readonly StudyViewBlock[];
  readonly components: readonly StudyViewComponent[];
  readonly documentRequestObservations?: readonly DocumentRequestObservation[];
  /** When no single document organizes the case, a one-line note from the canonical study. */
  readonly structuralNote?: string | null;
  /** The owner's intent the view was written for, when the builder was given it. */
  readonly intent?: string;
  readonly spineSource?: SpineSource | null;
  readonly packMeta?: PackStudyViewMeta;
  readonly personaCoverageCard?: readonly PersonaCoverageCardRow[];
  readonly writtenFor?: string;
  readonly packSections?: readonly StudyViewPackSection[];
  /** Every word defined by the pack that wrote this view. Absent on views saved before that list was stored. */
  readonly glossary?: readonly StudyViewGlossaryEntry[];
};

/** Optional inputs beyond the canonical study; views built without them simply lack those fields. */
export type StudyViewContext = {
  readonly intent?: string;
  readonly referencedDocuments?: readonly StudyViewReferencedDocument[];
  readonly pack?: Pack;
  readonly reportAudience?: PackAudience;
  /** Issuer of the in-force anchor document, used when a customer request names no holder. */
  readonly anchorIssuer?: string | null;
};

/**
 * Citation index stored next to a persisted study view: the page and quote of every fact the view
 * cites (sentences and block values) and the file name of every document it mentions.
 */
export type StudyViewSources = {
  readonly documents: Readonly<Record<string, { readonly fileName: string; readonly typeInPlainWords?: string | null }>>;
  readonly facts: Readonly<Record<string, StudyViewSourceRef>>;
};

export type WriteOutput = {
  readonly sections: readonly WriteSection[];
  readonly blocks: readonly StudyViewBlockName[];
  readonly components?: readonly WriteDocumentRequestListProposal[];
};

export type WriteSentence = {
  readonly text: string;
  readonly factIds: readonly string[];
  readonly kind?: "framing" | "general" | "judgment";
  /** Pack definition ids. Present when kind is judgment. */
  readonly basis?: readonly string[];
};

export type WriteParagraph = {
  readonly sentences: readonly WriteSentence[];
  /** An id from that section's issue menu. Absent when the paragraph is not about one issue. */
  readonly issueId?: string;
};

export type WriteSection = {
  readonly heading: string;
  readonly paragraphs: readonly WriteParagraph[];
};

export type StudyViewDrops = {
  readonly sentencesDropped: number;
  readonly unknownBlockNamesIgnored: number;
  readonly unknownFactIdsStripped: number;
  readonly invalidWriteComponentsDropped: number;
  readonly packSectionsOmitted?: number;
  readonly packBlocksSkippedNotBuilt?: number;
  readonly packBlocksUnknown?: number;
  readonly documentRequestSentencesDropped?: number;
};

export type WriteOutputParse =
  | { ok: true; value: WriteOutput; malformed: Record<string, number> }
  | { ok: false; reason: "write_root_invalid"; message: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const str = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const strings = (value: unknown): string[] => [...new Set(arr(value).map(str).filter((item) => item !== ""))];

class Tally {
  readonly counts: Record<string, number> = {};
  count(reason: string): void {
    this.counts[reason] = (this.counts[reason] ?? 0) + 1;
  }
}

function blockName(value: unknown): StudyViewBlockName | null {
  const text = typeof value === "string" ? value.trim() : "";
  return BLOCK_NAME_SET.has(text) ? (text as StudyViewBlockName) : null;
}

/**
 * Keeps a paragraph issue id only when that section's menu lists it.
 * A section with no menu, or an id outside the menu, loses the tag.
 */
export function retainParagraphIssueIds<T extends { readonly heading: string; readonly paragraphs: readonly { readonly issueId?: string }[] }>(
  sections: readonly T[],
  menusByHeading: ReadonlyMap<string, ReadonlySet<string>>,
): T[] {
  return sections.map((section) => {
    const allowed = menusByHeading.get(section.heading);
    return {
      ...section,
      paragraphs: section.paragraphs.map((paragraph) => {
        if (!paragraph.issueId) return paragraph;
        if (allowed?.has(paragraph.issueId)) return paragraph;
        const { issueId: _ignored, ...rest } = paragraph;
        return rest;
      }),
    };
  });
}

/** Lenient parse of one `hive-write/1` answer. Never throws. */
export function parseWriteOutput(
  raw: unknown,
  issueMenusByHeading?: ReadonlyMap<string, ReadonlySet<string>>,
): WriteOutputParse {
  if (!isRecord(raw)) {
    return { ok: false, reason: "write_root_invalid", message: "The answer is not a JSON object." };
  }
  const tally = new Tally();
  const sections: WriteSection[] = [];
  for (const section of arr(raw.sections)) {
    if (!isRecord(section)) {
      tally.count("section_not_object");
      continue;
    }
    const heading = str(section.heading);
    if (heading === "") {
      tally.count("section_heading_missing");
      continue;
    }
    const paragraphs: WriteParagraph[] = [];
    for (const paragraph of arr(section.paragraphs)) {
      if (!isRecord(paragraph)) {
        tally.count("paragraph_not_object");
        continue;
      }
      const issueId = typeof paragraph.issueId === "string" ? paragraph.issueId.trim() : "";
      const sentences: WriteSentence[] = [];
      for (const sentence of arr(paragraph.sentences)) {
        if (!isRecord(sentence)) {
          tally.count("sentence_not_object");
          continue;
        }
        const text = str(sentence.text);
        if (text === "") {
          tally.count("sentence_text_missing");
          continue;
        }
        const factIds = strings(sentence.factIds);
        const kind = sentence.kind === "framing" || sentence.kind === "general" || sentence.kind === "judgment" ? sentence.kind : undefined;
        const basis = kind === "judgment" ? strings(sentence.basis) : undefined;
        sentences.push({ text, factIds, ...(kind ? { kind } : {}), ...(basis ? { basis } : {}) });
      }
      if (sentences.length > 0) paragraphs.push({ sentences, ...(issueId !== "" ? { issueId } : {}) });
    }
    if (paragraphs.length > 0) sections.push({ heading, paragraphs });
  }
  const blocks: StudyViewBlockName[] = [];
  const seenBlocks = new Set<string>();
  for (const item of arr(raw.blocks)) {
    const text = typeof item === "string" ? item.trim() : "";
    if (text === "gaps") {
      tally.count("block_name_deprecated");
      continue;
    }
    const name = blockName(item);
    if (name === null) {
      tally.count("block_name_unknown");
      continue;
    }
    if (seenBlocks.has(name)) {
      tally.count("block_name_duplicate");
      continue;
    }
    seenBlocks.add(name);
    blocks.push(name);
  }
  const components: WriteDocumentRequestListProposal[] = [];
  const seenComponents = new Set<string>();
  for (const item of arr(raw.components)) {
    const parsed = parseWriteDocumentRequestProposal(item, tally);
    if (!parsed) continue;
    if (seenComponents.has(parsed.name)) {
      tally.count("component_name_duplicate");
      continue;
    }
    seenComponents.add(parsed.name);
    components.push(parsed);
  }
  const kept = retainParagraphIssueIds(sections, issueMenusByHeading ?? new Map());
  return { ok: true, value: { sections: kept, blocks, components }, malformed: tally.counts };
}

function parseWriteDocumentRequestProposal(
  raw: unknown,
  tally: Tally,
): WriteDocumentRequestListProposal | null {
  const proposal = parseWriteDocumentRequestListProposal(raw, tally);
  if (!proposal) return null;
  if (proposal.name !== DOCUMENT_REQUEST_LIST_COMPONENT) {
    tally.count("component_name_unknown");
    return null;
  }
  return proposal;
}

function valuesForFactIds(
  factIds: readonly string[],
  facts: ReadonlyMap<string, WriteFactRecord>,
  relation?: StudyViewValueRelation,
  seen: Set<string> = new Set<string>(),
  spine: readonly SpineElement[] = [],
): StudyViewValue[] {
  const out: StudyViewValue[] = [];
  for (const factId of factIds) {
    if (seen.has(factId)) continue;
    seen.add(factId);
    const fact = facts.get(factId);
    if (!fact) continue;
    out.push({
      factId: fact.id,
      valueAsWritten: displayValueForWrittenText(fact.valueAsWritten, fact.subject, spine),
      sourceRef: { sourceDocumentId: fact.sourceDocumentId, pageNumber: fact.pageNumber, quote: fact.quote },
      ...(relation ? { relation } : {}),
    });
  }
  return out;
}

const NO_ANCHOR_SPINE_SOURCES = new Set<SpineSource>(["TIMELINE", "PARTIES_AND_OBLIGATIONS"]);

function structuralNoteFromStudy(study: CanonicalStudy): string | null {
  const first = study.gaps[0];
  if (!first || !study.spineSource || !NO_ANCHOR_SPINE_SOURCES.has(study.spineSource)) return null;
  if (first.relatedSpineIds.length > 0) return null;
  const statement = first.statement.trim();
  return statement !== "" ? statement : null;
}

function dedupeRows(rows: StudyViewRow[]): StudyViewRow[] {
  const seen = new Set<string>();
  const out: StudyViewRow[] = [];
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    out.push(row);
  }
  return out;
}

function buildDocumentsBlock(study: CanonicalStudy): StudyViewRow[] {
  return dedupeRows(
    study.documents.map((doc) => ({
      id: doc.sourceDocumentId,
      role: doc.classification === "UNRESOLVED" ? "UNRESOLVED" : doc.role,
      typeInPlainWords: doc.typeInPlainWords || null,
      date: doc.date,
      version: doc.version,
      chainPosition: doc.chainPosition,
      values: [],
    })),
  );
}

function buildSpineBlock(study: CanonicalStudy, facts: ReadonlyMap<string, WriteFactRecord>, context: StudyViewContext): StudyViewRow[] {
  const pack = context.pack;
  return dedupeRows(
    study.spine.map((element) => {
      const seen = new Set<string>();
      const annotation = pack && !pack.briefOnly ? spineCheckAnnotation(study, pack, element) : null;
      const status =
        pack && !pack.briefOnly
          ? annotation?.displayVerdict ?? null
          : element.status;
      return {
        id: element.id,
        label: element.label,
        kind: element.kind || null,
        status,
        missing: element.missing,
        ...(annotation && annotation.issueLines.length > 0 ? { issues: annotation.issueLines } : {}),
        values: [
          ...valuesForFactIds(element.supportingFactIds, facts, "supporting", seen, study.spine),
          ...valuesForFactIds(element.contradictingFactIds, facts, "contradicting", seen, study.spine),
          ...valuesForFactIds(element.updatingFactIds, facts, "updating", seen, study.spine),
        ],
      };
    }),
  );
}

function buildConflictsBlock(study: CanonicalStudy, facts: ReadonlyMap<string, WriteFactRecord>): StudyViewRow[] {
  return dedupeRows(
    study.conflicts.map((conflict) => ({
      id: conflict.id,
      statement: conflict.statement,
      values: valuesForFactIds(conflict.factIds, facts, undefined, new Set(), study.spine),
    })),
  );
}

function buildTimelineBlock(study: CanonicalStudy, facts: ReadonlyMap<string, WriteFactRecord>): StudyViewRow[] {
  return study.timeline.map((entry, index) => ({
    id: `T${index + 1}`,
    date: entry.date,
    asWritten: entry.asWritten || null,
    statement: entry.statement,
    values: valuesForFactIds(entry.factIds, facts, undefined, new Set(), study.spine),
  }));
}

function buildOutsideSpineBlock(study: CanonicalStudy, facts: ReadonlyMap<string, WriteFactRecord>): StudyViewRow[] {
  return dedupeRows(
    study.outsideSpine.map((item) => ({
      id: item.id,
      statement: item.statement,
      values: valuesForFactIds(item.factIds, facts, undefined, new Set(), study.spine),
    })),
  );
}

function buildChecklistBlock(study: CanonicalStudy, facts: ReadonlyMap<string, WriteFactRecord>, context: StudyViewContext): StudyViewRow[] {
  if (!context.pack) return [];
  const audience = context.reportAudience ?? "professional";
  return buildChecklistRows(study, context.pack, facts, audience);
}

function buildChainsBlock(study: CanonicalStudy, facts: ReadonlyMap<string, WriteFactRecord>, context: StudyViewContext): StudyViewRow[] {
  if (!context.pack) return [];
  return buildChainBlockRows(study, context.pack, facts).flatMap((chain) =>
    chain.rows.map((row) => ({
      ...row,
      id: `${chain.chainId}:${row.id}`,
      label: `${chain.label} · ${row.label ?? ""}`.trim(),
    })),
  );
}

function buildQuestionsBlock(study: CanonicalStudy, facts: ReadonlyMap<string, WriteFactRecord>, context: StudyViewContext): StudyViewRow[] {
  if (!context.pack) return [];
  const audience = context.reportAudience ?? "professional";
  const rows = buildQuestionRows(study, context.pack, facts, audience);
  return [...capCustomerQuestions(rows, audience)];
}

function buildUnansweredBlock(study: CanonicalStudy, facts: ReadonlyMap<string, WriteFactRecord>, context: StudyViewContext): StudyViewRow[] {
  if (!context.pack || !context.reportAudience) return [];
  return buildUnansweredRows(study, context.pack, context.reportAudience, facts);
}

function buildTermsBlock(study: CanonicalStudy, facts: ReadonlyMap<string, WriteFactRecord>, context: StudyViewContext): StudyViewRow[] {
  if (!context.pack) return [];
  return buildTermsRows(context.pack, [...facts.values()]);
}

function buildAbbreviationsBlock(study: CanonicalStudy, facts: ReadonlyMap<string, WriteFactRecord>, context: StudyViewContext): StudyViewRow[] {
  if (!context.pack) return [];
  return buildAbbreviationRows(context.pack, [...facts.values()], "");
}

function buildGeneralNotesBlock(study: CanonicalStudy, facts: ReadonlyMap<string, WriteFactRecord>, context: StudyViewContext): StudyViewRow[] {
  if (!context.pack) return [];
  return buildGeneralNotesRows(context.pack);
}

const BLOCK_BUILDERS: Record<
  StudyViewBlockName,
  (study: CanonicalStudy, facts: ReadonlyMap<string, WriteFactRecord>, context: StudyViewContext) => StudyViewRow[]
> = {
  documents: (study) => buildDocumentsBlock(study),
  spine_table: (study, facts, context) => buildSpineBlock(study, facts, context),
  conflicts: buildConflictsBlock,
  timeline: buildTimelineBlock,
  outside_spine: buildOutsideSpineBlock,
  checklist: buildChecklistBlock,
  chains: buildChainsBlock,
  questions: buildQuestionsBlock,
  unanswered: buildUnansweredBlock,
  terms: buildTermsBlock,
  general_notes: buildGeneralNotesBlock,
  abbreviations: buildAbbreviationsBlock,
};

function sentenceBasis(
  basis: readonly string[] | undefined,
  labels: ReadonlyMap<string, string>,
): { id: string; label: string }[] | undefined {
  if (!basis || basis.length === 0) return undefined;
  return basis.map((id) => ({ id, label: labels.get(id) ?? id }));
}

function filterSections(
  sections: readonly WriteSection[],
  knownFactIds: ReadonlySet<string>,
  labels: ReadonlyMap<string, string>,
): { sections: StudyViewSection[]; sentencesDropped: number; unknownFactIdsStripped: number } {
  let sentencesDropped = 0;
  let unknownFactIdsStripped = 0;
  const out: StudyViewSection[] = [];
  for (const section of sections) {
    const paragraphs: StudyViewSection["paragraphs"][number][] = [];
    for (const paragraph of section.paragraphs) {
      const sentences: StudyViewSentence[] = [];
      for (const sentence of paragraph.sentences) {
        if (sentence.kind === "framing" && sentence.factIds.length === 0) {
          sentences.push({ text: sentence.text, factIds: [], kind: "framing" });
          continue;
        }
        if (sentence.kind === "general" && sentence.factIds.length === 0) {
          sentences.push({ text: sentence.text, factIds: [], kind: "general" });
          continue;
        }
        if (sentence.kind === "judgment") {
          const kept = sentence.factIds.filter((id) => knownFactIds.has(id));
          unknownFactIdsStripped += sentence.factIds.length - kept.length;
          if (kept.length === 0) {
            sentencesDropped += 1;
            continue;
          }
          const basis = sentenceBasis(sentence.basis, labels);
          sentences.push({ text: sentence.text, factIds: kept, kind: "judgment", ...(basis ? { basis } : {}) });
          continue;
        }
        if (sentence.factIds.length === 0) {
          sentencesDropped += 1;
          continue;
        }
        const kept = sentence.factIds.filter((id) => knownFactIds.has(id));
        unknownFactIdsStripped += sentence.factIds.length - kept.length;
        if (kept.length === 0) {
          sentencesDropped += 1;
          continue;
        }
        sentences.push({ text: sentence.text, factIds: kept });
      }
      if (sentences.length > 0) paragraphs.push({ sentences });
    }
    if (paragraphs.length > 0) out.push({ heading: section.heading, paragraphs });
  }
  return { sections: out, sentencesDropped, unknownFactIdsStripped };
}

/** The model's block order first, then every block it left out: the view always carries the whole study. */
function resolveBlockOrder(requested: readonly StudyViewBlockName[]): StudyViewBlockName[] {
  const requestedSet = new Set(requested);
  return [...requested, ...DEFAULT_STUDY_VIEW_BLOCK_ORDER.filter((name) => !requestedSet.has(name))];
}

export function packNameSources(pack: Pack): string[] {
  const sources: string[] = [];
  for (const term of pack.terms) sources.push(term.term);
  for (const check of pack.checks) {
    sources.push(check.check, check.group);
  }
  for (const report of [pack.customerReport, pack.professionalReport]) {
    if (!report) continue;
    sources.push(report.title);
    for (const section of report.sections) sources.push(section.heading);
  }
  return sources;
}

function labelsFor(pack: Pack | undefined): Map<string, string> {
  const labels = new Map<string, string>();
  for (const row of pack?.definitionLabels ?? []) {
    if (row.id !== "" && row.label !== "") labels.set(row.id, row.label);
  }
  return labels;
}

function presentText(value: string | null | undefined, labels: ReadonlyMap<string, string>): string | null | undefined {
  return typeof value === "string" ? readerFacingText(value, labels) : value;
}

function presentSentence(sentence: StudyViewSentence, labels: ReadonlyMap<string, string>): StudyViewSentence {
  const text = readerFacingText(sentence.text, labels);
  const basis = sentence.basis?.map((item) => {
    const label = readerFacingText(item.label, labels);
    return label === item.label ? item : { ...item, label };
  });
  if (text === sentence.text && (basis === undefined || basis.every((item, index) => item === sentence.basis?.[index]))) return sentence;
  return { ...sentence, text, ...(basis ? { basis } : {}) };
}

function presentParagraphs(
  paragraphs: StudyViewSection["paragraphs"],
  labels: ReadonlyMap<string, string>,
): StudyViewSection["paragraphs"] {
  return paragraphs.map((paragraph) => ({
    ...paragraph,
    sentences: paragraph.sentences.map((sentence) => presentSentence(sentence, labels)),
  }));
}

function presentRow(row: StudyViewRow, labels: ReadonlyMap<string, string>): StudyViewRow {
  const label = presentText(row.label, labels);
  const statement = presentText(row.statement, labels);
  const kind = presentText(row.kind, labels);
  const asWritten = presentText(row.asWritten, labels);
  const typeInPlainWords = presentText(row.typeInPlainWords, labels);
  const authority = presentText(row.authority, labels);
  const missing = row.missing?.map((item) => readerFacingText(item, labels));
  const issues = row.issues?.map((item) => readerFacingText(item, labels));
  const values = row.values.map((value) => {
    const valueAsWritten = readerFacingText(value.valueAsWritten, labels);
    return valueAsWritten === value.valueAsWritten ? value : { ...value, valueAsWritten };
  });
  const missingSame = missing === undefined || missing.every((item, index) => item === row.missing?.[index]);
  const issuesSame = issues === undefined || issues.every((item, index) => item === row.issues?.[index]);
  if (
    label === row.label &&
    statement === row.statement &&
    kind === row.kind &&
    asWritten === row.asWritten &&
    typeInPlainWords === row.typeInPlainWords &&
    authority === row.authority &&
    missingSame &&
    issuesSame &&
    values.every((value, index) => value === row.values[index])
  ) {
    return row;
  }
  return { ...row, label, statement, kind, asWritten, typeInPlainWords, authority, ...(missing ? { missing } : {}), ...(issues ? { issues } : {}), values };
}

function presentItem(item: DocumentRequestItem, labels: ReadonlyMap<string, string>): DocumentRequestItem {
  const title = readerFacingText(item.title, labels);
  const why = readerFacingText(item.why, labels);
  const nameLine = typeof item.nameLine === "string" ? readerFacingText(item.nameLine, labels) : item.nameLine;
  const when = typeof item.when === "string" ? readerFacingText(item.when, labels) : item.when;
  const holder = readerFacingText(item.holder, labels);
  const writtenWhy = item.customerRequest?.why;
  const nextWhy = typeof writtenWhy === "string" ? readerFacingText(writtenWhy, labels) : writtenWhy;
  const customerRequest = item.customerRequest && nextWhy !== writtenWhy ? { ...item.customerRequest, why: nextWhy } : item.customerRequest;
  if (
    title === item.title &&
    why === item.why &&
    nameLine === item.nameLine &&
    when === item.when &&
    holder === item.holder &&
    customerRequest === item.customerRequest
  ) {
    return item;
  }
  return { ...item, title, why, holder, ...(nameLine !== undefined ? { nameLine } : {}), ...(when !== undefined ? { when } : {}), ...(customerRequest ? { customerRequest } : {}) };
}

function presentComponent(component: StudyViewComponent, labels: ReadonlyMap<string, string>): StudyViewComponent {
  const intro = component.intro ? presentSentence(component.intro, labels) : undefined;
  const items = component.items.map((item) => presentItem(item, labels));
  const legacyLines = component.legacyLines?.map((line) => {
    const text = readerFacingText(line.text, labels);
    return text === line.text ? line : { ...line, text };
  });
  const intakePrompts = component.intakePrompts?.map((prompt) => {
    const text = readerFacingText(prompt.text, labels);
    return text === prompt.text ? prompt : { ...prompt, text };
  });
  const otherUsefulRecords = component.otherUsefulRecords?.map((record) => {
    const label = readerFacingText(record.label, labels);
    const plainLabel = readerFacingText(record.plainLabel, labels);
    return label === record.label && plainLabel === record.plainLabel ? record : { ...record, label, plainLabel };
  });
  return {
    ...component,
    ...(intro ? { intro } : {}),
    items,
    ...(legacyLines ? { legacyLines } : {}),
    ...(intakePrompts ? { intakePrompts } : {}),
    ...(otherUsefulRecords ? { otherUsefulRecords } : {}),
  };
}

function presentStudyView(view: StudyView, labels: ReadonlyMap<string, string>): StudyView {
  return {
    ...view,
    sections: view.sections.map((section) => ({ ...section, heading: readerFacingText(section.heading, labels), paragraphs: presentParagraphs(section.paragraphs, labels) })),
    blocks: view.blocks.map((block) => ({ ...block, rows: block.rows.map((row) => presentRow(row, labels)) })),
    components: view.components.map((component) => presentComponent(component, labels)),
    ...(typeof view.structuralNote === "string" ? { structuralNote: readerFacingText(view.structuralNote, labels) } : {}),
    ...(typeof view.intent === "string" ? { intent: readerFacingText(view.intent, labels) } : {}),
    ...(typeof view.writtenFor === "string" ? { writtenFor: readerFacingText(view.writtenFor, labels) } : {}),
    ...(view.personaCoverageCard
      ? {
          personaCoverageCard: view.personaCoverageCard.map((row) => ({
            ...row,
            questionText: readerFacingText(row.questionText, labels),
            missing: readerFacingText(row.missing, labels),
            values: row.values.map((value) => {
              const valueAsWritten = readerFacingText(value.valueAsWritten, labels);
              return valueAsWritten === value.valueAsWritten ? value : { ...value, valueAsWritten };
            }),
          })),
        }
      : {}),
    ...(view.packSections
      ? {
          packSections: view.packSections.map((section) => ({
            ...section,
            heading: readerFacingText(section.heading, labels),
            paragraphs: presentParagraphs(section.paragraphs, labels),
            blocks: section.blocks.map((block) =>
              block.name === "gaps" ? block : { ...block, rows: block.rows.map((row) => presentRow(row, labels)) },
            ),
            ...(section.documentRequestList ? { documentRequestList: presentComponent(section.documentRequestList, labels) } : {}),
          })),
        }
      : {}),
    ...(view.documentRequestObservations
      ? {
          documentRequestObservations: view.documentRequestObservations.map((row) => ({
            ...row,
            text: readerFacingText(row.text, labels),
          })),
        }
      : {}),
  };
}

/**
 * Merges verified canonical study data with the write model's narrative. Drops uncited sentences,
 * builds every block from canonical ids, and ignores unknown block names from the parse step.
 */
export function buildStudyView(
  canonicalStudy: CanonicalStudy,
  writeOutput: WriteOutput,
  facts: readonly WriteFactRecord[],
  parseMalformed: Record<string, number> = {},
  context: StudyViewContext = {},
): { view: StudyView; drops: StudyViewDrops } {
  const factMap = new Map(facts.map((fact) => [fact.id, fact]));
  const knownFactIds = new Set(factMap.keys());
  const basisLabels = new Map((context.pack?.basisLabels ?? []).map((row) => [row.id, row.label]));
  const { sections, sentencesDropped, unknownFactIdsStripped } = filterSections(writeOutput.sections, knownFactIds, basisLabels);
  const order = resolveBlockOrder(writeOutput.blocks);
  const unknownBlockNamesIgnored =
    (parseMalformed.block_name_unknown ?? 0) + (parseMalformed.block_name_deprecated ?? 0);
  const packAudience = context.reportAudience;
  const referencedDocuments = context.referencedDocuments ?? [];
  const reconciled =
    context.pack && !context.pack.briefOnly
      ? reconcilePackDocumentGaps(canonicalStudy, context.pack)
      : { study: canonicalStudy, intakePrompts: [] as import("./document-request-list-contracts").DocumentIntakePrompt[] };
  const studyForBlocks = reconciled.study;
  const blocks: StudyViewBlock[] = order.map((name) => {
    const rows = BLOCK_BUILDERS[name](studyForBlocks, factMap, context);
    const sanitized =
      packAudience === "customer" && context.pack
        ? redactCustomerPackBlockRows(name, rows, context.pack)
        : rows;
    return { name, rows: sanitized };
  });
  const anchorIssuer = context.anchorIssuer?.trim() || null;
  const namedGaps =
    context.pack && (packAudience === "customer" || packAudience === "professional")
      ? customerDocumentRequestGaps(canonicalStudy, context.pack, anchorIssuer, packAudience)
      : null;
  const requestStudy = namedGaps
    ? {
        ...canonicalStudy,
        gaps: [
          ...canonicalStudy.gaps.filter((gap) => gap.kind === "OBSERVATION" || gap.kind === "FUTURE_RECORD"),
          ...namedGaps,
        ],
      }
    : reconciled.study;
  const otherUsefulRecords =
    context.pack && packAudience === "professional"
      ? otherUsefulPackRecords(
          canonicalStudy,
          context.pack,
          new Set(namedGaps?.map((gap) => gap.title.trim().toLowerCase()) ?? []),
        )
      : [];
  const requestData: DocumentRequestListData = {
    ...buildDocumentRequestListData(requestStudy, referencedDocuments),
    ...(namedGaps ? {} : reconciled.intakePrompts.length > 0 ? { intakePrompts: reconciled.intakePrompts } : {}),
  };
  const structuralNote = structuralNoteFromStudy(studyForBlocks);
  const components: StudyViewComponent[] = [];
  let invalidWriteComponentsDropped = 0;
  let extraUnknownFactIds = 0;
  const writeComponents = writeOutput.components ?? [];
  const wantsList =
    writeComponents.some((component) => component.name === DOCUMENT_REQUEST_LIST_COMPONENT) || writeComponents.length === 0;
  const writeFallback =
    (parseMalformed.component_items_forbidden ?? 0) > 0 ||
    (parseMalformed.component_actions_forbidden ?? 0) > 0 ||
    (parseMalformed.component_field_forbidden ?? 0) > 0;
  const requestItems = requestData.items;
  const requestItemsNamed =
    context.pack && (packAudience === "customer" || packAudience === "professional")
      ? requestItems.map((item) => {
          const row = findPackRowForModelGap(
            {
              id: item.id,
              statement: item.title,
              relatedSpineIds: [],
              kind: item.kind,
              title: item.title,
              why: item.why,
              holder: item.holder,
              holderType: item.holderType,
              when: item.when ?? null,
              basisType: null,
              relatedFactIds: [],
            },
            context.pack!,
          );
          const lines = documentRequestCardLines(row, packAudience, item.title);
          const packOrder = row ? context.pack!.documentsUsuallyNeeded.indexOf(row) : -1;
          const customerWhy = row?.customerRequest?.why?.trim() ?? "";
          return {
            ...item,
            title: lines.title,
            ...(lines.nameLine ? { nameLine: lines.nameLine } : {}),
            ...(row?.customerRequest ? { customerRequest: row.customerRequest } : {}),
            ...(packOrder >= 0 ? { packOrder } : {}),
            ...(packAudience === "customer" ? { why: customerWhy } : {}),
          };
        })
      : requestItems;

  if (wantsList && (requestItemsNamed.length > 0 || requestData.legacyLines.length > 0 || otherUsefulRecords.length > 0)) {
    const proposal = writeComponents.find((component) => component.name === DOCUMENT_REQUEST_LIST_COMPONENT);
    let intro: StudyViewSentence | undefined;
    if (proposal?.intro && !writeFallback) {
      const kept = proposal.intro.factIds.filter((id) => knownFactIds.has(id));
      extraUnknownFactIds += proposal.intro.factIds.length - kept.length;
      if (kept.length > 0) intro = { text: proposal.intro.text, factIds: kept };
      else invalidWriteComponentsDropped += 1;
    }
    if (writeFallback) invalidWriteComponentsDropped += 1;
    components.push({
      name: DOCUMENT_REQUEST_LIST_COMPONENT,
      items: requestItemsNamed,
      courtRecordCount: requestData.courtRecordCount,
      ...(intro ? { intro } : {}),
      ...(writeFallback ? { fallback: true } : {}),
      ...(requestData.legacyLines.length > 0 ? { legacyLines: requestData.legacyLines, legacyHint: true } : {}),
      ...(requestData.intakePrompts && requestData.intakePrompts.length > 0 ? { intakePrompts: requestData.intakePrompts } : {}),
      ...(otherUsefulRecords.length > 0 ? { otherUsefulRecords } : {}),
    });
  }

  const intent = context.intent?.trim() ?? "";
  const observations =
    requestData.observations.length > 0 ? requestData.observations : undefined;
  const edition = notedPackEdition(canonicalStudy.questionOrder);
  const packMeta = context.pack ? { ...packStudyViewMeta(context.pack), ...(edition ? { packEdition: edition } : {}) } : undefined;
  const personaCoverageCard = context.pack
    ? buildPersonaCoverageCard(studyForBlocks, context.pack, factMap)
    : undefined;
  const writtenFor =
    context.reportAudience && context.pack
      ? context.pack.personas.find((p) => p.audience === context.reportAudience)?.who
      : undefined;

  let packSections: StudyViewPackSection[] | undefined;
  let packSectionsOmitted: number | undefined;
  let packBlocksSkippedNotBuilt: number | undefined;
  let packBlocksUnknown: number | undefined;
  let documentRequestSentencesDropped: number | undefined;
  if (context.pack && !context.pack.briefOnly && context.reportAudience) {
    const prebuilt = new Map(blocks.map((block) => [block.name, block.rows] as const));
    const firstName = primarySubjectFirstName(studyForBlocks, facts, packNameSources(context.pack));
    const assembled = assemblePackReportSections({
      pack: context.pack,
      audience: context.reportAudience,
      study: studyForBlocks,
      facts,
      writeSections: writeOutput.sections,
      prebuilt,
      context,
      documentRequestList: components.find((component) => component.name === DOCUMENT_REQUEST_LIST_COMPONENT),
      firstName,
    });
    packSections = assembled.sections;
    packSectionsOmitted = assembled.drops.packSectionsOmitted;
    packBlocksSkippedNotBuilt = assembled.drops.packBlocksSkippedNotBuilt;
    packBlocksUnknown = assembled.drops.packBlocksUnknown;
    if (assembled.drops.documentRequestSentencesDropped > 0) {
      documentRequestSentencesDropped = assembled.drops.documentRequestSentencesDropped;
    }
  }

  const view = presentStudyView(
    {
      schema: STUDY_VIEW_SCHEMA,
      sections,
      blocks,
      components,
      ...(observations ? { documentRequestObservations: observations } : {}),
      ...(structuralNote ? { structuralNote } : {}),
      ...(intent !== "" ? { intent } : {}),
      spineSource: studyForBlocks.spineSource,
      ...(packMeta ? { packMeta } : {}),
      ...(personaCoverageCard && personaCoverageCard.length > 0 ? { personaCoverageCard } : {}),
      ...(writtenFor ? { writtenFor } : {}),
      ...(packSections && packSections.length > 0 ? { packSections } : {}),
      ...(context.pack ? { glossary: packGlossary(context.pack) } : {}),
    },
    labelsFor(context.pack),
  );

  return {
    view,
    drops: {
      sentencesDropped,
      unknownBlockNamesIgnored,
      unknownFactIdsStripped: unknownFactIdsStripped + extraUnknownFactIds,
      invalidWriteComponentsDropped,
      ...(packSectionsOmitted !== undefined ? { packSectionsOmitted } : {}),
      ...(packBlocksSkippedNotBuilt !== undefined ? { packBlocksSkippedNotBuilt } : {}),
      ...(packBlocksUnknown !== undefined ? { packBlocksUnknown } : {}),
      ...(documentRequestSentencesDropped !== undefined ? { documentRequestSentencesDropped } : {}),
    },
  };
}

/** Builds the citation index for a built view. Only facts the view actually cites are included. */
export function buildStudyViewSources(
  view: StudyView,
  facts: readonly WriteFactRecord[],
  fileNames: ReadonlyMap<string, string>,
): StudyViewSources {
  const factMap = new Map(facts.map((fact) => [fact.id, fact]));
  const cited: Record<string, StudyViewSourceRef> = {};
  const documentIds = new Set<string>();
  const cite = (factId: string) => {
    const fact = factMap.get(factId);
    if (!fact || cited[factId]) return;
    cited[factId] = { sourceDocumentId: fact.sourceDocumentId, pageNumber: fact.pageNumber, quote: fact.quote };
    documentIds.add(fact.sourceDocumentId);
  };
  for (const section of view.sections) {
    for (const paragraph of section.paragraphs) {
      for (const sentence of paragraph.sentences) sentence.factIds.forEach(cite);
    }
  }
  for (const block of view.blocks) {
    for (const row of block.rows) {
      row.values.forEach((value) => cite(value.factId));
      row.referencedBy?.forEach((ref) => documentIds.add(ref.sourceDocumentId));
      if (block.name === "documents") documentIds.add(row.id);
    }
  }
  for (const component of view.components ?? []) {
    component.intro?.factIds.forEach(cite);
    if (component.name === DOCUMENT_REQUEST_LIST_COMPONENT) {
      for (const item of component.items) {
        if (item.basis.type === "MENTIONED") {
          item.basis.sourceRefs.forEach((ref) => documentIds.add(ref.sourceDocumentId));
        }
      }
    }
  }
  const typeInPlainWordsByDoc = new Map<string, string>();
  const collectType = (sourceDocumentId: string, typeInPlainWords: string | null | undefined) => {
    const text = typeInPlainWords?.trim() ?? "";
    if (text !== "") typeInPlainWordsByDoc.set(sourceDocumentId.toLowerCase(), text);
  };
  for (const block of view.blocks) {
    if (block.name !== "documents") continue;
    for (const row of block.rows) collectType(row.id, row.typeInPlainWords);
  }
  if (view.packSections) {
    for (const section of view.packSections) {
      for (const block of section.blocks) {
        if (block.name !== "documents") continue;
        for (const row of block.rows) collectType(row.id, row.typeInPlainWords);
      }
      for (const paragraph of section.paragraphs) {
        for (const sentence of paragraph.sentences) sentence.factIds.forEach(cite);
      }
      for (const block of section.blocks) {
        for (const row of block.rows) row.values.forEach((value) => cite(value.factId));
      }
      const gapsList = section.documentRequestList;
      if (gapsList) {
        for (const item of gapsList.items) {
          if (item.basis.type === "MENTIONED") {
            item.basis.sourceRefs.forEach((ref) => documentIds.add(ref.sourceDocumentId));
          }
        }
      }
    }
  }
  const documents: Record<string, { fileName: string; typeInPlainWords?: string | null }> = {};
  const fileNameFor = (id: string) => fileNames.get(id.toLowerCase()) ?? fileNames.get(id) ?? "";
  for (const id of documentIds) {
    const key = id.toLowerCase();
    const typeInPlainWords = typeInPlainWordsByDoc.get(key) ?? null;
    const fallbackName = fileNameFor(id) || id;
    documents[id] = {
      fileName: fallbackName,
      ...(typeInPlainWords ? { fileName: typeInPlainWords, typeInPlainWords } : {}),
    };
  }
  return { documents, facts: cited };
}

export function isStudyView(value: unknown): value is StudyView {
  return (
    isRecord(value) &&
    value.schema === STUDY_VIEW_SCHEMA &&
    Array.isArray(value.sections) &&
    Array.isArray(value.blocks) &&
    (value.components === undefined || Array.isArray(value.components))
  );
}

/** Lenient read of a stored citation index; malformed entries are skipped, never invented. */
export function normalizeStudyViewSources(raw: unknown): StudyViewSources {
  const documents: Record<string, { fileName: string }> = {};
  const facts: Record<string, StudyViewSourceRef> = {};
  if (!isRecord(raw)) return { documents, facts };
  if (isRecord(raw.documents)) {
    for (const [id, entry] of Object.entries(raw.documents)) {
      if (isRecord(entry) && typeof entry.fileName === "string") {
        const typeInPlainWords = typeof entry.typeInPlainWords === "string" ? entry.typeInPlainWords : null;
        documents[id] = { fileName: entry.fileName, ...(typeInPlainWords ? { typeInPlainWords } : {}) };
      }
    }
  }
  if (isRecord(raw.facts)) {
    for (const [id, entry] of Object.entries(raw.facts)) {
      if (
        isRecord(entry) &&
        typeof entry.sourceDocumentId === "string" &&
        typeof entry.pageNumber === "number" &&
        Number.isInteger(entry.pageNumber) &&
        entry.pageNumber > 0 &&
        typeof entry.quote === "string"
      ) {
        facts[id] = { sourceDocumentId: entry.sourceDocumentId, pageNumber: entry.pageNumber, quote: entry.quote };
      }
    }
  }
  return { documents, facts };
}
