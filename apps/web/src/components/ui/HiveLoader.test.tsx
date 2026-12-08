// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HiveLoader } from "./HiveLoader";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("HiveLoader", () => {
  it("stays hidden until 300ms, then names the status and hides the mark", () => {
    vi.useFakeTimers();
    render(<HiveLoader label="Opening your hive…" />);
    expect(screen.queryByRole("status")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(screen.queryByRole("status")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Opening your hive…");
    expect(status.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });
});
