"use client";

import Link from "next/link";
import { useMemo } from "react";

import { PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from "@/components/button-classes";
import { EvidenceViewerProvider, type SnapshotPage } from "@/components/study/EvidenceViewer";
import { StudyReport } from "@/components/study/StudyReport";
import { REPORT_PAPER } from "@/components/study/report-layout";
import { EXAMPLE_HIVE_COPY } from "@/content/example-hive";
import { GALLERY_REPORT_FIXTURE, GALLERY_REPORT_PRO_FIXTURE } from "@/dev/gallery/fixtures/gallery-report";
import { NEW_CLIENT_HIVE_PATH } from "@/lib/hive-routes";
import type { ExamplePageRecord } from "@/server/examples/load-example";

type ExampleHiveProps = {
  packId: string;
  title: string;
  pages: readonly ExamplePageRecord[];
};

function snapshotPages(pages: readonly ExamplePageRecord[], fallback: Map<string, SnapshotPage>): ReadonlyMap<string, SnapshotPage> {
  const map = new Map(fallback);
  for (const page of pages) {
    map.set(page.key, { text: page.text, src: page.src, mimeType: page.mimeType });
  }
  return map;
}

function fixturePages(): Map<string, SnapshotPage> {
  const map = new Map<string, SnapshotPage>();
  const rows = GALLERY_REPORT_FIXTURE.view.blocks.find((block) => block.name === "documents")?.rows ?? [];
  for (const row of rows) {
    const id = String(row.id ?? "").toLowerCase();
    if (!id) continue;
    const count = GALLERY_REPORT_FIXTURE.documentPages[row.id] ?? 1;
    for (let page = 1; page <= count; page += 1) {
      map.set(`${id}:${page}`, { text: "Example page.", mimeType: "text/plain" });
    }
  }
  return map;
}

/** The accepted study and both reports, with nothing to change. */
export function ExampleHive({ packId, title, pages }: ExampleHiveProps) {
  const customer = GALLERY_REPORT_FIXTURE;
  const professional = GALLERY_REPORT_PRO_FIXTURE;
  const pagesForChips = useMemo(() => snapshotPages(pages, fixturePages()), [pages]);

  return (
    <div className="min-h-dvh bg-paper text-ink" data-testid="example-hive" data-pack={packId}>
      <div className="border-b border-line bg-mist">
        <div className="mx-auto flex w-full max-w-[960px] flex-wrap items-center justify-between gap-3 px-4 py-3 min-[760px]:px-6">
          <p className="m-0 text-[14px] text-ink-2" data-testid="example-banner">
            {EXAMPLE_HIVE_COPY.banner}
          </p>
          <div className="flex flex-wrap gap-2">
            <Link href={NEW_CLIENT_HIVE_PATH} className={PRIMARY_BUTTON_CLASS}>
              {EXAMPLE_HIVE_COPY.startClient}
            </Link>
            <Link href={NEW_CLIENT_HIVE_PATH} className={SECONDARY_BUTTON_CLASS}>
              {EXAMPLE_HIVE_COPY.inviteClient}
            </Link>
          </div>
        </div>
      </div>
      <EvidenceViewerProvider hiveId={customer.hiveId} labels={new Map()} snapshotPages={pagesForChips} view={customer.view} sources={customer.sources}>
        <main className="mx-auto flex w-full max-w-[960px] flex-col gap-10 px-4 py-8 min-[760px]:px-6">
          <h1 className="m-0 font-brand text-[28px] font-semibold tracking-[-0.02em]">{title}</h1>
          <article className={REPORT_PAPER} data-print="report" data-testid="example-customer-report">
            <StudyReport
              hiveId={customer.hiveId}
              view={customer.view}
              sources={customer.sources}
              header={{
                kind: "report",
                audience: "CUSTOMER",
                fallbackTitle: title,
                revisionNumber: customer.revisionNumber,
                writtenAt: customer.writtenAt,
                currentRevisionNumber: customer.revisionNumber,
              }}
              coverageGaps={customer.coverageGaps}
              documentPages={customer.documentPages}
              flatInPaper
            />
          </article>
          <article className={REPORT_PAPER} data-print="report" data-testid="example-pro-report">
            <StudyReport
              hiveId={professional.hiveId}
              view={professional.view}
              sources={professional.sources}
              header={{
                kind: "report",
                audience: "PRO",
                fallbackTitle: title,
                revisionNumber: professional.revisionNumber,
                writtenAt: professional.writtenAt,
                currentRevisionNumber: professional.revisionNumber,
              }}
              coverageGaps={professional.coverageGaps}
              documentPages={professional.documentPages}
              flatInPaper
            />
          </article>
        </main>
      </EvidenceViewerProvider>
    </div>
  );
}
