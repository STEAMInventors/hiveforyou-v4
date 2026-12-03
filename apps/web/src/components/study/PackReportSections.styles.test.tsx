// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import type { StudyViewPackSection } from "@hiveforyou/contracts";
import { afterEach, describe, expect, it } from "vitest";

import { PackReportSections } from "./PackReportSections";
import { ShowSourcesProvider } from "./show-sources";

afterEach(() => cleanup());

function section(style: "plain" | "numbered" | "list", general = false): StudyViewPackSection {
  return {
    order: 1,
    heading: "Before the meeting",
    paragraphStyle: style,
    paragraphs: [
      {
        sentences: [
          general
            ? { text: "Ask for the draft.", factIds: [], kind: "general" as const }
            : { text: "Ask for the draft.", factIds: [], generated: true },
        ],
      },
    ],
    blocks: [],
  };
}

const props = {
  customer: true,
  sentenceChips: () => [],
  documentDate: () => null,
  unreadableIds: new Set<string>(),
  pageCountFor: () => undefined,
};

describe("report paragraph styles", () => {
  it("renders numbered items, a list, and plain paragraphs", () => {
    const numbered = render(<PackReportSections sections={[section("numbered")]} {...props} />);
    expect(numbered.getByTestId("report-numbered").tagName).toBe("OL");
    expect(numbered.getByTestId("report-paragraph").tagName).toBe("LI");
    cleanup();

    const list = render(<PackReportSections sections={[section("list")]} {...props} />);
    expect(list.getByTestId("report-list").tagName).toBe("UL");
    cleanup();

    const plain = render(<PackReportSections sections={[section("plain")]} {...props} />);
    expect(plain.getByTestId("report-paragraph").tagName).toBe("P");
    expect(plain.queryByTestId("report-numbered")).toBeNull();
    expect(plain.queryByTestId("report-list")).toBeNull();
    cleanup();

    const printed = render(
      <PackReportSections
        sections={[
          { ...section("numbered"), order: 1, heading: "What is missing" },
          { ...section("list"), order: 2, heading: "What happened" },
        ]}
        flat
        {...props}
      />,
    );
    expect(printed.getByTestId("report-numbered").tagName).toBe("OL");
    expect(printed.getByTestId("report-list").tagName).toBe("UL");
  });

  it("shows the general-advice chip only while sources are on", () => {
    const on = render(
      <ShowSourcesProvider show>
        <PackReportSections sections={[section("plain", true)]} {...props} />
      </ShowSourcesProvider>,
    );
    expect(on.getByTestId("general-advice-chip").textContent).toContain("General advice");
    expect(on.getByTestId("general-advice-chip").querySelector("a")).toBeNull();
    cleanup();

    const off = render(
      <ShowSourcesProvider show={false}>
        <PackReportSections sections={[section("plain", true)]} {...props} />
      </ShowSourcesProvider>,
    );
    expect(off.queryByTestId("general-advice-chip")).toBeNull();
    expect(off.getByText("Ask for the draft.")).toBeTruthy();
  });
});
