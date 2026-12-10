// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { EvidenceViewerProvider } from "@/components/study/EvidenceViewer";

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

  it("uses the known document name when the chip label is empty", () => {
    render(
      <EvidenceViewerProvider hiveId="h" labels={new Map([["doc-1", "IEP"]])} citationContexts={new Map()}>
        <SourceRef inert chip={{ sourceDocumentId: "doc-1", pageNumber: 1, shortLabel: "" }} />
      </EvidenceViewerProvider>,
    );
    const text = screen.getByTestId("source-ref").textContent ?? "";
    expect(text).toContain("IEP");
    expect(text).toContain("p.1");
    expect(text.trim().startsWith("·")).toBe(false);
  });

  it("skips a generic chip label and then a generic table name", () => {
    render(
      <EvidenceViewerProvider
        hiveId="h"
        labels={new Map([["doc-1", "Document"]])}
        chipLabels={new Map([["doc-1", "Written plan"]])}
        citationContexts={new Map()}
      >
        <SourceRef inert chip={{ sourceDocumentId: "doc-1", pageNumber: 2, shortLabel: "Document" }} />
      </EvidenceViewerProvider>,
    );
    expect(screen.getByTestId("source-ref").textContent).toContain("Written plan");
  });

  it("says Document when no name exists, and no chip text starts with a dot", () => {
    const { unmount } = render(
      <SourceRef inert chip={{ sourceDocumentId: "missing", pageNumber: 1, shortLabel: "   " }} />,
    );
    const bare = screen.getByTestId("source-ref").textContent ?? "";
    expect(bare).toContain("Document");
    expect(bare).toContain("p.1");
    unmount();

    render(
      <EvidenceViewerProvider hiveId="h" labels={new Map([["doc-1", "IEP"]])} citationContexts={new Map()}>
        <SourceRef inert chip={{ sourceDocumentId: "doc-1", pageNumber: 1, shortLabel: "" }} />
        <SourceRef inert chip={{ sourceDocumentId: "missing", pageNumber: 3 }} />
      </EvidenceViewerProvider>,
    );
    for (const chip of screen.getAllByTestId("source-ref")) {
      const text = chip.textContent ?? "";
      expect(text.startsWith("·") || text.startsWith(" ·") || text.trimStart().startsWith("·")).toBe(false);
    }
  });
});