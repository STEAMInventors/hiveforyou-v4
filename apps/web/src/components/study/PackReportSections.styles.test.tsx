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

  it("shows Our read and Assessment with sources off, and basis chips only with sources on", () => {
    const judged: StudyViewPackSection = {
      order: 1,
      heading: "The short answer",
      paragraphs: [
        {
          sentences: [
            {
              text: "The goal keeps the gap the same.",
              factIds: ["F-1"],
              kind: "judgment",
              basis: [{ id: "referenceTable:oral-reading-fluency-norms", label: "Oral reading fluency norms" }],
            },
          ],
        },
      ],
      blocks: [],
    };
    const off = render(
      <ShowSourcesProvider show={false}>
        <PackReportSections sections={[judged]} {...props} />
      </ShowSourcesProvider>,
    );
    const label = off.getByTestId("judgment-label");
    expect(label.textContent).toBe("Our read:");
    expect(off.container.textContent).toContain("Our read: The goal keeps the gap the same.");
    expect(label.className).not.toContain("source-ref-screen");
    expect(off.queryByTestId("basis-chip")).toBeNull();
    cleanup();

    const on = render(
      <ShowSourcesProvider show>
        <PackReportSections sections={[judged]} {...props} customer={false} />
      </ShowSourcesProvider>,
    );
    expect(on.getByTestId("judgment-label").textContent).toBe("Assessment:");
    expect(on.container.textContent).toContain("Assessment: The goal keeps the gap the same.");
    const chip = on.getByTestId("basis-chip");
    expect(chip.textContent).toContain("Oral reading fluency norms");
    expect(chip.querySelector("a")).toBeNull();
    expect(chip.querySelector(".source-ref-print")?.textContent).toContain("Oral reading fluency norms");
  });

  it("hides an empty parent section and sets notes in the report prose", () => {
    const view = render(
      <PackReportSections
        parentLayout
        sections={[
          {
            order: 0,
            heading: "The short version",
            paragraphs: [{ sentences: [{ text: "Lead.", factIds: [], generated: true }] }],
            blocks: [],
          },
          {
            order: 1,
            heading: "What the testing found",
            paragraphs: [{ sentences: [{ text: "Unsourced.", factIds: [] }] }],
            blocks: [],
          },
          {
            order: 2,
            heading: "Before the meeting",
            paragraphs: [],
            blocks: [{ name: "general_notes", rows: [{ id: "n1", statement: "Bring a pen.", values: [] }] }],
          },
        ]}
        {...props}
      />,
    );
    expect(view.queryByRole("heading", { name: "What the testing found" })).toBeNull();
    expect(view.queryByRole("heading", { name: "The short version" })).toBeNull();
    const note = view.getByText("Bring a pen.");
    expect(note.className).toContain("text-[17px]");
    expect(note.className).toContain("leading-[1.65]");
    expect(note.className).toContain("max-w-[680px]");
  });

  it("renders a professional report with one list item per sentence, units, and an unspaced en dash", () => {
    const view = render(
      <ShowSourcesProvider show={false}>
        <PackReportSections
          sections={[
            {
              order: 1,
              heading: "Bottom line",
              paragraphStyle: "list",
              paragraphs: [
                {
                  sentences: [
                    { text: "The category in the file is SLD\u2013Reading.", factIds: [], generated: true },
                    {
                      text: "The goal keeps the gap the same.",
                      factIds: [],
                      kind: "judgment",
                      basis: [{ id: "calculation:C8", label: "Gap to typical reader at baseline" }],
                    },
                  ],
                },
              ],
              blocks: [
                {
                  name: "computed",
                  rows: [
                    {
                      id: "calculation:C8",
                      label: "Gap to typical reader at baseline",
                      statement: "8 words correct per minute",
                      status: "COMPUTED",
                      values: [],
                    },
                    {
                      id: "calculation:C4",
                      label: "Gain needed per week",
                      statement: "0.6 words correct per minute per week",
                      status: "COMPUTED",
                      values: [],
                    },
                  ],
                },
              ],
            },
            { order: 2, heading: "Documents to ask for", paragraphStyle: "plain", paragraphs: [], blocks: [] },
            { order: 3, heading: "What we could and couldn't check", paragraphStyle: "plain", paragraphs: [], blocks: [] },
            { order: 4, heading: "Abbreviations", paragraphStyle: "plain", paragraphs: [], blocks: [] },
          ]}
          {...props}
          customer={false}
        />
      </ShowSourcesProvider>,
    );
    const items = view.getByTestId("report-list").querySelectorAll("li");
    expect(items).toHaveLength(2);
    expect(items[1]?.textContent).toContain("Assessment: The goal keeps the gap the same.");
    expect(view.container.textContent).toContain("SLD\u2013Reading");
    expect(view.container.textContent).not.toContain(" \u2014 ");
    expect(view.container.textContent).toContain("8 words correct per minute");
    expect(view.container.textContent).toContain("0.6 words correct per minute per week");
    const headings = view.getAllByRole("heading").map((heading) => heading.textContent);
    expect(headings.at(-2)).toBe("What we could and couldn't check");
  });
});
