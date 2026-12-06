import type { Pack, PackAudience, PackReportSection } from "./pack-contracts";
import { formatMeasuredValue, storedCalculationValue, type CanonicalStudy } from "./canonical-study-contracts";
import type { CheckVerdict, PersonaCoverageItem } from "./pack-canonicalize";
import type { StudyViewBlockName, WriteOutput, WriteSection } from "./study-view-contracts";
import { STUDY_VIEW_BLOCK_NAMES } from "./study-view-contracts";

/** Customer question lists stay within the pack success test. */
export const CUSTOMER_QUESTION_CAP = 7;
export const PROFESSIONAL_QUESTION_CAP = 10;
const CUSTOMER_QUESTIONS_CAP = CUSTOMER_QUESTION_CAP;
const BUILT_BLOCK_SET = new Set([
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
  "gaps",
]);

export type PackWriteDrops = {
  unknownBlockNames: number;
  skippedNotBuilt: number;
  sectionsReordered: number;
  customerQuestionsTrimmed: number;
};

export function packWriteInput(
  pack: Pack,
  audience: PackAudience,
  study: CanonicalStudy,
) {
  const persona = pack.personas.find((p) => p.audience === audience);
  const report = audience === "customer" ? pack.customerReport : pack.professionalReport;
  const coverage = (study.personaCoverage ?? []).filter((row) => row.audience === audience);
  return {
    reader: persona,
    coverage,
    report,
    checklistCompact: (study.checklist ?? []).map((item) => ({
      checkId: item.checkId,
      verdict: item.verdict,
      note: item.note,
      factIds: item.factIds,
    })),
    chainsCompact: study.chains,
    calculations: (study.calculations ?? []).map((row) => ({
      id: row.id,
      label: pack.computedValues.find((item) => item.id === row.id)?.label ?? row.id,
      ...(row.instance ? { instance: row.instance } : {}),
      outcome: row.outcome ?? (storedCalculationValue(row) !== "" ? "COMPUTED" : ""),
      value: formatMeasuredValue(storedCalculationValue(row) || row.value, row.unit),
      ...(row.unit ? { unit: row.unit } : {}),
    })),
  };
}

function reportSections(pack: Pack, audience: PackAudience): PackReportSection[] {
  const report = audience === "customer" ? pack.customerReport : pack.professionalReport;
  return report?.sections ?? [];
}

/** Domain packs store the template in `narrative`. Markdown packs store it in `builtFromRaw`. */
export function sectionTemplateText(section: { readonly builtFromRaw: string; readonly narrative: string | null }): string {
  const raw = section.builtFromRaw.trim();
  return raw !== "" ? raw : (section.narrative ?? "");
}

/** A section is block-only when its template does not ask for a narrative. */
export function sectionAsksForNarrative(section: PackReportSection): boolean {
  return /\bnarrative\b/i.test(sectionTemplateText(section));
}

/** Block-only sections are not sent to the writer. */
export function omitBlockOnlySections<T extends { readonly sections: readonly PackReportSection[] }>(
  report: T | null,
): T | null {
  if (!report) return null;
  return {
    ...report,
    sections: report.sections.filter((section) => sectionAsksForNarrative(section)),
  };
}

function sectionKey(heading: string): string {
  return heading.trim().toLowerCase();
}

/** Template heading, the same heading with `{first name}` filled, and the heading with the placeholder removed. */
export function headingMatchKeys(heading: string, firstName: string | null | undefined): string[] {
  const name = firstName?.trim() ?? "";
  const filled = name !== "" ? heading.replace(/\{first name\}/gi, name) : heading;
  const stripped = heading
    .replace(/\{first name\}(?:['’]s)?/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.:;!?])/g, "$1")
    .trim();
  return [...new Set([sectionKey(heading), sectionKey(filled), sectionKey(stripped)].filter((key) => key !== ""))];
}

function indexByHeading<T extends { readonly heading: string }>(
  sections: readonly T[],
  firstName: string | null | undefined,
): Map<string, T> {
  const byHeading = new Map<string, T>();
  for (const section of sections) {
    for (const key of headingMatchKeys(section.heading, firstName)) {
      if (!byHeading.has(key)) byHeading.set(key, section);
    }
  }
  return byHeading;
}

/**
 * Narrative template sections that have no sentences after the write is matched back.
 * Uses the pack section id when the template has one.
 */
export function emptyNarrativeSectionIds(
  template: readonly PackReportSection[],
  written: readonly { readonly heading: string; readonly paragraphs: readonly { readonly sentences: readonly { readonly text: string }[] }[] }[],
  firstName: string | null,
): string[] {
  const byHeading = indexByHeading(written, firstName);
  const empty: string[] = [];
  for (const spec of template) {
    if (!sectionAsksForNarrative(spec)) continue;
    const match = headingMatchKeys(spec.heading, firstName)
      .map((key) => byHeading.get(key))
      .find((section) => section != null);
    const count = match
      ? match.paragraphs.reduce(
          (sum, paragraph) => sum + paragraph.sentences.filter((sentence) => sentence.text.trim() !== "").length,
          0,
        )
      : 0;
    if (count === 0) empty.push(spec.id && spec.id.trim() !== "" ? spec.id : spec.heading);
  }
  return empty;
}

export function enforcePackWriteOrder(
  writeOutput: WriteOutput,
  pack: Pack,
  audience: PackAudience,
  firstName: string | null = null,
): { output: WriteOutput; drops: PackWriteDrops } {
  const drops: PackWriteDrops = {
    unknownBlockNames: 0,
    skippedNotBuilt: 0,
    sectionsReordered: 0,
    customerQuestionsTrimmed: 0,
  };
  const template = reportSections(pack, audience);
  if (template.length === 0) return { output: writeOutput, drops };

  const byHeading = indexByHeading(writeOutput.sections, firstName);
  const ordered: WriteSection[] = [];
  for (const spec of template.sort((a, b) => a.order - b.order)) {
    const match = headingMatchKeys(spec.heading, firstName)
      .map((key) => byHeading.get(key))
      .find((section) => section != null);
    if (match) ordered.push({ ...match, heading: spec.heading });
    else {
      drops.sectionsReordered += 1;
      ordered.push({ heading: spec.heading, paragraphs: [] });
    }
  }
  if (ordered.length < writeOutput.sections.length) drops.sectionsReordered += writeOutput.sections.length - ordered.length;

  const blocks: StudyViewBlockName[] = [];
  for (const block of writeOutput.blocks) {
  const name = block as string;
    if (name === "computed") {
      drops.skippedNotBuilt += 1;
      continue;
    }
    if (!BUILT_BLOCK_SET.has(name) && !STUDY_VIEW_BLOCK_NAMES.includes(block)) {
      drops.unknownBlockNames += 1;
      continue;
    }
    blocks.push(block);
  }
  if (audience === "customer") {
    const qIndex = blocks.indexOf("questions" as StudyViewBlockName);
    if (qIndex >= 0) {
      // cap enforced when building question rows in study view builder
      drops.customerQuestionsTrimmed = 0;
    }
  }
  return {
    output: { ...writeOutput, sections: ordered.length > 0 ? ordered : writeOutput.sections, blocks },
    drops,
  };
}

const ISO_DATE_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** Renders YYYY-MM-DD as words. Invalid calendar dates stay as written. */
export function formatIsoDatesAsWords(text: string): string {
  return text.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (match, year: string, monthText: string, dayText: string) => {
    const month = Number(monthText);
    const day = Number(dayText);
    if (month < 1 || month > 12 || day < 1 || day > 31) return match;
    return `${ISO_DATE_MONTHS[month - 1]} ${day}, ${year}`;
  });
}

export function stripCustomerCheckAuthority(text: string): string {
  return text
    .replace(/\b(?:SQ|T|P|E|G|S|A|L|M|F)\d+\b/g, "")
    .replace(/\bREF-\d+\b/gi, "")
    .replace(/\b34 CFR [\d.()a-z-]+/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function capCustomerQuestions<T>(rows: readonly T[], audience: PackAudience): readonly T[] {
  if (audience !== "customer") return rows;
  return rows.slice(0, CUSTOMER_QUESTIONS_CAP);
}
