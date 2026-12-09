"use client";

import type { StudyViewGlossaryEntry, StudyViewPackSection, StudyViewRow } from "@hiveforyou/contracts";
import { useMemo, useState } from "react";

import { SourceChips, type ChipRef } from "./SourceChip";
import { coveredByShortForm, glossaryAnchor, glossaryMatches, linkTerms, packShortName, selectReportTiles } from "./parent-report";
import { LinkedSentence } from "./parent-report-terms";

export function ParentPackLead({
  sections,
  glossary,
  sentenceChips,
  navigate,
}: {
  sections: readonly StudyViewPackSection[];
  glossary: readonly StudyViewGlossaryEntry[];
  sentenceChips: (factIds: readonly string[]) => ChipRef[];
  navigate: (id: string) => void;
}) {
  const first = sections[0];
  const used = new Set<string>();
  const paperCount = useMemo(() => {
    const gaps = sections.find((section) => section.blocks.some((block) => block.name === "gaps"));
    return (gaps?.documentRequestList?.items ?? []).filter((item) => item.customerRequest?.mode !== "never").length;
  }, [sections]);
  const tiles = selectReportTiles(sections, paperCount);
  if (!first) return null;
  return (
    <>
      <div className="mt-5 rounded-[14px] bg-mist px-6 py-5 max-[759px]:px-4" data-testid="short-version">
        <p className="m-0 mb-2 text-[12px] font-semibold text-ink-3">{first.heading}</p>
        {first.paragraphs.map((paragraph, index) => {
          const chips = paragraph.sentences.flatMap((sentence) => sentenceChips(sentence.factIds));
          return (
            <p key={index} className="m-0 mb-2.5 font-brand text-[19px] font-medium leading-normal text-ink last:mb-0 max-[759px]:text-[17px]" data-testid="report-paragraph">
              {paragraph.sentences.map((sentence, sentenceIndex) => (
                <span key={sentenceIndex}>
                  <LinkedSentence text={sentence.text} entries={glossary} used={used} />{" "}
                </span>
              ))}
              {chips.length > 0 ? <SourceChips refs={chips} /> : null}
            </p>
          );
        })}
      </div>
      {tiles.length > 0 ? (
        <div className="report-tiles mt-4 grid grid-cols-3 gap-3 max-[759px]:grid-cols-1 max-[759px]:gap-2" data-testid="report-tiles">
          {tiles.map((tile) => (
            <a
              key={tile.id}
              href={`#${tile.id}`}
              className="flex flex-col gap-0.5 rounded-[12px] border border-line-strong px-4 py-3.5 text-ink no-underline hover:bg-mist max-[759px]:flex-row max-[759px]:items-center max-[759px]:justify-between"
              onClick={(event) => {
                event.preventDefault();
                navigate(tile.id);
              }}
            >
              <span className="font-brand text-[22px] font-semibold max-[759px]:order-2 max-[759px]:text-[18px]">{tile.count}</span>
              <span className="flex flex-col">
                <span className="text-[15px] font-semibold">{tile.heading}</span>
                <span className="text-[13px] text-ink-2 max-[759px]:hidden">{tile.helper}</span>
              </span>
            </a>
          ))}
        </div>
      ) : null}
    </>
  );
}

export function WordsToKnow({
  entries,
  packTitle,
  sections,
  abbreviations = [],
}: {
  entries: readonly StudyViewGlossaryEntry[];
  packTitle?: string;
  sections: readonly StudyViewPackSection[];
  abbreviations?: readonly StudyViewRow[];
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const reportText = sections
    .flatMap((section) => [
      section.heading,
      ...section.paragraphs.flatMap((paragraph) => paragraph.sentences.map((sentence) => sentence.text)),
      ...section.blocks.flatMap((block) => (block.name === "gaps" ? [] : block.rows.map((row) => `${row.label ?? ""} ${row.statement ?? ""}`))),
    ])
    .join("\n");
  const shortLabels = new Set(
    abbreviations.map((row) => (row.label ?? "").trim().toLowerCase()).filter((label) => label !== ""),
  );
  const inReport = entries.filter(
    (entry) => glossaryMatches(entry, "") && linkHit(reportText, entry) && !coveredByShortForm(entry, shortLabels),
  );
  const sorted = [...entries].sort((a, b) => a.label.localeCompare(b.label, "en", { sensitivity: "base" }));
  const shown = sorted.filter((entry) => glossaryMatches(entry, query));
  const short = packShortName(packTitle);
  const letters = new Map<string, StudyViewGlossaryEntry[]>();
  for (const entry of shown) {
    const letter = (entry.label[0] ?? "#").toUpperCase();
    const group = letters.get(letter) ?? [];
    group.push(entry);
    letters.set(letter, group);
  }
  return (
    <section id="words-to-know" className="parent-section mt-11 scroll-mt-24 border-t border-line pt-7" data-testid="words-to-know">
      <h3 className="m-0 mb-3 font-brand text-[22px] font-semibold text-ink">Words to know</h3>
      {abbreviations.length > 0 ? (
        <div data-testid="short-forms">
          <p className="m-0 mb-2 text-[15px] font-semibold text-ink">Short forms in your papers</p>
          <dl className="m-0 grid max-w-[760px] grid-cols-2 gap-x-7 max-[759px]:grid-cols-1">
            {abbreviations.map((row) => (
              <div key={row.id} className="glossary-entry border-b border-line py-2.5">
                <dt className="text-[15px] text-ink">
                  <span className="font-semibold">{row.label}</span>
                  {expansionOf(row) ? <span> · {expansionOf(row)}</span> : null}
                </dt>
                {row.statement ? <dd className="m-0 mt-0.5 text-[14.5px] text-ink-2">{row.statement}</dd> : null}
              </div>
            ))}
          </dl>
        </div>
      ) : null}
      {inReport.length > 0 ? (
        <div className={abbreviations.length > 0 ? "mt-4" : undefined}>
          <p className="m-0 mb-2 text-[15px] font-semibold text-ink">Words in this report</p>
          <dl className="m-0 grid max-w-[760px] grid-cols-2 gap-x-7 max-[759px]:grid-cols-1">
            {inReport.map((entry) => (
              <div key={entry.label} id={glossaryAnchor(entry.label)} className="glossary-entry border-b border-line py-2.5">
                <dt className="text-[15px] font-semibold text-ink">{entryTitle(entry)}</dt>
                <dd className="m-0 mt-0.5 text-[14.5px] text-ink-2">{entry.meaning}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
      <div className="mt-4 max-w-[760px] rounded-[12px] border border-line-strong px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[15px]">
            <span className="font-semibold">All {short ? `${short} ` : ""}words ({entries.length})</span>
          </span>
          <span className="no-print flex flex-wrap gap-2">
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setOpen(true);
              }}
              placeholder="Find a word"
              aria-label="Find a word"
              className="h-11 w-[200px] rounded-[9px] border border-line-strong px-3 text-[14px]"
            />
            <button type="button" className="no-print inline-flex min-h-11 items-center rounded-[9px] border border-line-strong bg-paper px-3 text-[14px] font-semibold" onClick={() => setOpen((value) => !value)}>
              {open ? "Hide the list" : `Show all ${entries.length} words`}
            </button>
          </span>
        </div>
        <div className={open ? "words-all mt-3" : "words-all mt-3 hidden"}>
          {[...letters.entries()].map(([letter, rows]) => (
            <div key={letter}>
              <h4 className="mb-1 mt-3 text-[13px] font-semibold text-ink-3">{letter}</h4>
              <dl className="m-0">
                {rows.map((entry) => (
                  <div key={`all-${entry.label}`} id={inReport.some((item) => item.label === entry.label) ? undefined : glossaryAnchor(entry.label)} className="glossary-entry border-b border-line py-2">
                    <dt className="text-[15px] font-semibold">{entryTitle(entry)}</dt>
                    <dd className="m-0 text-[14.5px] text-ink-2">{entry.meaning}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function expansionOf(row: StudyViewRow): string {
  return row.values[0]?.valueAsWritten ?? "";
}

function entryTitle(entry: StudyViewGlossaryEntry): string {
  return entry.expansion ? `${entry.label} · ${entry.expansion}` : entry.label;
}

function linkHit(text: string, entry: StudyViewGlossaryEntry): boolean {
  return linkTerms(text, [entry], new Set()).segments.some((segment) => segment.kind === "term");
}
