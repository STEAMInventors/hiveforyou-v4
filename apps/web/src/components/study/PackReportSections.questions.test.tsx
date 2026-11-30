// @vitest-environment jsdom
import { cleanup, render, within } from "@testing-library/react";
import type { StudyViewPackSection } from "@hiveforyou/contracts";
import { afterEach, describe, expect, it } from "vitest";

import { PackReportSections } from "./PackReportSections";

afterEach(() => cleanup());

const section: StudyViewPackSection = {
  order: 4,
  heading: "Questions to ask before you sign",
  paragraphs: [{ sentences: [{ text: "Start with this.", factIds: [], generated: true }] }],
  blocks: [
    {
      name: "questions",
      rows: [
        { id: "q1", statement: "When does the plan start?", values: [] },
        { id: "q2", statement: "How often will we hear about progress?", values: [] },
      ],
    },
  ],
};

describe("question lists", () => {
  it("renders one numbered item per question for both audiences", () => {
    for (const customer of [true, false]) {
      const view = render(
        <PackReportSections
          sections={[section]}
          customer={customer}
          sentenceChips={() => []}
          documentDate={() => null}
          unreadableIds={new Set()}
          pageCountFor={() => undefined}
        />,
      );
      const list = view.getByRole("list");
      expect(list.tagName).toBe("OL");
      expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
        "When does the plan start?",
        "How often will we hear about progress?",
      ]);
      expect(view.getByText("Start with this.")).toBeTruthy();
      cleanup();
    }
  });
});
