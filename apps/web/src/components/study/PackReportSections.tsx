"use client";

import type { StudyViewBlockName, StudyViewDocumentRequestList, StudyViewPackBlock, StudyViewPackSection, StudyViewRow } from "@hiveforyou/contracts";
import { checklistVerdictLabel } from "@hiveforyou/contracts";
import type { ReactNode } from "react";

import { DocumentRequestList } from "./DocumentRequestList";
import { REPORT_HEADING, REPORT_PROSE, REPORT_SECTION, REPORT_STACK, ReportSentence } from "./report-layout";
import { DocumentsTable } from "./DocumentsTable";
import { EstablishTable } from "./EstablishTable";
import { InferenceLabel } from "./InferenceLabel";
import { ComparisonCard } from "./ComparisonCard";
import { BasisChips, GeneralAdviceChip, JudgmentLabel, SourceChips, type ChipRef } from "./SourceChip";
import { StatusBadge } from "./StatusBadge";
import { Timeline } from "./Timeline";
import { rowChips } from "./Timeline";

const CARD = "flex flex-col rounded-input border border-line bg-paper p-5 sm:p-7";
const SECTION_HEADING = "m-0 font-brand text-section font-semibold text-ink";
const LIST_HEADING = "m-0 text-small font-semibold text-ink";

type PackReportSectionsProps = {
  readonly sections: readonly StudyViewPackSection[];
  readonly customer: boolean;
  readonly flat?: boolean;
  readonly sentenceChips: (factIds: readonly string[]) => ChipRef[];
  readonly documentDate: (id: string) => string | null;
  readonly unreadableIds: ReadonlySet<string>;
  readonly pageCountFor: (id: string) => number | undefined;
};

function questionListBlock(rows: readonly StudyViewRow[]): ReactNode {
  if (rows.length === 0) return null;
  return (
    <ol className="m-0 list-decimal pl-5">
      {rows.map((row, index) => (
        <li key={row.id || `q-${index + 1}`} className="max-w-[72ch] py-1 text-[17px] leading-[1.65] text-ink">
          {row.statement}
          {row.values.length > 0 ? <> <SourceChips refs={row.values.map((value) => ({ sourceDocumentId: value.sourceRef.sourceDocumentId, pageNumber: value.sourceRef.pageNumber, quote: value.sourceRef.quote, factIds: [value.factId] }))} /></> : null}
        </li>
      ))}
    </ol>
  );
}

function customerSpineList(rows: readonly StudyViewRow[]): ReactNode {
  if (rows.length === 0) return null;
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {rows.map((row) => (
        <li key={row.id} className="max-w-prose text-body text-ink">
          {row.statement ?? row.label}{" "}
          <SourceChips refs={rowChips(row)} />
        </li>
      ))}
    </ul>
  );
}

function customerChainLists(rows: readonly StudyViewRow[]): ReactNode {
  const matches = rows.filter((row) => row.kind === "matches");
  const worthAsking = rows.filter((row) => row.kind === "worth-asking");
  if (matches.length === 0 && worthAsking.length === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      {matches.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h4 className={LIST_HEADING}>Lines up</h4>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {matches.map((row) => (
              <li key={row.id} className="max-w-prose text-body text-ink">
                {row.statement ?? row.label} <SourceChips refs={rowChips(row)} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {worthAsking.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h4 className={LIST_HEADING}>Ask about this</h4>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {worthAsking.map((row) => (
              <li key={row.id} className="max-w-prose text-body text-ink">
                {row.statement ?? row.label} <SourceChips refs={rowChips(row)} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function professionalUnanswered(rows: readonly StudyViewRow[]): ReactNode {
  if (rows.length === 0) return null;
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0" data-testid="professional-unanswered">
      {rows.map((row) => (
        <li key={row.id} className="max-w-prose text-body text-ink">
          <span className="font-medium">{row.statement}</span>
          {row.status ? <span className="text-ink-3"> · {row.status}</span> : null}
          {row.kind ? <span className="mt-1 block text-small text-ink-2">{row.kind}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function expansionOf(row: StudyViewRow): string {
  return row.values[0]?.valueAsWritten ?? "";
}

function AbbreviationTable({ rows, customer }: { rows: readonly StudyViewRow[]; customer: boolean }) {
  if (rows.length === 0) return null;
  const head = "border-b border-line px-3 pb-2 text-left text-caption font-semibold text-ink-3 first:pl-0 last:pr-0";
  const cell = "border-b border-line px-3 py-2.5 align-top text-ink first:pl-0 last:pr-0";
  return (
    <>
      <table className="hidden w-full border-collapse text-left text-[15px] leading-[1.45] print:table sm:table" data-testid="abbreviations-table">
        <thead>
          <tr>
            <th scope="col" className={head}>Short form</th>
            <th scope="col" className={head}>Stands for</th>
            {customer ? <th scope="col" className={head}>What it means</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.id} className={index % 2 === 1 ? "bg-mist" : undefined}>
              <th scope="row" className={`${cell} text-left font-semibold`}>{row.label}</th>
              <td className={cell}>{expansionOf(row)}</td>
              {customer ? <td className={cell}>{row.statement}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="m-0 flex list-none flex-col gap-3 p-0 print:hidden sm:hidden" data-testid="abbreviations-stack">
        {rows.map((row, index) => (
          <li key={row.id} className={`px-3 py-2 text-[15px] leading-[1.45] text-ink ${index % 2 === 1 ? "bg-mist" : ""}`}>
            <span className="font-semibold">{row.label}</span>
            <span> {expansionOf(row)}</span>
            {customer && row.statement ? <span className="mt-1 block">{row.statement}</span> : null}
          </li>
        ))}
      </ul>
    </>
  );
}

function ProfessionalChecklist({ rows }: { rows: readonly StudyViewRow[] }) {
  const applicable = rows.filter((row) => row.kind !== "not-applicable-group");
  const skipped = rows.find((row) => row.kind === "not-applicable-group");
  return (
    <div className="flex flex-col gap-3" data-testid="professional-checklist">
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {applicable.map((row) => {
          const verdict = checklistVerdictLabel(row.status);
          return (
            <li key={row.id} className="flex flex-col gap-1 border-b border-line pb-3" data-row-id={row.id}>
              <span className="flex flex-wrap items-center gap-2">
                {verdict ? <StatusBadge state="neutral" label={verdict} /> : null}
                <span className="font-medium text-ink">{row.label}</span>
              </span>
              {row.statement ? <span className="text-[17px] leading-[1.65] text-ink-2">{row.statement}</span> : null}
              {row.values.length > 0 ? (
                <span className="flex flex-wrap items-center gap-1 text-small text-ink">
                  {row.values.map((value) => (
                    <span key={value.factId}>{value.valueAsWritten}</span>
                  ))}
                  <SourceChips refs={rowChips(row)} />
                </span>
              ) : null}
              {row.authority ? <span className="text-caption text-ink-3">{row.authority}</span> : null}
            </li>
          );
        })}
      </ul>
      {skipped ? (
        <details className="text-body text-ink-2">
          <summary className="cursor-pointer text-small font-medium text-ink">{skipped.label}</summary>
          <ul className="m-0 mt-2 list-disc pl-5">
            {(skipped.statement ?? "").split("\n").filter((line) => line !== "").map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

type PackBlockRenderContext = Omit<PackReportSectionsProps, "sections">;

function renderBlock(
  name: StudyViewBlockName | "gaps" | "computed",
  rows: readonly StudyViewRow[],
  gapsList: StudyViewDocumentRequestList | undefined,
  props: PackBlockRenderContext,
): ReactNode {
  if (name === "gaps" && gapsList) {
    return <DocumentRequestList component={gapsList} customer={props.customer} sentenceChips={props.sentenceChips} />;
  }
  if (rows.length === 0) return null;
  if (props.customer) {
    switch (name) {
      case "spine_table":
        return customerSpineList(rows);
      case "chains":
        return customerChainLists(rows);
      case "unanswered":
        return null;
      case "questions":
        return questionListBlock(rows);
      case "abbreviations":
        return <AbbreviationTable rows={rows} customer={true} />;
      case "terms":
      case "general_notes":
      case "outside_spine":
        return (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {rows.map((row) => (
              <li key={row.id} className="max-w-prose text-body text-ink">
                {row.statement ?? row.label}
              </li>
            ))}
          </ul>
        );
      case "checklist":
        return (
          <EstablishTable rows={rows.map((row) => ({ ...row, label: row.label ?? row.statement ?? row.id }))} compact observations={[]} statusMode="checklist" />
        );
      default:
        break;
    }
  }
  switch (name) {
    case "spine_table":
      return <EstablishTable rows={rows.map((row) => ({ ...row, label: row.label ?? row.statement ?? row.id }))} compact={!props.customer} observations={[]} statusMode="spine" />;
    case "checklist":
      return <ProfessionalChecklist rows={rows} />;
    case "conflicts":
      return rows.map((row) => <ComparisonCard key={row.id} row={row} documentDate={props.documentDate} flat={props.flat} />);
    case "timeline":
      return <Timeline rows={rows} upcomingId={null} />;
    case "documents":
      return <DocumentsTable rows={rows} unreadableIds={props.unreadableIds} pageCountFor={props.pageCountFor} />;
    case "questions":
      return questionListBlock(rows);
    case "unanswered":
      return professionalUnanswered(rows);
    case "abbreviations":
      return <AbbreviationTable rows={rows} customer={false} />;
    case "computed":
      return (
        <ul className="m-0 flex list-none flex-col gap-2 p-0" data-testid="report-calculations">
          {rows.map((row) => (
            <li key={row.id} className="max-w-prose text-body text-ink">
              <span className="font-medium">{row.label}</span>
              {row.statement ? <span> {row.statement}</span> : null}
              <SourceChips refs={rowChips(row)} />
            </li>
          ))}
        </ul>
      );
    case "terms":
    case "general_notes":
    case "outside_spine":
      return (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {rows.map((row) => (
            <li key={row.id} className="max-w-prose text-body text-ink">
              {row.statement ?? row.label} <SourceChips refs={rowChips(row)} />
            </li>
          ))}
        </ul>
      );
    case "chains":
      return (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {rows.map((row) => (
            <li key={row.id} className="max-w-prose text-body text-ink">
              <span className="font-medium">{row.label}</span>
              {row.missing && row.missing.length > 0 ? (
                <span className="text-ink-3"> · missing: {row.missing.join(", ")}</span>
              ) : (
                <span className="text-ink-3"> · complete</span>
              )}
              <SourceChips refs={rowChips(row)} />
            </li>
          ))}
        </ul>
      );
    default:
      return null;
  }
}

function renderParagraphs(
  section: StudyViewPackSection,
  prose: string,
  flat: boolean,
  props: Omit<PackReportSectionsProps, "sections" | "flat">,
) {
  const style = section.paragraphStyle ?? "plain";
  if (style === "list") {
    const items = section.paragraphs.flatMap((paragraph, paragraphIndex) => {
      const shown = paragraph.sentences.filter((sentence) => {
        if (sentence.generated || sentence.kind === "framing" || sentence.kind === "general" || sentence.kind === "judgment") return true;
        return props.sentenceChips(sentence.factIds).length > 0;
      });
      return shown.map((sentence, sentenceIndex) => {
        const chips = props.sentenceChips(sentence.factIds);
        return (
          <li key={`${paragraphIndex}-${sentenceIndex}`} className={prose} data-testid="report-paragraph">
            {sentence.kind === "judgment" ? <JudgmentLabel customer={props.customer} /> : sentence.generated ? null : <InferenceLabel />}
            {flat ? (
              <>
                <ReportSentence text={sentence.text} />{" "}
              </>
            ) : (
              <>{sentence.text} </>
            )}
            {sentence.kind === "judgment" && sentence.basis ? <BasisChips basis={sentence.basis} /> : null}
            {chips.length > 0 ? (
              <>
                {" "}
                <SourceChips refs={chips} />
              </>
            ) : null}
            {sentence.kind === "general" ? <GeneralAdviceChip /> : null}
          </li>
        );
      });
    });
    if (items.length === 0) return null;
    return (
      <ul className="m-0 list-disc space-y-3 pl-6" data-testid="report-list">
        {items}
      </ul>
    );
  }
  const items = section.paragraphs.flatMap((paragraph, paragraphIndex) => {
    const shown = paragraph.sentences.filter((sentence) => {
      if (sentence.generated || sentence.kind === "framing" || sentence.kind === "general" || sentence.kind === "judgment") return true;
      return props.sentenceChips(sentence.factIds).length > 0;
    });
    if (shown.length === 0) return [];
    const chips = shown.flatMap((sentence) => props.sentenceChips(sentence.factIds));
    const general = shown.some((sentence) => sentence.kind === "general");
    const body = (
      <>
        {shown.map((sentence, sentenceIndex) => (
          <span key={sentenceIndex}>
            {sentence.kind === "judgment" ? <JudgmentLabel customer={props.customer} /> : sentence.generated ? null : <InferenceLabel />}
            {flat ? (
              <>
                <ReportSentence text={sentence.text} />{" "}
              </>
            ) : (
              <>{sentence.text} </>
            )}
            {sentence.kind === "judgment" && sentence.basis ? <BasisChips basis={sentence.basis} /> : null}
          </span>
        ))}
        {chips.length > 0 ? (
          <>
            {" "}
            <SourceChips refs={chips} />
          </>
        ) : null}
        {general ? <GeneralAdviceChip /> : null}
      </>
    );
    if (style === "plain") {
      return [
        <p key={paragraphIndex} className={prose} data-testid="report-paragraph">
          {body}
        </p>,
      ];
    }
    return [
      <li key={paragraphIndex} className={prose} data-testid="report-paragraph">
        {body}
      </li>,
    ];
  });
  if (items.length === 0) return null;
  if (style === "numbered") {
    return (
      <ol className="m-0 list-decimal space-y-3 pl-6" data-testid="report-numbered">
        {items}
      </ol>
    );
  }
  return items;
}

export function PackReportSections({ sections, flat = false, ...props }: PackReportSectionsProps) {
  const prose = flat ? REPORT_PROSE : "m-0 max-w-prose text-body text-ink";
  return (
    <>
      {sections.map((section) => (
        <section
          key={`pack-${section.order}`}
          id={`pack-section-${section.order}`}
          tabIndex={-1}
          className={flat ? REPORT_SECTION : `${CARD} ${props.customer ? "gap-4" : "gap-3"}`}
          data-testid="pack-report-section"
        >
          <h3 className={flat ? REPORT_HEADING : SECTION_HEADING}>{section.heading}</h3>
          <div className={flat ? REPORT_STACK : "flex flex-col gap-3"}>
          {renderParagraphs(section, prose, flat, props)}
          {section.blocks.map((block, blockIndex) => (
            <div key={`${section.order}-block-${blockIndex}`} className="flex min-w-0 flex-col gap-2" data-pack-block={block.name}>
              {renderBlock(
                block.name as StudyViewPackBlock["name"],
                block.name === "gaps" ? [] : block.rows,
                section.documentRequestList,
                props,
              )}
            </div>
          ))}
          </div>
        </section>
      ))}
    </>
  );
}
