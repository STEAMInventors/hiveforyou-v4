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
    expect(chip.querySelector("svg")).toBeTruthy();
  });
});