// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import type { StudyViewPackSection } from "@hiveforyou/contracts";
import { afterEach, describe, expect, it } from "vitest";

import { PackReportSections } from "./PackReportSections";

afterEach(() => cleanup());

const section: StudyViewPackSection = {
  order: 1,
  heading: "What the numbers say",
  paragraphs: [],
  blocks: [
    {
      name: "computed",
      rows: [
        {
          id: "calculation:C1",
          label: "Counted difference",
          statement: "8 items",
          status: "COMPUTED",
          values: [],
        },
      ],
    },
  ],
};

describe("calculation rows", () => {
  it("shows the stored value", () => {
    const view = render(
      <PackReportSections
        sections={[section]}
        customer={false}
        sentenceChips={() => []}
        documentDate={() => null}
        unreadableIds={new Set()}
        pageCountFor={() => undefined}
      />,
    );
    expect(view.getByTestId("report-calculations").textContent).toContain("Counted difference");
    expect(view.getByTestId("report-calculations").textContent).toContain("8 items");
  });
});
