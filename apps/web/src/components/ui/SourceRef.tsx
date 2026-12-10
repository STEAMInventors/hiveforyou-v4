"use client";

import { formatTableDates } from "@hiveforyou/contracts";
import type { ChipRef } from "@/components/study/SourceChip";
import { useEvidenceViewer } from "@/components/study/EvidenceViewer";

import { isGenericPaperName } from "@/components/study/document-labels";

import { SOURCE_REF_CLASS, SourceRefIcon } from "./source-ref-look";

export type SourceRefProps = {
  chip: ChipRef;
  title?: string;
  /** Visual only, for use inside a parent button. */
  inert?: boolean;
};

const REF_CLASS = SOURCE_REF_CLASS;
const DocumentOutlineIcon = SourceRefIcon;

export function SourceRef({ chip, title, inert = false }: SourceRefProps) {
  const viewer = useEvidenceViewer();
  const fromChip = chip.shortLabel ?? "";
  const tableName = viewer.labelFor(chip.sourceDocumentId);
  const longName = viewer.chipLabelFor(chip.sourceDocumentId);
  const displayName =
    [fromChip, tableName, longName].find((name) => name.trim() !== "" && !isGenericPaperName(name))?.trim() ?? "Document";
  const display = formatTableDates(displayName);
  const fullLabel = formatTableDates(displayName);
  const fullTitle = title ?? `${fullLabel} · p.${chip.pageNumber}`;
  const body = (
    <>
      <DocumentOutlineIcon />
      <span className="min-w-0 max-w-[160px] truncate min-[760px]:max-w-[220px]">
        {display} · <span className="text-ink-3">p.{chip.pageNumber}</span>
      </span>
    </>
  );
  const printLabel = (
    <span className="source-ref-print hidden">
      ({display} p.{chip.pageNumber})
    </span>
  );
  if (inert) {
    return (
      <span className="inline-flex min-w-0 max-w-full align-baseline" data-testid="source-ref">
        <span className={`${REF_CLASS} source-ref-screen`} title={fullTitle}>
          {body}
        </span>
        {printLabel}
      </span>
    );
  }
  return (
    <span className="inline-flex min-w-0 max-w-full align-baseline">
      <button
        type="button"
        className={`${REF_CLASS} source-ref-screen hover:bg-honey-chip-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue`}
        title={fullTitle}
        aria-label={`Open ${fullLabel}, page ${chip.pageNumber}`}
        data-testid="source-ref"
        data-hit="44"
        onClick={(event) => viewer.open(chip, event.currentTarget)}
      >
        {body}
      </button>
      {printLabel}
    </span>
  );
}
