import type { ReactNode } from "react";

/** Report paper: no outline, soft shadow. Phones 24/32, from 1024px 40/48. */
export const REPORT_PAPER =
  "min-w-0 rounded-[20px] bg-page-warm px-6 py-8 shadow-paper min-[1024px]:px-10 min-[1024px]:py-12 print:rounded-none print:bg-transparent print:px-0 print:py-0 print:shadow-none";

export type ReportGridAlign = "center" | "start";

/**
 * Reading column up to 860px plus a 220px index, gap 40px.
 * From 1440px the reading column may grow to 920px.
 * `center` is the default (examples). Hive workspace pages pass `start`
 * and stay inside the 1080px page column, text and index together.
 */
export function reportGridClass(align: ReportGridAlign = "center"): string {
  const placement = align === "start" ? "min-[1024px]:justify-start" : "mx-auto min-[1024px]:justify-center";
  const cap = align === "start" ? "max-w-[1080px]" : "max-w-[1120px] min-[1440px]:max-w-[1180px]";
  return `${placement} grid w-full min-w-0 ${cap} grid-cols-1 gap-6 min-[1024px]:grid-cols-[minmax(0,860px)_220px] min-[1024px]:gap-10 min-[1440px]:grid-cols-[minmax(0,920px)_220px]`;
}

export const REPORT_GRID = reportGridClass("center");

/** Body paragraphs: 17px / 1.65, measure 72 characters. Tables and cards stay full width. */
export const REPORT_PROSE = "report-prose m-0 max-w-[72ch] text-[17px] leading-[1.65] text-ink [overflow-wrap:anywhere]";

export const REPORT_HEADING =
  "report-heading m-0 mb-3 font-brand text-[22px] font-semibold leading-[1.25] tracking-[-0.015em] text-ink";

/** 40px above each section heading. Padding, so a row of chips cannot collapse it away. */
export const REPORT_SECTION = "report-section flex min-w-0 flex-col pt-10 first:pt-0";

/** 16px between paragraphs and full-width blocks under a heading. */
export const REPORT_STACK = "flex min-w-0 flex-col gap-4";

/**
 * Keeps the last word and its evidence chips on one line when they fit,
 * so a chip does not sit alone on the next line.
 */
export function ReportSentence({ text, chips }: { text: string; chips?: ReactNode }) {
  const trimmed = text.replace(/\s+$/g, "");
  const splitAt = trimmed.lastIndexOf(" ");
  const lead = splitAt > 0 ? trimmed.slice(0, splitAt) : "";
  const tail = splitAt > 0 ? trimmed.slice(splitAt + 1) : trimmed;
  return (
    <>
      {lead ? <>{lead} </> : null}
      <span className="report-chip-tail inline-block max-w-full align-baseline">
        {tail}
        {chips ? <> {chips}</> : null}
      </span>
    </>
  );
}
