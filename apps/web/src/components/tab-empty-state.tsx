import type { ReactNode } from "react";
import Link from "next/link";

import { WORKSPACE_PRIMARY } from "@/components/button-classes";
import { hiveDocumentsPath, hiveTablesPath } from "@/lib/hive-routes";
import type { UiAudience } from "@/lib/ui-words";

export type TabEmptyKind = "overview" | "documents" | "findings" | "timeline" | "report" | "tables" | "notes";

type TabEmptyStateProps = {
  kind: TabEmptyKind;
  /** Parent and client use "papers". Pro uses "documents". */
  audience?: UiAudience;
  hiveId?: string;
  /** Replaces the default action. Timeline, report, and notes have none unless this is set. */
  action?: ReactNode;
  testId?: string;
};

function proWords(audience: UiAudience): boolean {
  return audience === "pro";
}

function copyFor(kind: TabEmptyKind, audience: UiAudience): { title: string; body: string; actionLabel: string | null } {
  const add = proWords(audience) ? "Add documents" : "Add papers";
  if (kind === "overview" || kind === "documents") {
    const parentTitle = "Add your first paper";
    const proTitle = kind === "documents" ? "No documents yet" : "Add documents";
    return {
      title: proWords(audience) ? proTitle : parentTitle,
      body: "We read every page and tell you what's missing.",
      actionLabel: add,
    };
  }
  if (kind === "findings") {
    return {
      title: "Nothing to show yet",
      body: "This fills in once your papers are read.",
      actionLabel: add,
    };
  }
  if (kind === "timeline") {
    return {
      title: "No dates found yet",
      body: "Dates from your papers appear here in order.",
      actionLabel: null,
    };
  }
  if (kind === "report") {
    return {
      title: "No report yet",
      body: "Your report is written once your papers are read.",
      actionLabel: null,
    };
  }
  if (kind === "tables") {
    return {
      title: "No tables yet",
      body: "Build a table from this hive's documents. Every cell shows its page.",
      actionLabel: "New table",
    };
  }
  return {
    title: "No notes yet",
    body: "Notes here are seen only by your team.",
    actionLabel: null,
  };
}

export function TabEmptyState({ kind, audience = "pro", hiveId, action, testId }: TabEmptyStateProps) {
  const content = copyFor(kind, audience);
  const titleId = `empty-${kind}-title`;
  const defaultAction = action ?? defaultLink(kind, content.actionLabel, hiveId);

  return (
    <section aria-labelledby={titleId} className="flex flex-col items-start gap-3 py-2" data-testid={testId}>
      <h2 id={titleId} className="m-0 font-brand text-[20px] font-semibold text-ink">
        {content.title}
      </h2>
      <p className="m-0 max-w-prose text-[15px] leading-[1.55] text-ink-2">{content.body}</p>
      {defaultAction}
    </section>
  );
}

function defaultLink(kind: TabEmptyKind, label: string | null, hiveId: string | undefined): ReactNode {
  if (!label || !hiveId) return null;
  const href = kind === "tables" ? `${hiveTablesPath(hiveId)}/new` : hiveDocumentsPath(hiveId);
  return (
    <Link href={href} className={WORKSPACE_PRIMARY}>
      {label}
    </Link>
  );
}
