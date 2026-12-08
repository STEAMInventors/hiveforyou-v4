// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { SourceRef } from "./SourceRef";

afterEach(cleanup);

describe("SourceRef", () => {
  it("does not write an ellipsis into the chip text", () => {
    render(
      <SourceRef
        inert
        chip={{ sourceDocumentId: "doc-1", pageNumber: 1, shortLabel: "Savings account statement" }}
      />,
    );
    const chip = screen.getByTestId("source-ref");
    expect(chip.textContent).toContain("Savings account statement");
    expect(chip.textContent).not.toMatch(/\.\.\.|…/);
    const icon = chip.querySelector("svg");
    expect(icon?.getAttribute("width")).toBe("10");
    expect(icon?.getAttribute("height")).toBe("14");
    expect(icon?.getAttribute("viewBox")).toBe("16 1 68 98");
    expect(icon?.querySelectorAll("polygon")).toHaveLength(4);
  });
});