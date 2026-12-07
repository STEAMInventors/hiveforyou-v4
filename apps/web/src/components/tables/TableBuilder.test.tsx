// @vitest-environment jsdom
import { validateTableSpec } from "@hiveforyou/contracts";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/hives/11111111-1111-4111-8111-111111111111/tables/new",
  useSearchParams: () => new URLSearchParams(),
}));

import { TableBuilder } from "./TableBuilder";

const HIVE = "11111111-1111-4111-8111-111111111111";

const spec = {
  schema: "hive.table-spec/1",
  id: "payments",
  title: "Payments",
  rowIs: "one payment",
  shape: "party",
  columns: [
    { key: "payer", header: "Payer", type: "text", source: "read", required: true },
    { key: "amount", header: "Amount", type: "money", source: "read" },
  ],
  filters: [{ column: "amount", op: "at_least", value: 10, keepEmpty: false }],
};

afterEach(() => {
  cleanup();
  push.mockReset();
  vi.unstubAllGlobals();
});

describe("TableBuilder", () => {
  it("drafts a table and opens the review", async () => {
    const validated = validateTableSpec(spec);
    if (!validated.ok) throw new Error(validated.errors.join("\n"));
    let finish: (response: Response) => void = () => undefined;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; })));
    render(<TableBuilder hiveId={HIVE} />);
    fireEvent.change(screen.getByLabelText("What table do you need?"), { target: { value: "One row per payment received: date, payer, amount" } });
    fireEvent.click(screen.getByRole("button", { name: "Draft the table" }));
    expect(screen.getByText("This takes about 20 seconds.")).toBeTruthy();
    finish(new Response(JSON.stringify({ spec: validated.value, notes: ["One row is a payment."] }), { status: 200 }));
    expect(await screen.findByDisplayValue("Payments")).toBeTruthy();
    expect(screen.getByText("What Hive assumed:")).toBeTruthy();
  });

  it("uses a pasted spec", async () => {
    render(<TableBuilder hiveId={HIVE} />);
    fireEvent.click(screen.getByText("Paste a table spec (JSON)"));
    const boxes = screen.getAllByRole("textbox");
    fireEvent.change(boxes[1]!, { target: { value: JSON.stringify(spec) } });
    fireEvent.click(screen.getByRole("button", { name: "Use this spec" }));
    expect(await screen.findByDisplayValue("Payments")).toBeTruthy();
  });

  it("opens a copied spec from another run", () => {
    render(<TableBuilder hiveId={HIVE} initialSpec={spec} initialCaseDate={null} />);
    expect(screen.getByDisplayValue("Payments")).toBeTruthy();
    expect(screen.queryByLabelText("What table do you need?")).toBeNull();
  });

  it("removes a filtered column and says which rules went with it", async () => {
    render(<TableBuilder hiveId={HIVE} initialSpec={spec} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove Amount" }));
    expect((await screen.findByTestId("toast")).textContent).toContain("Also removed 1 rules that used Amount.");
    expect(screen.queryByDisplayValue("Amount")).toBeNull();
  });

  it("disables Build while the spec is invalid", async () => {
    render(<TableBuilder hiveId={HIVE} initialSpec={spec} />);
    fireEvent.change(screen.getByDisplayValue("Payments"), { target: { value: "" } });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Build table" })).toHaveProperty("disabled", true);
    });
    expect(screen.getByText("Fix these before building:")).toBeTruthy();
  });

  it("posts the spec and opens the new run", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ tableRun: { id: "cccccccc-0000-4000-8000-000000000001" } }), { status: 202 })));
    render(<TableBuilder hiveId={HIVE} initialSpec={spec} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Build table" })).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("button", { name: "Build table" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/hives/${HIVE}/tables/cccccccc-0000-4000-8000-000000000001`));
  });
});
