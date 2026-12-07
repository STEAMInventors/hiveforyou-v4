// @vitest-environment jsdom
import type { ExtractedCell, ExtractedTable, TableSpec } from "@hiveforyou/contracts";
import { validateTableSpec } from "@hiveforyou/contracts";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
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
  vi.restoreAllMocks();
});

function echoFetch() {
  return vi.fn(async (_url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) as { view?: unknown; viewVersion?: number } : {};
    return new Response(JSON.stringify({ view: body.view, viewVersion: (body.viewVersion ?? 0) + 1 }), { status: 200 });
  });
}

describe("TableRunView", () => {
  beforeEach(() => {
    push.mockReset();
    vi.stubGlobal("fetch", echoFetch());
  });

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

  function renderReady() {
    const spec = readySpec();
    render(<TableRunView hiveId={HIVE} initialRun={run("SUCCEEDED")} initialResult={readyResult(spec)} initialSpec={spec} />);
    return spec;
  }

  it("shows the export summary, marks, the panel, unread pages, and skipped totals", async () => {
    renderReady();
    expect(screen.getByTestId("table-summary").textContent).toContain("1 of 2 rows in the export");
    expect(screen.getByTestId("table-summary").textContent).toContain("1 document");
    expect(screen.getByRole("button", { name: /1 value to pick/ })).toBeTruthy();
    expect(screen.getByText("To pick")).toBeTruthy();
    expect(screen.getByText("Missing")).toBeTruthy();
    expect(screen.getByText("Unreadable")).toBeTruthy();
    expect(screen.getByText("2 values")).toBeTruthy();
    expect(screen.getByText("—")).toBeTruthy();
    expect(screen.getByText("maybe")).toBeTruthy();
    expect(screen.getByText(/Page 4 could not be read: too much on the page to read in one pass/)).toBeTruthy();
    expect(screen.getByTestId("table-totals").textContent).toContain("1 row not counted: 1 missing");
    fireEvent.click(screen.getByRole("button", { name: "North" }));
    expect(await screen.findByTestId("cell-panel")).toBeTruthy();
    expect(screen.getByText(/paid by North/)).toBeTruthy();
    expect(screen.getAllByText(/notes.pdf/).length).toBeGreaterThan(0);
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: /2 values/ }));
    expect(await screen.findByText("The documents disagree. Pick the value to export.")).toBeTruthy();
    expect(screen.getByText(/amount 10/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Use this" })[0]!);
    expect(screen.getByText("You picked this value")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "yes" }));
    expect((await screen.findAllByText(/Big is worked out/)).length).toBeGreaterThan(0);
    expect(screen.getByText(/could not be worked out because Amount is in dispute/)).toBeTruthy();
  });

  it("returns focus to the unreadable cell", async () => {
    renderReady();
    const button = screen.getByRole("button", { name: /maybe/ });
    fireEvent.click(button);
    expect(await screen.findByText(/Hive could not read this as a yes or no/)).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it("ticks only the rows the current chip shows and cycles sort", () => {
    renderReady();
    fireEvent.click(screen.getByRole("button", { name: "To pick 1" }));
    fireEvent.click(screen.getByLabelText("Include all shown rows"));
    fireEvent.click(screen.getByRole("button", { name: "All 2" }));
    expect((screen.getByLabelText("Include row 1 in the export") as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText("Include row 2 in the export") as HTMLInputElement).checked).toBe(true);
    const amount = () => screen.getByRole("columnheader", { name: "Amount" });
    expect(amount().getAttribute("aria-sort")).toBe("none");
    fireEvent.click(screen.getByRole("button", { name: "Amount" }));
    expect(amount().getAttribute("aria-sort")).toBe("ascending");
    fireEvent.click(screen.getByRole("button", { name: "Amount" }));
    expect(amount().getAttribute("aria-sort")).toBe("descending");
    fireEvent.click(screen.getByRole("button", { name: "Amount" }));
    expect(amount().getAttribute("aria-sort")).toBe("none");
  });

  it("keeps export counts when a chip or search hides rows", () => {
    renderReady();
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    const status = screen.getByTestId("export-status").textContent;
    expect(status).toContain("Exports 1 row.");
    expect(status).toContain("1 row left out until you pick a value");
    fireEvent.click(screen.getByRole("button", { name: "Missing 1" }));
    fireEvent.change(screen.getByLabelText("Filter rows"), { target: { value: "no such row" } });
    expect(screen.getByText("Showing 0 of 2 rows. Export includes every ticked row.")).toBeTruthy();
    expect(screen.getByTestId("export-status").textContent).toBe(status);
  });

  it("saves the view before download and when export settings change", async () => {
    const order: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { view: { dateFormat: string }; viewVersion: number };
      order.push("put");
      return new Response(JSON.stringify({ view: body.view, viewVersion: body.viewVersion + 1 }), { status: 200 });
    }));
    const original = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      const element = original(tag);
      if (tag === "a") element.click = () => order.push("click");
      return element;
    });
    renderReady();
    fireEvent.click(screen.getByLabelText("Include row 2 in the export"));
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    fireEvent.click(screen.getByRole("button", { name: /^CSV/ }));
    await waitFor(() => expect(order).toEqual(["put", "click"]));
    cleanup();
    order.length = 0;
    vi.useFakeTimers();
    renderReady();
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    fireEvent.click(screen.getByRole("button", { name: "YYYY-MM-DD" }));
    await vi.advanceTimersByTimeAsync(600);
    const body = JSON.parse(String(vi.mocked(fetch).mock.calls.at(-1)?.[1]?.body));
    expect(body.view.dateFormat).toBe("ISO");
  });

  it("shows, reorders, renames, resets, and rebuilds a column", async () => {
    const spec = renderReady();
    fireEvent.click(screen.getByRole("button", { name: "Columns" }));
    fireEvent.click(screen.getByRole("button", { name: "Move Payer down" }));
    const headers = screen.getAllByRole("columnheader").map((item) => item.textContent ?? "");
    const payerAt = headers.findIndex((text) => text.includes("Payer"));
    const amountAt = headers.findIndex((text) => text.includes("Amount"));
    expect(amountAt).toBeGreaterThanOrEqual(0);
    expect(amountAt).toBeLessThan(payerAt);
    fireEvent.click(screen.getByLabelText("Show Amount"));
    expect(screen.queryByRole("columnheader", { name: "Amount" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(screen.getByRole("columnheader", { name: "Amount" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Header for Payer"), { target: { value: "Who" } });
    expect(screen.getByRole("columnheader", { name: "Who" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Header for Payer"), { target: { value: "" } });
    fireEvent.blur(screen.getByLabelText("Header for Payer"));
    expect(screen.getByRole("columnheader", { name: "Payer" })).toBeTruthy();
    const drafted = {
      ...spec,
      columns: [...spec.columns, { key: "evaluator", header: "Evaluator", type: "text", source: "read" }],
    };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/drafts")) {
        const body = JSON.parse(String(init?.body)) as { request: string };
        expect(body.request).toBe("Add one column: evaluator name. Change nothing else.");
        return new Response(JSON.stringify({ spec: drafted }), { status: 200 });
      }
      if (init?.method === "POST") {
        return new Response(JSON.stringify({ tableRun: { id: "cccccccc-0000-4000-8000-000000000099" } }), { status: 202 });
      }
      const body = JSON.parse(String(init?.body ?? "{}"));
      return new Response(JSON.stringify({ view: body.view, viewVersion: 1 }), { status: 200 });
    }));
    fireEvent.change(screen.getByPlaceholderText("Describe the column, for example: evaluator's name"), { target: { value: "evaluator name" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByText("Evaluator")).toBeTruthy();
    expect(screen.getByText("Rebuilding reads the documents again. It can take a few minutes.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Rebuild with this column" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/hives/${HIVE}/tables/cccccccc-0000-4000-8000-000000000099`));
    const post = vi.mocked(fetch).mock.calls.find((call) => call[1]?.method === "POST" && String(call[0]).endsWith("/runs"));
    const posted = JSON.parse(String(post?.[1]?.body)) as { fromTableRunId?: string; spec?: { columns?: { key: string }[] } };
    expect(posted.fromTableRunId).toBe(RUN);
    expect(posted.spec?.columns?.some((column) => column.key === "evaluator")).toBe(true);
  });
});
