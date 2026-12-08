"use client";

import { useStatusAudience } from "@/components/workspace/use-density";
import { STATE_LABEL, type DisplayState } from "@/components/study/status-state";

import { LeafCheck } from "./status-marks";

const WORD_CLASS: Record<string, string> = {
  needs: "text-review-fg",
  missing: "text-coral-deep",
  changed: "text-honey-deep",
  checked: "text-ink-2",
  uncertain: "text-honey-deep",
  duplicate: "text-honey-deep",
  received: "text-ink-2",
  grey: "text-ink-3",
};

const EXTRA_LABEL: Record<string, string> = {
  uncertain: "Uncertain",
  duplicate: "Duplicate",
  received: "Received",
  grey: "Not read yet",
};

const HONEY_DOT = new Set(["changed", "uncertain", "duplicate"]);
const QUIET = new Set(["checked", "received"]);

export type StatusDotState = DisplayState | "uncertain" | "duplicate" | "received" | "grey";
export type StatusAudience = "parent" | "pro";

export type StatusDotProps = {
  state: StatusDotState;
  label?: string;
  /** Parent missing uses the to-do colours. Professional missing stays coral. */
  audience?: StatusAudience;
  /** Status words inside a link stay ink, with an underline from the link, so they do not look like buttons. */
  linked?: boolean;
  /** A leaf check in a table column of states. Checked rows elsewhere have no mark. */
  scan?: boolean;
};

export function StatusDot({ state, label, audience, linked = false, scan = false }: StatusDotProps) {
  const fallback = useStatusAudience();
  const resolved = audience ?? fallback;
  const isCore = state === "needs" || state === "missing" || state === "changed" || state === "checked";
  const text = label ?? (isCore ? STATE_LABEL[state] : EXTRA_LABEL[state]);
  const parentMissing = state === "missing" && resolved === "parent";

  if (QUIET.has(state)) {
    return (
      <span
        className={`inline-flex items-center gap-1 whitespace-nowrap text-[12.5px] font-semibold ${linked ? "text-ink" : "text-ink-2"}`}
        data-state={state}
      >
        {scan && state === "checked" ? <LeafCheck /> : null}
        {text}
      </span>
    );
  }

  if (state === "needs") {
    return (
      <span
        className={`inline-flex items-center gap-[7px] whitespace-nowrap text-[12.5px] font-semibold text-review-fg ${linked ? "" : "rounded-pill bg-review-bg px-2 py-0.5"}`}
        data-state={state}
      >
        <span
          aria-hidden
          data-testid="status-ring"
          className="box-border inline-block size-[7px] shrink-0 rounded-full border-[1.5px] border-review-dot bg-transparent"
        />
        {text}
      </span>
    );
  }

  if (parentMissing) {
    return (
      <span
        className={`inline-flex items-center whitespace-nowrap text-[12.5px] font-semibold text-todo-fg ${linked ? "" : "rounded-pill bg-todo-bg px-2 py-0.5"}`}
        data-state={state}
        data-audience="parent"
      >
        {text}
      </span>
    );
  }

  const honeyDot = HONEY_DOT.has(state);
  return (
    <span
      className={`inline-flex items-center gap-[7px] whitespace-nowrap text-[12.5px] font-semibold ${linked ? "text-ink" : WORD_CLASS[state]}`}
      data-state={state}
    >
      {linked ? null : (
        <span
          aria-hidden
          data-testid="status-dot"
          className={`inline-block h-[7px] w-[7px] rounded-full ${honeyDot ? "bg-honey shadow-[0_0_0_1px_var(--ink-ring)]" : "bg-current"}`}
        />
      )}
      {text}
    </span>
  );
}
