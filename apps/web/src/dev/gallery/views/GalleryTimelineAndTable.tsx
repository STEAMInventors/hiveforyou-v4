"use client";

import { validateTableSpec, type ExtractedTable, type TableSpec } from "@hiveforyou/contracts";

import { TableRunView } from "@/components/tables/TableRunView";
import { HiveTimelinePanel } from "@/components/timeline/HiveTimelinePanel";
import { GALLERY_HIVE_ID } from "@/dev/gallery/fixtures/board-messages";
import { MEDICAID_FINDINGS } from "@/dev/gallery/fixtures/findings-gallery";

import { GalleryHiveChrome } from "../gallery-hive-chrome";

export function GalleryTimeline() {
  const rows = MEDICAID_FINDINGS.view?.blocks.find((block) => block.name === "timeline")?.rows ?? [];
  return (
    <GalleryHiveChrome titleSlug="timeline" section="timeline">
      <HiveTimelinePanel
        hiveId={GALLERY_HIVE_ID}
        staffDisplayName="Priya Shah"
        staffView
        viewerIsClient={false}
        studyAvailability={{ kind: "canonical" }}
        studyLoadError={null}
        timeline={rows}
        view={MEDICAID_FINDINGS.view}
        sources={MEDICAID_FINDINGS.sources}
        canonicalStudy={MEDICAID_FINDINGS.canonicalStudy}
        documentPages={MEDICAID_FINDINGS.documentPages}
      />
    </GalleryHiveChrome>
  );
}

const RUN_ID = "cccccccc-0000-4000-8000-0000000000c1";

function gallerySpec(): TableSpec {
  const validated = validateTableSpec({
    schema: "hive.table-spec/1",
    id: "payments",
    title: "Payments",
    rowIs: "one payment",
    shape: "party",
    columns: [
      { key: "payer", header: "Payer", type: "text", source: "read", required: true },
      { key: "amount", header: "Amount", type: "money", source: "read", required: true },
    ],
  });
  if (!validated.ok) throw new Error(validated.errors.join("\n"));
  return validated.value;
}

function galleryTable(spec: TableSpec): ExtractedTable {
  return {
    schema: "hive.extracted-table/1",
    specId: spec.id,
    specTitle: spec.title,
    specDigest: "sha256:gallery",
    engineVersion: "table-engine/1",
    caseDate: null,
    columns: spec.columns.map((column) => ({ key: column.key, header: column.header, type: column.type, source: column.source })),
    rows: [
      {
        rowId: "r1",
        flags: [],
        sourceDocumentIds: ["doc-1"],
        cells: {
          payer: {
            status: "ok",
            display: "North",
            value: "North",
            asWritten: "NORTH",
            sources: [{ documentId: "doc-1", fileName: "notes.pdf", page: 2, quote: "paid by North" }],
            flags: [],
          },
          amount: {
            status: "ok",
            display: "10.00",
            value: 10,
            asWritten: "10",
            sources: [{ documentId: "doc-1", fileName: "notes.pdf", page: 2, quote: "amount 10" }],
            flags: [],
          },
        },
      },
    ],
    totals: [],
    missing: [],
    conflicts: [],
    documents: [
      {
        documentId: "doc-1",
        fileName: "notes.pdf",
        documentDate: null,
        pagesRead: [1, 2],
        pagesUnread: [],
        rowsFound: 1,
        status: "rows",
      },
    ],
    stats: {
      rowsProposed: 1,
      rowsKept: 1,
      rowsMerged: 0,
      cellsProposed: 2,
      cellsKept: 2,
      droppedByReason: {},
      filteredOut: {},
      duplicatesInPart: 0,
    },
  };
}

export function GalleryTableRun() {
  const spec = gallerySpec();
  return (
    <GalleryHiveChrome titleSlug="table-run" section="tables">
      <TableRunView
        hiveId={GALLERY_HIVE_ID}
        initialRun={{
          id: RUN_ID,
          specTitle: "Payments",
          status: "SUCCEEDED",
          caseDate: null,
          documentCount: 1,
          createdAt: "2026-12-06T20:41:00.000Z",
          updatedAt: "2026-12-06T20:42:00.000Z",
          finishedAt: "2026-12-06T20:42:00.000Z",
          errorMessage: null,
          progress: { documentsTotal: 1, documentsDone: 1, partsTotal: 1, partsDone: 1 },
          rowCount: 1,
          conflictCount: 0,
          missingCount: 0,
        }}
        initialResult={galleryTable(spec)}
        initialSpec={spec}
      />
    </GalleryHiveChrome>
  );
}
