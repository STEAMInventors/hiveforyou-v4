"use client";

import type { DocumentRequestItem, StudyViewDocumentRequestList } from "@hiveforyou/contracts";
import {
  DOCUMENT_REQUEST_LIST_LEGACY_HINT,
  draftRequestPlainText,
  type HolderLabelContext,
  capitalHolder,
  parseDocumentRequestWhy,
  partitionDocumentRequests,
} from "@hiveforyou/contracts";
import { useCallback, useId, useMemo, useState } from "react";

import { COMPACT_PRIMARY_BUTTON_CLASS, COMPACT_SECONDARY_BUTTON_CLASS } from "@/components/button-classes";

import { SourceChips, type ChipRef } from "./SourceChip";

type DocumentRequestListProps = {
  readonly component: StudyViewDocumentRequestList;
  readonly customer: boolean;
  sentenceChips: (factIds: readonly string[]) => ChipRef[];
  readonly holderContext?: HolderLabelContext;
};

function headerLine(askNow: number, askLater: number): string {
  if (askNow === 0 && askLater === 0) return "";
  const now = askNow > 0 ? `${askNow} document${askNow === 1 ? "" : "s"} to ask for` : "";
  const later = askLater > 0 ? `${askLater} record${askLater === 1 ? "" : "s"} to expect later` : "";
  return [now, later].filter((part) => part !== "").join(", and ");
}

function BasisTag({ item }: { item: DocumentRequestItem }) {
  if (item.basis.type === "MENTIONED") {
    return (
      <span className="inline-flex flex-wrap items-center gap-1 text-small text-ink-3">
        Mentioned in{" "}
        <SourceChips
          refs={item.basis.sourceRefs.map((ref) => ({
            sourceDocumentId: ref.sourceDocumentId,
            pageNumber: ref.pageNumber,
            quote: ref.quote,
          }))}
        />
      </span>
    );
  }
  return (
    <span className="rounded-chip bg-mist px-2 py-0.5 text-caption font-medium text-ink-2" data-basis="usually-expected">
      Usually part of a case like this
    </span>
  );
}

function showWhy(title: string, why: string): boolean {
  const reason = why.trim();
  return reason !== "" && reason !== title.trim();
}

function RequestWhy({ title, why }: { title: string; why: string }) {
  if (!showWhy(title, why)) return null;
  const parsed = parseDocumentRequestWhy(why);
  if ("plain" in parsed) {
    return <span className="text-body text-ink-2">{parsed.plain}</span>;
  }
  return (
    <div className="flex flex-col gap-1 text-body text-ink-2">
      <span>{parsed.lead}</span>
      <ul className="m-0 list-disc pl-5">
        {parsed.bullets.map((bullet) => (
          <li key={bullet}>{bullet}</li>
        ))}
      </ul>
    </div>
  );
}

export function DocumentRequestList({ component, customer, sentenceChips }: DocumentRequestListProps) {
  const parts = partitionDocumentRequests(component);
  const askNow = parts.items.filter(
    (item) => item.kind === "REQUESTABLE_DOCUMENT" && item.holderType !== "COURT_RECORD",
  );
  const courtRecordCount =
    component.courtRecordCount ??
    parts.items.filter((item) => item.kind === "REQUESTABLE_DOCUMENT" && item.holderType === "COURT_RECORD").length;
  const askLater = parts.items.filter((item) => item.kind === "FUTURE_RECORD");
  const interactive = !component.fallback;
  const listId = useId();
  const [selected, setSelected] = useState<Set<string>>(() => new Set(defaultSelectedIds(customer, askNow)));
  const [copied, setCopied] = useState(false);

  const customerAsk = useMemo(() => (customer ? sortCustomerAsk(askNow.filter((item) => customerMode(item) === "ask")) : []), [askNow, customer]);
  const professionalAsk = useMemo(
    () => (customer ? [] : sortCustomerAsk(askNow.filter((item) => customerMode(item) !== "never"))),
    [askNow, customer],
  );
  const customerHave = useMemo(
    () => (customer ? askNow.filter((item) => customerMode(item) === "ifYouHaveIt") : []),
    [askNow, customer],
  );
  const [preview, setPreview] = useState(false);
  const summary = useMemo(() => {
    if (!customer) return headerLine(professionalAsk.length, askLater.length);
    return "";
  }, [askLater.length, customer, professionalAsk.length]);

  const toggle = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const copyDraft = useCallback(async (holder?: string) => {
    const source = customer
      ? parts.items.map((item) => ({ ...item, why: customerWhy(item) }))
      : parts.items;
    const items = holder ? source.filter((item) => capitalHolder(item.holder) === holder) : source;
    const text = draftRequestPlainText(items, selected);
    if (text === "") return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }, [customer, parts.items, selected]);
  const holderGroups = useMemo(() => {
    if (customer) return [];
    const groups = new Map<string, number>();
    for (const item of professionalAsk) {
      const holder = capitalHolder(item.holder);
      if (holder === "") continue;
      groups.set(holder, (groups.get(holder) ?? 0) + 1);
    }
    return [...groups.keys()];
  }, [professionalAsk, customer]);

  return (
    <div className="flex flex-col gap-5" data-testid="document-request-list" data-fallback={component.fallback ? "true" : "false"}>
      {summary ? <p className="m-0 max-w-prose text-body text-ink-2">{summary}</p> : null}
      {component.intro ? (
        <p className="m-0 max-w-prose text-body text-ink">
          {component.intro.text} <SourceChips refs={sentenceChips(component.intro.factIds)} />
        </p>
      ) : null}
      {parts.legacyLines.length > 0 ? (
        <>
          <p className="m-0 max-w-prose text-small text-ink-3" data-testid="document-request-legacy-hint">
            {DOCUMENT_REQUEST_LIST_LEGACY_HINT}
          </p>
          <ul className="m-0 flex list-disc flex-col gap-2 pl-5" data-testid="document-request-legacy-list">
            {parts.legacyLines.map((line) => (
              <li key={line.id} className="max-w-prose text-body text-ink" data-kind="LEGACY_STATEMENT">
                {line.text}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {courtRecordCount > 0 ? (
        <p className="m-0 max-w-prose text-body text-ink-2" data-testid="court-register-line">
          {courtRecordCount} {courtRecordCount === 1 ? "item" : "items"}: check the court&apos;s claims register
        </p>
      ) : null}
      {customer ? (
        <>
          {customerAsk.length > 0 ? (
            <CustomerAskList
              items={customerAsk}
              listId={`${listId}-now`}
              interactive={interactive}
              selected={selected}
              onToggle={toggle}
            />
          ) : null}
          {customerHave.length > 0 ? (
            <section className="flex flex-col gap-2" aria-labelledby={`${listId}-have`} data-testid="if-you-have-these">
              <h4 id={`${listId}-have`} className="m-0 text-small font-semibold text-ink">
                If you have these, add them to your hive
              </h4>
              <ul className="m-0 flex list-none flex-col gap-3 p-0">
                {customerHave.map((item) => (
                  <li key={item.id} className="rounded-input border border-line bg-paper p-3" data-row-id={item.id} data-kind={item.kind}>
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <span className="font-medium text-ink">{item.title}</span>
                      {customerWhy(item) ? <span className="text-body text-ink-2">{customerWhy(item)}</span> : null}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : professionalAsk.length > 0 ? (
        <ProfessionalAskList
          items={professionalAsk}
          listId={`${listId}-now`}
          interactive={interactive}
          selected={selected}
          onToggle={toggle}
        />
      ) : null}
      {askLater.length > 0 ? (
        <RequestGroup
          title="Later"
          items={askLater}
          listId={`${listId}-later`}
          interactive={customer && interactive}
          selected={selected}
          onToggle={toggle}
          later
          customer={customer}
          dot={customer ? "later" : undefined}
        />
      ) : null}
      {component.intakePrompts && component.intakePrompts.length > 0 ? (
        <section className="flex flex-col gap-2" aria-labelledby={`${listId}-intake`}>
          <h4 id={`${listId}-intake`} className="m-0 text-small font-semibold text-ink">
            {customer ? "If you have these" : "Worth collecting if you have them"}
          </h4>
          <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-body text-ink-2">
            {component.intakePrompts.map((prompt) => (
              <li key={prompt.id}>{prompt.text}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {component.otherUsefulRecords && component.otherUsefulRecords.length > 0 ? (
        <details className="text-body text-ink-2" data-testid="other-useful-records">
          <summary className="cursor-pointer text-small font-medium text-ink">
            Other records sometimes useful ({component.otherUsefulRecords.length})
          </summary>
          <ul className="m-0 mt-2 list-none p-0">
            {component.otherUsefulRecords.map((record) => (
              <li key={record.label} className="py-1">
                <span className="text-ink">{record.label}</span>
                {record.plainLabel ? <span className="block text-small text-ink-3">{record.plainLabel}</span> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {interactive && (customer ? customerAsk.length > 0 || askLater.length > 0 : professionalAsk.length > 0) ? (
        <div className="flex flex-wrap items-center gap-3">
          {customer ? (
            <>
              <button
                type="button"
                className={COMPACT_PRIMARY_BUTTON_CLASS}
                data-action="draftRequest"
                data-testid="copy-request-letter"
                onClick={() => void copyDraft()}
              >
                {copied ? "Copied" : `Copy a request letter (${selected.size} ${selected.size === 1 ? "paper" : "papers"})`}
              </button>
              <button
                type="button"
                className={COMPACT_SECONDARY_BUTTON_CLASS}
                data-testid="preview-request-letter"
                aria-expanded={preview}
                onClick={() => setPreview((open) => !open)}
              >
                Preview
              </button>
              {preview ? (
                <div className="mt-1 w-full max-w-[680px] rounded-[12px] border border-line-strong px-4 py-3.5 text-[14px] leading-[1.55] text-ink-2" data-testid="request-letter">
                  {draftRequestPlainText(parts.items.map((item) => ({ ...item, why: customerWhy(item) })), selected)}
                </div>
              ) : null}
            </>
          ) : holderGroups.length === 0 ? (
            <button
              type="button"
              className="inline-flex min-h-11 min-w-0 max-w-full items-center justify-center whitespace-normal rounded-control border border-line bg-paper px-4 text-center text-body font-medium text-ink hover:bg-mist"
              data-action="draftRequest"
              onClick={() => void copyDraft()}
            >
              {copied ? "Copied" : "Copy a request you can send"}
            </button>
          ) : (
            holderGroups.map((holder) => (
              <button
                key={holder}
                type="button"
                className="inline-flex min-h-11 min-w-0 max-w-full items-center justify-center whitespace-normal rounded-control border border-line bg-paper px-4 text-center text-body font-medium text-ink hover:bg-mist"
                data-action="draftRequest"
                data-holder={holder}
                onClick={() => void copyDraft(holder)}
              >
                {copied ? "Copied" : `Copy request to ${holder}`}
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

const PROFESSIONAL_ASK_CAP = 10;

function customerMode(item: DocumentRequestItem): "ask" | "ifYouHaveIt" | "never" {
  const mode = item.customerRequest?.mode;
  if (mode === "ask" || mode === "ifYouHaveIt" || mode === "never") return mode;
  return "ask";
}

function customerPriority(item: DocumentRequestItem): number {
  const priority = item.customerRequest?.priority;
  return priority === 1 || priority === 2 || priority === 3 ? priority : 3;
}

function customerWhy(item: DocumentRequestItem): string {
  return (item.customerRequest?.why ?? "").trim();
}

function sortCustomerAsk(items: readonly DocumentRequestItem[]): DocumentRequestItem[] {
  return [...items].sort((a, b) => {
    const mentioned = a.basis.type === "MENTIONED" ? 0 : 1;
    const otherMentioned = b.basis.type === "MENTIONED" ? 0 : 1;
    return mentioned - otherMentioned || customerPriority(a) - customerPriority(b) || (a.packOrder ?? Number.MAX_SAFE_INTEGER) - (b.packOrder ?? Number.MAX_SAFE_INTEGER);
  });
}

function defaultSelectedIds(customer: boolean, items: readonly DocumentRequestItem[]): string[] {
  if (!customer) return sortCustomerAsk(items.filter((item) => customerMode(item) !== "never")).map((item) => item.id);
  return sortCustomerAsk(items.filter((item) => customerMode(item) === "ask")).map((item) => item.id);
}

function ProfessionalAskList({
  items,
  listId,
  interactive,
  selected,
  onToggle,
}: {
  items: readonly DocumentRequestItem[];
  listId: string;
  interactive: boolean;
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
}) {
  const first = items.slice(0, PROFESSIONAL_ASK_CAP);
  const rest = items.slice(PROFESSIONAL_ASK_CAP);
  return (
    <>
      <RequestGroup title="Ask now" items={first} listId={listId} interactive={interactive} selected={selected} onToggle={onToggle} />
      {rest.length > 0 ? (
        <details className="text-body text-ink" data-testid="more-records">
          <summary className="cursor-pointer text-small font-medium text-ink">More records ({rest.length})</summary>
          <div className="mt-2">
            <RequestGroup
              title="More records"
              items={rest}
              listId={`${listId}-more`}
              interactive={interactive}
              selected={selected}
              onToggle={onToggle}
              hideHeading
            />
          </div>
        </details>
      ) : null}
    </>
  );
}

function CustomerAskList({
  items,
  listId,
  interactive,
  selected,
  onToggle,
}: {
  items: readonly DocumentRequestItem[];
  listId: string;
  interactive: boolean;
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
}) {
  return (
    <RequestGroup
      title="Ask for these now"
      items={items}
      listId={listId}
      interactive={interactive}
      selected={selected}
      onToggle={onToggle}
      customer
      dot="now"
    />
  );
}

function RequestGroup({
  title,
  items,
  listId,
  interactive,
  selected,
  onToggle,
  later = false,
  customer = false,
  hideHeading = false,
  dot,
}: {
  title: string;
  items: readonly DocumentRequestItem[];
  listId: string;
  interactive: boolean;
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
  later?: boolean;
  customer?: boolean;
  hideHeading?: boolean;
  dot?: "now" | "later";
}) {
  return (
    <section className="flex flex-col gap-2" aria-labelledby={hideHeading ? undefined : listId}>
      {hideHeading ? null : (
        <h4 id={listId} className="m-0 flex items-center gap-2 text-[14px] font-semibold text-ink">
          {dot === "now" ? (
            <span aria-hidden className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-todo-bg"><span className="h-1.5 w-1.5 rounded-full bg-todo-fg" /></span>
          ) : dot === "later" ? (
            <span aria-hidden className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-mist"><span className="h-1.5 w-1.5 rounded-full bg-ink-3" /></span>
          ) : (
            <span aria-hidden className="inline-block h-2 w-2 shrink-0 rounded-pill bg-coral" />
          )}
          {title}
        </h4>
      )}
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {items.map((item) => (
          <li key={item.id} className={customer ? "flex gap-3 border-b border-line py-3" : "flex flex-col gap-1.5 rounded-input border border-line bg-paper p-3"} data-row-id={item.id} data-kind={item.kind}>
            {interactive && (item.kind === "REQUESTABLE_DOCUMENT" || (customer && item.kind === "FUTURE_RECORD")) ? (
              <label className={`flex min-h-11 items-start gap-3 ${customer ? "" : "items-center"}`}>
                <input
                  type="checkbox"
                  className={customer ? "mt-0.5 h-5 w-5 shrink-0 accent-blue-deep" : "h-4 w-4 shrink-0 accent-cell"}
                  checked={selected.has(item.id)}
                  onChange={() => onToggle(item.id)}
                  aria-label={`Include ${item.title} in draft request`}
                />
                {customer ? (
                  <span>
                    <span className="block text-[16px] font-medium text-ink">{item.title}</span>
                    {customerWhy(item) ? <span className="block text-[14px] text-ink-2">{customerWhy(item)}</span> : null}
                    {capitalHolder(item.holder) ? <span className="mt-0.5 block text-[13px] text-ink-3">{capitalHolder(item.holder)} has it</span> : null}
                  </span>
                ) : (
                  <span className="font-medium text-ink">{item.title}</span>
                )}
              </label>
            ) : (
              <span className="font-medium text-ink">{item.title}</span>
            )}
            {customer && interactive && (item.kind === "REQUESTABLE_DOCUMENT" || item.kind === "FUTURE_RECORD") ? null : (
            <div className="flex min-w-0 flex-col gap-1.5">
              {item.nameLine && !customer ? <span className="text-small text-ink-3">{item.nameLine}</span> : null}
              {!later && !customer ? (
                <>
                  <RequestWhy title={item.title} why={item.why} />
                  <BasisTag item={item} />
                  {capitalHolder(item.holder) ? (
                    <span className="text-small text-ink-3">Who has it: {capitalHolder(item.holder)}</span>
                  ) : null}
                </>
              ) : !later ? (
                <>
                  {customerWhy(item) ? <span className="text-body text-ink-2">{customerWhy(item)}</span> : null}
                  {item.nameLine ? <span className="text-small text-ink-3">{item.nameLine}</span> : null}
                  {capitalHolder(item.holder) ? (
                    <span className="text-small text-ink-3">Who has it: {capitalHolder(item.holder)}</span>
                  ) : null}
                </>
              ) : (
                <span className="text-body text-ink-2">
                  {item.when ? `Expected: ${item.when}` : showWhy(item.title, item.why) ? item.why : null}
                </span>
              )}
            </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
