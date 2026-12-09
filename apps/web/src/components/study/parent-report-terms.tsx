"use client";

import type { StudyViewGlossaryEntry } from "@hiveforyou/contracts";
import { useEffect, useId, useState } from "react";

import { glossaryAnchor, linkTerms } from "./parent-report";

function usePhoneWidth(): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const query = window.matchMedia?.("(max-width: 759px)");
    if (!query) return;
    const apply = () => setPhone(query.matches);
    apply();
    query.addEventListener?.("change", apply);
    return () => query.removeEventListener?.("change", apply);
  }, []);
  return phone;
}

function TermMark({ entry, text }: { entry: StudyViewGlossaryEntry; text: string }) {
  const describedBy = useId();
  const phone = usePhoneWidth();
  const title = entry.expansion ? `${entry.label} · ${entry.expansion}` : entry.label;
  if (phone) {
    return (
      <a href={`#${glossaryAnchor(entry.label)}`} data-term="" className="border-b-[1.5px] border-dotted border-ink-3 text-inherit no-underline">
        {text}
      </a>
    );
  }
  return (
    <span className="group relative inline">
      <button
        type="button"
        data-term=""
        className="inline border-0 border-b-[1.5px] border-dotted border-ink-3 bg-transparent p-0 text-inherit"
        aria-describedby={describedBy}
      >
        {text}
      </button>
      <span
        id={describedBy}
        role="tooltip"
        className="absolute left-0 top-7 z-10 hidden w-[280px] rounded-[10px] bg-ink px-3 py-2.5 text-left text-[13.5px] font-normal leading-[1.45] text-paper shadow-pop group-focus-within:block group-hover:block"
      >
        <span className="mb-0.5 block font-semibold">{title}</span>
        {entry.meaning}
      </span>
    </span>
  );
}

export function LinkedSentence({
  text,
  entries,
  used,
}: {
  text: string;
  entries?: readonly StudyViewGlossaryEntry[];
  used?: Set<string>;
}) {
  if (!entries || entries.length === 0 || !used) return <>{text}</>;
  const linked = linkTerms(text, entries, used);
  for (const label of linked.used) used.add(label);
  return (
    <>
      {linked.segments.map((segment, index) =>
        segment.kind === "text" ? (
          <span key={index}>{segment.text}</span>
        ) : (
          <TermMark key={index} entry={segment.entry} text={segment.text} />
        ),
      )}
    </>
  );
}
