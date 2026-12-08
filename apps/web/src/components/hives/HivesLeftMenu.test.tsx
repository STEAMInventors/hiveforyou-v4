// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HivesLeftMenu } from "./HivesLeftMenu";

afterEach(() => {
  cleanup();
});

describe("HivesLeftMenu", () => {
  it("marks the active queue with aria-current and data-queue", () => {
    const onSelect = vi.fn();
    render(
      <HivesLeftMenu
        firmName="Example Law Group"
        personLine="Priya Shah"
        queue="mine"
        counts={{ all: 7, clients: 1, mine: 2, unassigned: 1, own: 6, needs: 0, ready: 0 }}
        showMine
        showUnassigned
        showClients
        showYourOwn
        searchActive={false}
        onSelectQueue={onSelect}
      />,
    );
    const menu = screen.getByRole("navigation", { name: "Which hives" });
    expect(within(menu).getAllByRole("button").map((button) => button.textContent)).toEqual([
      "All7",
      "Clients1",
      "Your own6",
      "Mine2",
      "Unassigned1",
    ]);
    const mine = screen.getByRole("button", { name: /Mine/ });
    expect(mine.getAttribute("data-queue")).toBe("mine");
    expect(mine.getAttribute("aria-current")).toBe("page");
    fireEvent.click(screen.getByRole("button", { name: /Unassigned/ }));
    expect(onSelect).toHaveBeenCalledWith("unassigned");
  });
});
