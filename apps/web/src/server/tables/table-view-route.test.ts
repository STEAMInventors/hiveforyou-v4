import { validateTableSpec, type TableSpec } from "@hiveforyou/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { saveTableRunView, startTableRun } from "./tables";

const HIVE = "11111111-1111-4111-8111-111111111111";
const RUN = "cccccccc-0000-4000-8000-000000000001";
const FROM = "dddddddd-0000-4000-8000-000000000002";
const NEW = "eeeeeeee-0000-4000-8000-000000000003";
const REQUEST = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function specOf(columns: Record<string, unknown>[]): TableSpec {
  const validated = validateTableSpec({
    schema: "hive.table-spec/1",
    id: "payments",
    title: "Payments",
    rowIs: "one payment",
    shape: "party",
    columns,
  });
  if (!validated.ok) throw new Error(validated.errors.join("\n"));
  return validated.value;
}

const name = { key: "name", header: "Name", type: "text", source: "read", required: true };
const amount = { key: "amount", header: "Amount", type: "money", source: "read" };
const gone = { key: "gone", header: "Gone", type: "text", source: "read" };
const note = { key: "note", header: "Note", type: "text", source: "read" };

function view(columns: { key: string; header: string; visible?: boolean }[]) {
  return {
    schema: "hive.table-view/1",
    columns: columns.map((column) => ({ visible: true, ...column })),
    sort: null,
    wrap: false,
    excludedRows: ["s:kept"],
    picks: { "s:kept": { name: "Ada" } },
    dateFormat: "MDY",
    unpicked: "leave_out",
  };
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("saveTableRunView", () => {
  const spec = specOf([name, amount]);

  it("returns 200 and stores the normalized view", async () => {
    const rpc = vi.fn(async (fn: string) => {
      if (fn === "get_table_run") {
        return { data: { tableRun: { id: RUN }, spec, view: null, viewVersion: 1, result: null }, error: null };
      }
      return { data: { view: null, viewVersion: 2 }, error: null };
    });
    const result = await saveTableRunView(
      { rpc },
      {
        hiveId: HIVE,
        tableRunId: RUN,
        correlationId: REQUEST,
        rawBody: {
          viewVersion: 1,
          view: {
            ...view([{ key: "amount", header: "" }, { key: "name", header: "Who" }, { key: "nope", header: "Nope" }]),
            dateFormat: "ISO",
          },
        },
      },
    );
    expect(result.status).toBe(200);
    expect(result.body.viewVersion).toBe(2);
    const saved = rpc.mock.calls.find((call) => call[0] === "save_table_run_view")?.[1] as { p_view: { columns: { key: string; header: string }[]; dateFormat: string } };
    expect(saved.p_view.columns.map((column) => column.key)).toEqual(["amount", "name"]);
    expect(saved.p_view.columns.map((column) => column.header)).toEqual(["Amount", "Who"]);
    expect(saved.p_view.dateFormat).toBe("ISO");
    const returned = result.body.view as { columns: { header: string }[] };
    expect(returned.columns.map((column) => column.header)).toEqual(["Amount", "Who"]);
  });

  it("returns 409 with the current view", async () => {
    let reads = 0;
    const current = view([{ key: "name", header: "Latest" }, { key: "amount", header: "Amount" }]);
    const rpc = vi.fn(async (fn: string) => {
      if (fn === "get_table_run") {
        reads += 1;
        return {
          data: { tableRun: { id: RUN }, spec, view: reads === 1 ? null : current, viewVersion: reads === 1 ? 1 : 5, result: null },
          error: null,
        };
      }
      return { data: null, error: { message: "view_conflict" } };
    });
    const result = await saveTableRunView(
      { rpc },
      { hiveId: HIVE, tableRunId: RUN, correlationId: REQUEST, rawBody: { view: view([{ key: "name", header: "Who" }]), viewVersion: 1 } },
    );
    expect(result.status).toBe(409);
    expect(result.body.viewVersion).toBe(5);
    const returned = result.body.view as { columns: { header: string }[] };
    expect(returned.columns[0]?.header).toBe("Latest");
  });

  it("returns 404 when the table is missing", async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { message: "table_run_not_found" } }));
    const result = await saveTableRunView(
      { rpc },
      { hiveId: HIVE, tableRunId: RUN, correlationId: REQUEST, rawBody: { view: view([name]), viewVersion: 0 } },
    );
    expect(result.status).toBe(404);
  });
});

describe("startTableRun fromTableRunId", () => {
  const oldSpec = specOf([name, amount, gone]);
  const nextSpec = specOf([name, amount, note]);

  function client(conflict: boolean) {
    const calls: { fn: string; args: Record<string, unknown> }[] = [];
    const rpc = vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
      calls.push({ fn, args });
      if (fn === "start_table_run") return { data: { tableRun: { id: NEW }, created: true, cached: false }, error: null };
      if (fn === "get_table_run" && args.p_table_run_id === NEW) {
        return { data: { tableRun: { id: NEW }, spec: nextSpec, view: null, viewVersion: 0, result: null }, error: null };
      }
      if (fn === "get_table_run") {
        return {
          data: {
            tableRun: { id: FROM },
            spec: oldSpec,
            viewVersion: 4,
            result: null,
            view: view([
              { key: "name", header: "Person" },
              { key: "gone", header: "Removed" },
              { key: "amount", header: "Amount" },
            ]),
          },
          error: null,
        };
      }
      if (fn === "save_table_run_view") {
        return conflict ? { data: null, error: { message: "view_conflict" } } : { data: { view: args.p_view, viewVersion: 1 }, error: null };
      }
      return { data: null, error: { message: "unexpected" } };
    });
    return { rpc, calls };
  }

  it("keeps a renamed header, appends a new column, and drops a removed column", async () => {
    const { rpc, calls } = client(false);
    const result = await startTableRun(
      { rpc },
      {
        hiveId: HIVE,
        correlationId: REQUEST,
        rawBody: { spec: nextSpec, caseDate: null, requestId: REQUEST, fromTableRunId: FROM },
      },
    );
    expect(result.status).toBe(202);
    const saved = calls.find((call) => call.fn === "save_table_run_view");
    const columns = (saved?.args.p_view as { columns: { key: string; header: string; visible: boolean }[] }).columns;
    expect(saved?.args.p_expected_version).toBe(0);
    expect(saved?.args.p_table_run_id).toBe(NEW);
    expect(columns.map((column) => [column.key, column.header, column.visible])).toEqual([
      ["name", "Person", true],
      ["amount", "Amount", true],
      ["note", "Note", true],
    ]);
  });

  it("ignores a view conflict while carrying the view", async () => {
    const { rpc } = client(true);
    const result = await startTableRun(
      { rpc },
      {
        hiveId: HIVE,
        correlationId: REQUEST,
        rawBody: { spec: nextSpec, caseDate: null, requestId: REQUEST, fromTableRunId: FROM },
      },
    );
    expect(result.status).toBe(202);
    expect(result.tableRunId).toBe(NEW);
  });
});
