"use client";

import { WORKSPACE_SECONDARY } from "@/components/button-classes";

/** One error for every hive section. The message is fixed; no raw error text. */
export function HiveSectionError({
  reset,
  correlationId = null,
}: {
  reset: () => void;
  correlationId?: string | null;
}) {
  return (
    <section role="alert" className="flex flex-col items-start gap-3" data-testid="hive-section-error">
      <h2 className="m-0 font-brand text-[20px] font-semibold text-ink">This page didn&apos;t load.</h2>
      <button type="button" className={WORKSPACE_SECONDARY} onClick={() => reset()}>
        Try again
      </button>
      {correlationId ? <p className="m-0 text-[13px] text-ink-3">Reference {correlationId}</p> : null}
    </section>
  );
}
