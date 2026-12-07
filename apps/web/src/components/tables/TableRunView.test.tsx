// @vitest-environment jsdom
import type { ExtractedCell, ExtractedTable, TableSpec } from "@hiveforyou/contracts";
import { validateTableSpec } from "@hiveforyou/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/hives/11111111-1111-4111-8111-111111111111/tables/run",
  useSearchParams: () => new URLSearchParams(),
}));

import { TableRunView } from "./TableRunView";

const HIVE = "11111111-1111-4111-8111-111111111111";
const RUN = "cccccccc-0000-4000-8000-000000000001";

function cell(overrides: Partial<ExtractedCell> & Pick<ExtractedCell, "status" | "display">): ExtractedCell {
  return {
    value: overrides.display,
    asWritten: null,
    sources: [],
    flags: [],
    ...overrides,
  };
}

function readySpec(): TableSpec {
  const validated = validateTableSpec({
    schema: "hive.table-spec/1",
    id: "payments",
    title: "Payments",
    rowIs: "one payment",
    shape: "party",
    columns: [
      { key: "payer", header: "Payer", type: "text", source: "read", required: true },
      { key: "amount", header: "Amount", type: "money", source: "read", required: true },
      { key: "big", header: "Big", type: "yesno", source: "computed", compute: { op: "at_least", column: "amount", value: 10 } },
    ],
    totals: [{ label: "Sum", column: "amount", op: "sum", where: null }],
  });
  if (!validated.ok) throw new Error(validated.errors.join("\n"));
  return validated.value;
}

function readyResult(spec: TableSpec): ExtractedTable {
  return {
    schema: "hive.extracted-table/1",
    specId: spec.id,
    specTitle: spec.title,
    specDigest: "sha256:abc",
    engineVersion: "table-engine/1",
    caseDate: null,
    columns: spec.columns.map((column) => ({ key: column.key, header: column.header, type: column.type, source: column.source })),
    rows: [
      {
        rowId: "r1",
        flags: [],
        sourceDocumentIds: ["doc-1"],
        cells: {
          payer: cell({
            status: "ok",
            display: "North",
            value: "North",
            asWritten: "NORTH",
            sources: [{ documentId: "doc-1", fileName: "notes.pdf", page: 2, quote: "paid by North" }],
          }),
          amount: cell({
            status: "conflict",
            display: "10.00",
            value: null,
            candidates: [
              { value: 10, display: "10.00", asWritten: "10", sources: [{ documentId: "doc-1", fileName: "notes.pdf", page: 2, quote: "amount 10" }] },
              { value: 12, display: "12.00", asWritten: "12", sources: [{ documentId: "doc-1", fileName: "notes.pdf", page: 3, quote: "amount 12" }] },
            ],
          }),
          big: cell({ status: "computed", display: "yes", value: "yes", flags: ["input_conflict:amount"] }),
        },
      },
      {
        rowId: "r2",
        flags: [],
        sourceDocumentIds: ["doc-1"],
        cells: {
          payer: cell({ status: "ok", display: "West", value: "West" }),
          amount: cell({ status: "empty", display: "", value: null }),
          big: cell({ status: "unparsed", display: "", value: null, asWritten: "maybe" }),
        },
      },
    ],
    totals: [{ label: "Sum", column: "amount", op: "sum", value: 10, rowsCounted: 1, rowsSkipped: 2 }],
    missing: [{ rowId: "r2", column: "amount" }],
    conflicts: [{ rowId: "r1", column: "amount" }],
    documents: [
      {
        documentId: "doc-1",
        fileName: "notes.pdf",
        documentDate: null,
        pagesRead: [1, 2],
        pagesUnread: [{ page: 4, reason: "too_dense" }],
        rowsFound: 2,
        status: "partly_unread",
      },
    ],
    stats: {
      rowsProposed: 3,
      rowsKept: 2,
      rowsMerged: 0,
      cellsProposed: 4,
      cellsKept: 3,
      droppedByReason: {},
      filteredOut: { "0": 1 },
      duplicatesInPart: 0,
    },
  };
}

function run(status: string) {
  return {
    id: RUN,
    specTitle: "Payments",
    status,
    caseDate: null,
    documentCount: 1,
    createdAt: "2026-12-06T20:41:00.000Z",
    updatedAt: "2026-12-06T20:41:00.000Z",
    finishedAt: "2026-12-06T20:42:00.000Z",
    errorMessage: null,
    progress: { documentsTotal: 2, documentsDone: 1, partsTotal: 4, partsDone: 1 },
    rowCount: 2,
    conflictCount: 1,
    missingCount: 1,
  };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("TableRunView", () => {
  it("stops polling once the run is ready", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ tableRun: run("SUCCEEDED"), result: null, spec: null }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<TableRunView hiveId={HIVE} initialRun={run("RUNNING")} initialResult={null} initialSpec={null} />);
    await vi.advanceTimersByTimeAsync(4000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(8000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("shows summary clauses, cell looks, the panel, unread pages, and skipped totals", async () => {
    const spec = readySpec();
    render(<TableRunView hiveId={HIVE} initialRun={run("SUCCEEDED")} initialResult={readyResult(spec)} initialSpec={spec} />);
    expect(screen.getByTestId("table-summary").textContent).toContain("2 rows from 1 of 1 documents.");
    expect(screen.getByRole("button", { name: /values disagree/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /required values are missing/ })).toBeTruthy();
    expect(screen.getByText("Missing")).toBeTruthy();
    expect(screen.getByText("2 values")).toBeTruthy();
    expect(screen.getByText(/too much on the page to read in one pass/)).toBeTruthy();
    expect(screen.getByText(/2 rows not counted: their value is missing, unreadable or in dispute/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "North" }));
    expect(await screen.findByTestId("cell-panel")).toBeTruthy();
    expect(screen.getByText(/paid by North/)).toBeTruthy();
    expect(screen.getAllByText(/notes.pdf/).length).toBeGreaterThan(0);
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "2 values" }));
    expect(await screen.findByText("The documents disagree:")).toBeTruthy();
    expect(screen.getByText(/amount 10/)).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "yes" }));
    expect((await screen.findAllByText(/Big is worked out/)).length).toBeGreaterThan(0);
    expect(screen.getByText(/could not be worked out because Amount is in dispute/)).toBeTruthy();
  });
});
