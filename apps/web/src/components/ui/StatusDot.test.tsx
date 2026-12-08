// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { StatusDot } from "./StatusDot";

afterEach(cleanup);

describe("StatusDot", () => {
  it("shows dot and label", () => {
    render(<StatusDot state="needs" />);
    expect(screen.getByText("To review")).toBeTruthy();
  });

  it("draws to review as a blue ring on ink text", () => {
    const { container } = render(<StatusDot state="needs" />);
    const ring = screen.getByTestId("status-ring");
    expect(ring.className).toContain("border-review-dot");
    expect(ring.className).not.toContain("bg-blue");
    expect(container.querySelector("[data-state='needs']")?.className).toContain("text-review-fg");
    expect(container.querySelector("[data-testid='status-dot']")).toBeNull();
  });

  it("leaves checked as plain text with no dot", () => {
    const { container } = render(<StatusDot state="checked" />);
    expect(screen.getByText("Checked")).toBeTruthy();
    expect(container.querySelector("[data-state='checked']")?.className).toContain("text-ink-2");
    expect(container.querySelector("[data-testid='status-dot']")).toBeNull();
    expect(container.querySelector("[data-testid='status-ring']")).toBeNull();
    expect(container.querySelector("[data-testid='status-check']")).toBeNull();
  });

  it("uses the parent to-do colours for missing", () => {
    const { container } = render(<StatusDot state="missing" audience="parent" />);
    const row = container.querySelector("[data-state='missing']");
    expect(row?.getAttribute("data-audience")).toBe("parent");
    expect(row?.className).toContain("bg-todo-bg");
    expect(row?.className).toContain("text-todo-fg");
    expect(container.querySelector("[data-testid='status-dot']")).toBeNull();
  });

  it("keeps a coral dot for a professional missing item", () => {
    const { container } = render(<StatusDot state="missing" audience="pro" />);
    expect(container.querySelector("[data-testid='status-dot']")).toBeTruthy();
    expect(container.querySelector("[data-state='missing']")?.className).toContain("text-coral-deep");
  });

  it("adds Received", () => {
    const { container } = render(<StatusDot state="received" />);
    expect(screen.getByText("Received")).toBeTruthy();
    expect(container.querySelector("[data-testid='status-dot']")).toBeNull();
  });
});
