// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { StudyViewValue } from "@hiveforyou/contracts";

import { WorkspaceChromeProvider } from "@/components/workspace/workspace-context";

import { bankruptcyC13StudyOnlyFixture } from "./fixtures/bankruptcy-c13";
import { readerCoverageStatus, StudyReport } from "./StudyReport";

afterEach(cleanup);

function coverageView() {
  const fixture = bankruptcyC13StudyOnlyFixture();
  const docId = fixture.view.blocks.find((block) => block.name === "documents")?.rows[0]?.id ?? "doc-missing";
  const value = (factId: string, page: number): StudyViewValue => ({
    factId,
    valueAsWritten: "noted",
    sourceRef: { sourceDocumentId: docId, pageNumber: page, quote: "quoted" },
  });
  return {
    fixture,
    view: {
      ...fixture.view,
      personaCoverageCard: [
        {
          audience: "customer" as const,
          questionId: "q-client",
          questionText: "Does the plan say what happens in May?",
          status: "covered",
          missing: "",
          values: [value("f1", 1), value("f1b", 1), value("f2", 2), value("f3", 3), value("f4", 4), value("f5", 5)],
        },
        {
          audience: "professional" as const,
          questionId: "q-pro",
          questionText: "Which objection is still open?",
          status: "partly",
          missing: "",
          values: [value("f6", 1)],
        },
        {
          audience: "customer" as const,
          questionId: "q-open",
          questionText: "Is the hearing date written down?",
          status: "not shown",
          missing: "",
          values: [],
        },
        {
          audience: "professional" as const,
          questionId: "q-raw",
          questionText: "Was this question assessed?",
          status: "NOT_ASSESSED",
          missing: "",
          values: [],
        },
      ],
    },
  };
}

function renderStudy(audience: "parent" | "pro" | "client") {
  const { fixture, view } = coverageView();
  return render(
    <WorkspaceChromeProvider audience={audience}>
      <StudyReport
        hiveId={fixture.hiveId}
        view={view}
        sources={fixture.sources}
        header={{ kind: "study", revisionNumber: 3 }}
        documentPages={fixture.documentPages}
      />
    </WorkspaceChromeProvider>,
  );
}

describe("reader coverage status", () => {
  it("maps the stored marks and the canonical statuses", () => {
    expect(readerCoverageStatus("covered")).toEqual({ label: "Answered", state: "checked" });
    expect(readerCoverageStatus("answered")).toEqual({ label: "Answered", state: "checked" });
    expect(readerCoverageStatus("ANSWERABLE")).toEqual({ label: "Answered", state: "checked" });
    expect(readerCoverageStatus("partly")).toEqual({ label: "Partly answered", state: "changed" });
    expect(readerCoverageStatus("PARTLY")).toEqual({ label: "Partly answered", state: "changed" });
    expect(readerCoverageStatus("not shown")).toEqual({ label: "Not answered yet", state: "missing" });
    expect(readerCoverageStatus("unanswered")).toEqual({ label: "Not answered yet", state: "missing" });
    expect(readerCoverageStatus("missing")).toEqual({ label: "Not answered yet", state: "missing" });
    expect(readerCoverageStatus("NOT_ANSWERABLE")).toEqual({ label: "Not answered yet", state: "missing" });
    expect(readerCoverageStatus("NOT_ASSESSED")).toEqual({ label: "Not answered yet", state: "missing" });
  });
});

describe("What each reader needs", () => {
  it("is hidden for the parent and client audience", () => {
    renderStudy("parent");
    expect(screen.queryByTestId("persona-coverage-card")).toBeNull();
    cleanup();
    renderStudy("client");
    expect(screen.queryByTestId("persona-coverage-card")).toBeNull();
    expect(screen.queryByText("CUSTOMER")).toBeNull();
  });

  it("uses reader names and mapped status words for a professional", () => {
    renderStudy("pro");
    const card = screen.getByTestId("persona-coverage-card");
    expect(card.textContent).toContain("Client");
    expect(card.textContent).toContain("Professional");
    expect(card.textContent).not.toMatch(/CUSTOMER/);
    expect(within(card).getByText("Answered").getAttribute("data-state")).toBe("checked");
    expect(within(card).getByText("Partly answered").getAttribute("data-state")).toBe("changed");
    const unanswered = within(card).getAllByText("Not answered yet");
    expect(unanswered).toHaveLength(2);
    for (const status of unanswered) expect(status.getAttribute("data-state")).toBe("missing");
    expect(within(card).queryByText("partly")).toBeNull();
    expect(within(card).queryByText("not shown")).toBeNull();
    expect(within(card).queryByText("NOT_ASSESSED")).toBeNull();
    expect(within(card).getByRole("heading", { name: "What each reader needs" })).toBeTruthy();
    expect(within(card).getByText("Does the plan say what happens in May?").className).toContain("text-[15px]");
    expect(within(card).getByTestId("source-chips-more").textContent).toBe("+1 more");
    const chips = within(card).getAllByTestId("source-ref");
    expect(chips).toHaveLength(5);
    for (const chip of chips) {
      const text = chip.textContent ?? "";
      expect(text.startsWith("·") || text.startsWith(" ·") || text.trimStart().startsWith("·")).toBe(false);
      expect(text).toMatch(/p\.\d/);
    }
  });
});
