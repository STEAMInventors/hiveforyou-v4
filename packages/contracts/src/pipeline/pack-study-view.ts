import type { CanonicalStudy } from "./canonical-study-contracts";
import type { Pack, PackAudience, PackCheck, PackStandingQuestion } from "./pack-contracts";
import { capCustomerQuestions, formatIsoDatesAsWords, PROFESSIONAL_QUESTION_CAP, stripCustomerCheckAuthority } from "./pack-write";
import { cutAtSentenceBoundary } from "./reading-grade";
import type { PersonaCoverageItem } from "./pack-canonicalize";
import type { StudyViewRow, StudyViewSourceRef, StudyViewValue, WriteFactRecord } from "./study-view-contracts";

export const PACK_STUDY_BLOCKS = [
  "checklist",
  "chains",
  "questions",
  "unanswered",
  "terms",
  "general_notes",
  "abbreviations",
] as const;
export type PackStudyBlockName = (typeof PACK_STUDY_BLOCKS)[number];

export type PersonaCoverageCardRow = {
  readonly audience: PackAudience;
  readonly questionId: string;
  readonly questionText: string;
  readonly status: string;
  readonly missing: string;
  readonly values: readonly StudyViewValue[];
};

/** One pack word the report can explain. Abbreviations carry the spelled-out form. */
export type StudyViewGlossaryEntry = {
  readonly label: string;
  readonly meaning: string;
  readonly abbreviation?: string;
  readonly expansion?: string;
  readonly alsoWritten: readonly string[];
  readonly match: "word" | "expansion";
};

export function packGlossary(pack: Pack): StudyViewGlossaryEntry[] {
  const entries: StudyViewGlossaryEntry[] = [];
  for (const row of pack.abbreviations) {
    entries.push({
      label: row.short,
      meaning: row.meaning,
      abbreviation: row.short,
      expansion: row.expansion,
      alsoWritten: row.alsoWritten,
      match: row.match,
    });
  }
  for (const row of pack.terms) {
    entries.push({
      label: row.term,
      meaning: row.plainMeaning,
      alsoWritten: row.alsoWritten ?? [],
      match: "word",
    });
  }
  return entries;
}

export type PackStudyViewMeta = {
  readonly packTitle: string;
  readonly packVersion: number;
  readonly verified: string;
  readonly personaWho: Partial<Record<PackAudience, string>>;
  /** Edition from the canonical study's `pack-version:` note. Absent when that note was not stored. */
  readonly packEdition?: string;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function citedValueText(value: string, _subject: string): string {
  const text = value.trim();
  if (/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(text)) return text;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!iso) return value;
  const month = Number(iso[2]);
  const day = Number(iso[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return value;
  return `${MONTHS[month - 1]} ${day}, ${iso[1]}`;
}

function valuesForFactIds(
  factIds: readonly string[],
  facts: ReadonlyMap<string, WriteFactRecord>,
  display = false,
): StudyViewValue[] {
  const out: StudyViewValue[] = [];
  for (const factId of factIds) {
    const fact = facts.get(factId);
    if (!fact) continue;
    out.push({
      factId: fact.id,
      valueAsWritten: display ? citedValueText(fact.valueAsWritten, fact.subject) : fact.valueAsWritten,
      sourceRef: { sourceDocumentId: fact.sourceDocumentId, pageNumber: fact.pageNumber, quote: fact.quote },
    });
  }
  return out;
}

function checkById(pack: Pack): Map<string, PackCheck> {
  return new Map(pack.checks.map((check) => [check.id, check]));
}

function factIdsForCheck(study: CanonicalStudy, checkId: string): string[] {
  const item = study.checklist?.find((row) => row.checkId === checkId);
  return item?.factIds ?? [];
}

export function buildChecklistRows(
  study: CanonicalStudy,
  pack: Pack,
  facts: ReadonlyMap<string, WriteFactRecord>,
  audience: PackAudience = "professional",
): StudyViewRow[] {
  const checks = checkById(pack);
  const items = study.checklist ?? [];
  const professional = audience === "professional";
  const visible = professional ? items.filter((item) => item.verdict !== "NOT_APPLICABLE") : items;
  const sortKey = (verdict: string) => (verdict === "SHOWN" ? 1 : 0);
  const sorted = [...visible].sort((a, b) => sortKey(a.verdict) - sortKey(b.verdict));
  const rows = sorted.map((item, index) => {
    const def = checks.get(item.checkId);
    const showIds = professional;
    return {
      id: showIds ? item.checkId : `check-${index + 1}`,
      label: professional ? (def?.check ?? item.checkId) : (def?.group ?? null),
      statement: professional ? (item.note || null) : (def?.check ?? item.checkId),
      status: item.verdict,
      kind: professional ? null : item.note || null,
      values: valuesForFactIds(item.factIds, facts, professional),
      authority: professional && def?.authority ? def.authority : null,
    };
  });
  if (!professional) return rows;
  const skipped = items.filter((item) => item.verdict === "NOT_APPLICABLE");
  if (skipped.length === 0) return rows;
  const labels = skipped.map((item) => checks.get(item.checkId)?.check ?? item.checkId);
  return [
    ...rows,
    {
      id: "not-applicable",
      label: skipped.length === 1 ? "1 check does not apply to this case" : `${skipped.length} checks do not apply to this case`,
      statement: labels.join("\n"),
      kind: "not-applicable-group",
      status: null,
      values: [],
      authority: null,
    },
  ];
}

function missingLinkLabel(pack: Pack, chainId: string, linkIndex: number): string {
  const def = pack.chains.find((chain) => chain.id === chainId);
  const label = def?.links[linkIndex]?.trim();
  return label && label !== "" ? label : "the next step";
}

export function buildChainBlockRows(
  study: CanonicalStudy,
  pack: Pack,
  facts: ReadonlyMap<string, WriteFactRecord>,
): { chainId: string; label: string; rows: StudyViewRow[] }[] {
  const labels = new Map(pack.chains.map((chain) => [chain.id, chain.label]));
  return (study.chains ?? []).map((chain) => ({
    chainId: chain.chainId,
    label: labels.get(chain.chainId) ?? chain.chainId,
    rows: chain.rows.map((row, index) => {
      let missingIndex = -1;
      let unresolvedIndex = -1;
      row.links.forEach((link, linkIndex) => {
        if (missingIndex < 0 && "missing" in link && link.missing) missingIndex = linkIndex;
        if (unresolvedIndex < 0 && ("unresolved" in link && link.unresolved || ("factIds" in link && link.factIds.length === 0))) {
          unresolvedIndex = linkIndex;
        }
      });
      const hasMissing = missingIndex >= 0;
      const hasUnresolved = unresolvedIndex >= 0;
      const gapIndex = hasMissing ? missingIndex : hasUnresolved ? unresolvedIndex : -1;
      const linkName = gapIndex >= 0 ? missingLinkLabel(pack, chain.chainId, gapIndex) : "";
      const start = row.label.trim() || "This item";
      const statement = linkName !== "" ? `${start} · missing: ${linkName}` : `${start} · complete`;
      return {
        id: `${chain.chainId}-R${index + 1}`,
        label: row.label,
        statement,
        kind: linkName !== "" ? "worth-asking" : "matches",
        missing: linkName !== "" ? [linkName] : [],
        values: row.links.flatMap((link) => ("factIds" in link ? valuesForFactIds(link.factIds, facts) : [])),
      };
    }),
  }));
}

function standingQuestionById(pack: Pack): Map<string, PackStandingQuestion> {
  return new Map(pack.standingQuestions.map((item) => [item.id, item]));
}

function standingQuestionAudienceMatches(def: PackStandingQuestion, audience: PackAudience): boolean {
  const raw = def.audience.trim().toLowerCase();
  return raw === "all" || raw === audience;
}

function factIdsForStandingQuestion(study: CanonicalStudy, id: string): string[] {
  return study.standingQuestions?.find((row) => row.id === id)?.factIds ?? [];
}

const QUESTION_VERDICTS = new Set(["NOT_SHOWN", "PARTLY_SHOWN", "CONFLICT"]);

function checklistVerdict(study: CanonicalStudy, checkId: string): string | null {
  return study.checklist?.find((row) => row.checkId === checkId)?.verdict ?? null;
}

export function buildQuestionRows(
  study: CanonicalStudy,
  pack: Pack,
  facts: ReadonlyMap<string, WriteFactRecord>,
  audience: PackAudience = "professional",
  options?: { cap?: boolean },
): StudyViewRow[] {
  const checks = checkById(pack);
  const standing = standingQuestionById(pack);
  const professionalOrder = study.professionalQuestionOrder ?? [];
  const order = audience === "professional" && professionalOrder.length > 0 ? professionalOrder : (study.questionOrder ?? []);
  const seenText = new Set<string>();
  const rows: StudyViewRow[] = [];
  let ordinal = 0;
  for (const questionId of order) {
    const checkDef = checks.get(questionId);
    const standingDef = standing.get(questionId);
    if (checkDef && (audience === "professional" || checkDef.question)) {
      const verdict = checklistVerdict(study, questionId);
      if (verdict === "SHOWN" || verdict === "NOT_APPLICABLE") continue;
      if (verdict != null && !QUESTION_VERDICTS.has(verdict)) continue;
      const text = (audience === "professional" ? checkDef.check : checkDef.question ?? "").trim();
      const key = text.toLowerCase();
      if (text === "" || seenText.has(key)) continue;
      seenText.add(key);
      ordinal += 1;
      rows.push({
        id: audience === "professional" ? questionId : `q-${ordinal}`,
        statement: text,
        values: valuesForFactIds(factIdsForCheck(study, questionId), facts),
      });
      continue;
    }
    if (standingDef && standingQuestionAudienceMatches(standingDef, audience)) {
      const applies = study.standingQuestions?.find((row) => row.id === questionId)?.applies === true;
      if (!applies) continue;
      const text = standingDef.question.trim();
      const key = text.toLowerCase();
      if (text === "" || seenText.has(key)) continue;
      seenText.add(key);
      ordinal += 1;
      rows.push({
        id: audience === "professional" ? questionId : `q-${ordinal}`,
        statement: text,
        values: valuesForFactIds(factIdsForStandingQuestion(study, questionId), facts),
      });
    }
  }
  if (options?.cap === false) return rows;
  return [...capCustomerQuestions(rows, audience)];
}

function stripCustomerRowText(text: string, authorityStrings: readonly string[]): string {
  let next = text.replace(/\b(?:check|question):[A-Za-z0-9:_-]+\b/gi, " ");
  next = stripCustomerCheckAuthority(next);
  for (const authority of authorityStrings) {
    if (authority !== "" && next.includes(authority)) next = next.replace(authority, " ");
  }
  return formatIsoDatesAsWords(
    next
      .replace(/\b(?:PARTLY_SHOWN|NOT_SHOWN|NOT_APPLICABLE|NOT_ASSESSED|NOT_ANSWERABLE|CONFLICT|SHOWN|ANSWERABLE|PARTLY)\b/g, " ")
      .replace(/\b(?:check|question):[A-Za-z0-9:_-]+\b/gi, " ")
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([,.;:])/g, "$1")
      .trim(),
  );
}

function escapeForMatch(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Letters and digits are word characters, so "OT" does not match "NOTE" and "504" does not match "15040". */
function boundedPattern(text: string, flags: string): RegExp {
  const parts = text.trim().split(/\s+/).map(escapeForMatch);
  return new RegExp(`(?<![A-Za-z0-9])${parts.join("\\s+")}(?![A-Za-z0-9])`, flags);
}

function abbreviationHaystack(facts: readonly WriteFactRecord[], narrativeText: string): string {
  const parts: string[] = [];
  for (const fact of facts) parts.push(fact.quote, fact.valueAsWritten);
  const narrative = narrativeText.trim();
  if (narrative !== "") parts.push(narrative);
  return parts.join("\n");
}

/**
 * Short forms that actually appear in the file or the written report.
 * Definitions come only from the pack. No matches means no rows.
 */
export function buildAbbreviationRows(
  pack: Pack,
  facts: readonly WriteFactRecord[],
  narrativeText: string,
): StudyViewRow[] {
  const haystack = abbreviationHaystack(facts, narrativeText);
  const matched = pack.abbreviations.filter((entry) => {
    const expansion = entry.expansion.trim();
    const expansionHit = expansion !== "" && boundedPattern(expansion, "i").test(haystack);
    const short = entry.short.trim();
    // Two-letter forms such as ID and AT stay on the spelled-out phrase. A longer short form
    // is listed when the papers use it, even if the glossary only links the spelled-out phrase.
    const shortHit = short.length >= 3 && boundedPattern(short, "").test(haystack);
    if (entry.match === "expansion") return expansionHit || shortHit;
    const forms = [short, ...entry.alsoWritten].map((form) => form.trim()).filter((form) => form !== "");
    return forms.some((form) => boundedPattern(form, "").test(haystack)) || expansionHit;
  });
  matched.sort((a, b) => a.short.localeCompare(b.short, "en", { numeric: true, sensitivity: "base" }));
  return matched.map((entry) => ({
    id: `abbr-${entry.short}`,
    label: entry.short,
    statement: entry.meaning,
    values: [
      {
        factId: "",
        valueAsWritten: entry.expansion,
        sourceRef: { sourceDocumentId: "", pageNumber: 0, quote: "" },
      },
    ],
  }));
}

/** An abbreviations-only section stays off the writer payload when nothing in the file matches. */
export function omitUnmatchedAbbreviationSections<T extends { readonly sections: readonly { readonly blocks: readonly { readonly name: string }[] }[] }>(
  report: T | null,
  pack: Pack,
  facts: readonly WriteFactRecord[],
): T | null {
  if (!report) return null;
  if (buildAbbreviationRows(pack, facts, "").length > 0) return report;
  return {
    ...report,
    sections: report.sections.filter(
      (section) =>
        section.blocks.length === 0 ||
        section.blocks.some((block) => block.name.trim().toLowerCase() !== "abbreviations"),
    ),
  };
}

/** Strip pack check ids, verdict tokens, and authority strings from customer-facing block rows. */
export function redactCustomerPackBlockRows(
  blockName: string,
  rows: readonly StudyViewRow[],
  pack: Pack,
): StudyViewRow[] {
  if (blockName === "abbreviations") return [...rows];
  const authorityStrings = pack.checks.map((check) => check.authority).filter((text) => text.trim() !== "");
  const out: StudyViewRow[] = [];
  for (const row of rows) {
    const statementSource = blockName === "spine_table" ? (row.label ?? row.statement ?? "") : (row.statement ?? "");
    const labelSource = blockName === "spine_table" ? "" : (row.label ?? "");
    let statement = stripCustomerRowText(statementSource, authorityStrings);
    let label = stripCustomerRowText(labelSource, authorityStrings);
    let kind = stripCustomerRowText(row.kind ?? "", authorityStrings);
    if (blockName === "terms" && label !== "" && statement !== "") {
      statement = `${label} - ${statement}`;
      label = "";
    }
    if (blockName === "unanswered") {
      const question = statement || label;
      if (question === "" && kind === "") continue;
      out.push({
        ...row,
        id: `row-${out.length + 1}`,
        statement: question || null,
        kind: kind || null,
        label: "What the documents don't tell us",
        authority: null,
        issues: undefined,
      });
      continue;
    }
    if (statement === "" && label === "") continue;
    out.push({
      ...row,
      id: `row-${out.length + 1}`,
      statement: statement || null,
      label: blockName === "spine_table" ? null : label || null,
      kind: kind || null,
      authority: null,
      issues: undefined,
      ...(blockName === "spine_table" ? { status: null, missing: [] } : {}),
    });
  }
  return out;
}

export function buildUnansweredRows(
  study: CanonicalStudy,
  pack: Pack,
  audience: PackAudience,
  facts: ReadonlyMap<string, WriteFactRecord>,
): StudyViewRow[] {
  const persona = pack.personas.find((p) => p.audience === audience);
  if (!persona) return [];
  const questions = new Map(persona.lookingFor.map((q) => [q.id, q.text]));
  const coverage = (study.personaCoverage ?? []).filter((row) => row.audience === audience);
  const limit = audience === "customer" ? 200 : 240;
  return coverage
    .filter((row) => row.status === "NOT_ANSWERABLE" || row.status === "PARTLY")
    .flatMap((row) => {
      const text = questions.get(row.questionId);
      if (!text) return [];
      const missing = cutAtSentenceBoundary(row.missing, limit);
      return [
        {
          id: row.questionId,
          statement: text,
          status: row.status === "PARTLY" ? "Partly answered" : "Not answered",
          kind: missing || null,
          values: valuesForFactIds(row.factIds, facts),
        },
      ];
    });
}

export function buildTermsRows(pack: Pack, facts: readonly WriteFactRecord[]): StudyViewRow[] {
  const haystack = facts
    .flatMap((fact) => [fact.quote, fact.valueAsWritten])
    .join("\n")
    .toLowerCase();
  return pack.terms
    .filter((term) => haystack.includes(term.term.toLowerCase()))
    .map((term, index) => ({
      id: `term-${index + 1}`,
      label: term.term,
      statement: term.plainMeaning,
      values: [],
    }));
}

function generalNoteRows(notes: Pack["generalNotes"]): StudyViewRow[] {
  return notes.map((note) => ({
    id: note.id,
    statement: note.text,
    values: [],
  }));
}

export function buildGeneralNotesRows(pack: Pack): StudyViewRow[] {
  return generalNoteRows(pack.generalNotes.filter((note) => note.showWhen.toLowerCase() === "always"));
}

export function buildGeneralNotesRowsForIds(pack: Pack, noteIds: readonly string[]): StudyViewRow[] {
  if (noteIds.length === 0) return buildGeneralNotesRows(pack);
  const want = new Set(noteIds.map((id) => id.trim().toUpperCase()));
  const selected = pack.generalNotes.filter((note) => want.has(note.id.toUpperCase()));
  return generalNoteRows(selected.length > 0 ? selected : pack.generalNotes.filter((note) => note.showWhen.toLowerCase() === "always"));
}

export function buildPersonaCoverageCard(
  study: CanonicalStudy,
  pack: Pack,
  facts: ReadonlyMap<string, WriteFactRecord>,
): PersonaCoverageCardRow[] {
  const out: PersonaCoverageCardRow[] = [];
  for (const persona of pack.personas) {
    const coverageById = new Map(
      (study.personaCoverage ?? [])
        .filter((row) => row.audience === persona.audience)
        .map((row) => [row.questionId, row] as const),
    );
    for (const question of persona.lookingFor) {
      const cov: PersonaCoverageItem | undefined = coverageById.get(question.id);
      const status = cov?.status ?? "NOT_ASSESSED";
      const mark =
        status === "ANSWERABLE" ? "covered" : status === "PARTLY" ? "partly" : "not shown";
      out.push({
        audience: persona.audience,
        questionId: question.id,
        questionText: question.text,
        status: mark,
        missing: cov?.missing ?? "",
        values: valuesForFactIds(cov?.factIds ?? [], facts),
      });
    }
  }
  return out;
}

export function packStudyViewMeta(pack: Pack): PackStudyViewMeta {
  return {
    packTitle: pack.meta.title,
    packVersion: pack.meta.version,
    verified: pack.meta.verified,
    personaWho: Object.fromEntries(pack.personas.map((p) => [p.audience, p.who])) as Partial<
      Record<PackAudience, string>
    >,
  };
}
