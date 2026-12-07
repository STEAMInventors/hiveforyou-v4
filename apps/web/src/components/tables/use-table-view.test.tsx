// @vitest-environment jsdom
import type { TableView } from "@hiveforyou/contracts";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useTableView } from "./use-table-view";

const HIVE = "11111111-1111-4111-8111-111111111111";
const RUN = "cccccccc-0000-4000-8000-000000000001";

const initial: TableView = {
  schema: "hive.table-view/1",
  columns: [{ key: "name", header: "Name", visible: true }],
  sort: null,
  wrap: false,
  excludedRows: [],
  picks: {},
  dateFormat: "MDY",
  unpicked: "leave_out",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function Probe() {
  const saved = useTableView(HIVE, RUN, initial, 1);
  return (
    <div>
      <button type="button" onClick={() => saved.update({ ...saved.view, wrap: !saved.view.wrap })}>change</button>
      <button type="button" onClick={() => saved.update({ ...saved.view, dateFormat: "ISO" })}>dates</button>
      <button type="button" onClick={() => { void saved.flush(); }}>flush</button>
      <span data-testid="wrap">{String(saved.view.wrap)}</span>
      <span data-testid="version">{String(saved.version)}</span>
      <span data-testid="dirty">{String(saved.dirty)}</span>
      <span data-testid="format">{saved.view.dateFormat}</span>
      {saved.toast ? <p data-testid="toast">{saved.toast}</p> : null}
    </div>
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useTableView", () => {
  it("saves 600 ms after the last change and keeps one request in flight", async () => {
    vi.useFakeTimers();
    let release: (() => void) | null = null;
    let calls = 0;
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      calls += 1;
      const body = JSON.parse(String(init?.body)) as { view: TableView; viewVersion: number };
      if (calls === 1) {
        return new Promise<Response>((resolve) => {
          release = () => resolve(json({ view: body.view, viewVersion: 2 }));
        });
      }
      return Promise.resolve(json({ view: body.view, viewVersion: 3 }));
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<Probe />);
    fireEvent.click(screen.getByRole("button", { name: "change" }));
    fireEvent.click(screen.getByRole("button", { name: "change" }));
    await vi.advanceTimersByTimeAsync(599);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).view.wrap).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "dates" }));
    await vi.advanceTimersByTimeAsync(600);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      release?.();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("version").textContent).toBe("3");
  });

  it("takes the server view on 409", async () => {
    vi.useFakeTimers();
    const server: TableView = { ...initial, wrap: false, dateFormat: "ISO" };
    vi.stubGlobal("fetch", vi.fn(async () => json({ view: server, viewVersion: 4 }, 409)));
    render(<Probe />);
    fireEvent.click(screen.getByRole("button", { name: "change" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(screen.getByTestId("toast").textContent).toBe("Someone else changed this table. Showing the latest.");
    expect(screen.getByTestId("wrap").textContent).toBe("false");
    expect(screen.getByTestId("format").textContent).toBe("ISO");
    expect(screen.getByTestId("version").textContent).toBe("4");
    expect(screen.getByTestId("dirty").textContent).toBe("false");
  });

  it("retries a network error once, then keeps the change dirty", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => {
      throw new Error("offline");
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<Probe />);
    fireEvent.click(screen.getByRole("button", { name: "change" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("toast").textContent).toBe("Your changes were not saved. Try again.");
    expect(screen.getByTestId("dirty").textContent).toBe("true");
    expect(screen.getByTestId("wrap").textContent).toBe("true");
  });

  it("flush saves immediately and resolves when the view is clean", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { view: TableView };
      return json({ view: body.view, viewVersion: 2 });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<Probe />);
    fireEvent.click(screen.getByRole("button", { name: "change" }));
    fireEvent.click(screen.getByRole("button", { name: "flush" }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("dirty").textContent).toBe("false");
    expect(screen.getByTestId("version").textContent).toBe("2");
  });
});
