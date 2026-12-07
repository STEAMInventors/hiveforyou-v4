"use client";

import type { CoverageGap, StudyRevisionFormat, StudyView as StudyViewData, StudyViewSources } from "@hiveforyou/contracts";
import Link from "next/link";
import type { ReactNode } from "react";

import { QUIET_LINK_CLASS } from "@/components/button-classes";
import { hiveStudyPath } from "@/lib/hive-routes";

import { StudyReport } from "./StudyReport";
import type { ReportGridAlign } from "./report-layout";
import type { StudyWorkspaceSurface } from "./study-surface";

type StudyViewProps = {
  hiveId: string;
  /** Revisions saved before this field existed are `investigation-1`. */
  revisionFormat: StudyRevisionFormat | undefined;
  view: StudyViewData | null;
  sources: StudyViewSources | null;
  revisionNumber?: number;
  coverageGaps?: readonly CoverageGap[];
  documentPages?: Readonly<Record<string, number>>;
  revisionActions?: ReactNode;
  workspaceSurface?: StudyWorkspaceSurface;
  /** Engine, Domain Pack edition, and revision status. Omitted when the page has not resolved them. */
  identityLine?: string | null;
  /** Hive pages are left-aligned under the shared frame. */
  align?: ReportGridAlign;
};

const NOTICE_CLASS = "flex flex-col gap-3 rounded-input border border-line bg-paper p-5 sm:p-7";
const NOTICE_HEADING = "m-0 font-brand text-section font-semibold text-ink";

/**
 * The study tab: the canonical study of the current revision in the report layout, without the
 * audience switch or narrative. Every row and value links to the original physical page.
 */
export function StudyView({
  hiveId,
  revisionFormat,
  view,
  sources,
  revisionNumber,
  coverageGaps,
  documentPages,
  revisionActions,
  workspaceSurface,
  identityLine,
  align = "start",
}: StudyViewProps) {
  const identity = identityLine ? (
    <p className="m-0 text-small text-ink-3" data-testid="study-revision-identity">
      {identityLine}
    </p>
  ) : null;
  if (revisionFormat !== "canonical-study-1") {
    return (
      <section role="status" className={NOTICE_CLASS} data-testid="study-legacy-notice">
        {identity}
        <h2 className={NOTICE_HEADING}>This study was built the earlier way</h2>
        {typeof revisionNumber === "number" ? (
          <p className="m-0 text-meta text-ink-3" data-testid="accepted-study-revision">
            Accepted study revision {revisionNumber}. Earlier revisions and their reports stay.
          </p>
        ) : null}
        <p className="m-0 max-w-prose text-body text-ink-2">
          Rebuild it to see it in the new study view. Rebuild uses the pages already read; earlier revisions and their
          reports stay.
        </p>
        <Link
          href={hiveStudyPath(hiveId)}
          className={QUIET_LINK_CLASS}
          data-testid="study-legacy-rebuild"
        >
          Open the Study page to rebuild.
        </Link>
      </section>
    );
  }
  if (!view) {
    return (
      <section role="alert" className={NOTICE_CLASS} data-testid="study-view-unavailable">
        {identity}
        <h2 className={NOTICE_HEADING}>Study layout isn&apos;t available</h2>
        <p className="m-0 max-w-prose text-body text-ink-2">
          We couldn&apos;t build this page from your accepted study. Try again from Documents, or contact support if it keeps
          happening.
        </p>
        <Link
          href={hiveStudyPath(hiveId)}
          className={QUIET_LINK_CLASS}
          data-testid="study-view-retry-documents"
        >
          Open the Study page to rebuild.
        </Link>
      </section>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {identity}
      <StudyReport
        hiveId={hiveId}
        view={view}
        sources={sources}
        header={{ kind: "study", revisionNumber: revisionNumber ?? null }}
        coverageGaps={coverageGaps}
        documentPages={documentPages}
        revisionActions={revisionActions}
        showStateBar={false}
        workspaceSurface={workspaceSurface}
        align={align}
      />
    </div>
  );
}
