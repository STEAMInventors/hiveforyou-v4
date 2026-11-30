// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import type { StudyViewPackSection, StudyViewRow } from "@hiveforyou/contracts";
import { afterEach, describe, expect, it } from "vitest";

import { PackReportSections } from "./PackReportSections";

afterEach(() => cleanup());

const ROWS: StudyViewRow[] = [
  {
    id: "abbr-504",
    label: "504",
    statement: "A different law from the one for plans.",
    values: [
      {
        factId: "",
        valueAsWritten: "Section 504 of the Rehabilitation Act",
        sourceRef: { sourceDocumentId: "", pageNumber: 0, quote: "" },
      },
    ],
  },
  {
    id: "abbr-OT",
    label: "OT",
    statement: "Help with hand skills, like writing, and everyday tasks.",
    values: [
      {
        factId: "",
        valueAsWritten: "Occupational therapy",
        sourceRef: { sourceDocumentId: "", pageNumber: 0, quote: "" },
      },
    ],
  },
];

function section(heading: string): StudyViewPackSection {
  return {
    order: 9,
    heading,
    paragraphs: [],
    blocks: [{ name: "abbreviations", rows: ROWS }],
  };
}

function renderTable(customer: boolean, heading: string) {
  return render(
    <PackReportSections
      sections={[section(heading)]}
      customer={customer}
      sentenceChips={() => []}
      documentDate={() => null}
      unreadableIds={new Set()}
      pageCountFor={() => undefined}
    />,
  );
}

describe("abbreviation tables", () => {
  it("prints a three-column customer table and a two-column professional table", () => {
    const customer = renderTable(true, "Short forms you'll see");
    const customerTable = customer.getByTestId("abbreviations-table");
    expect(customerTable.className).toContain("print:table");
    expect(customerTable.className).toContain("w-full");
    expect(within(customerTable).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual([
      "Short form",
      "Stands for",
      "What it means",
    ]);
    expect(within(customerTable).getByRole("rowheader", { name: "504" }).className).toContain("font-semibold");
    expect(within(customerTable).getAllByRole("row")[2]?.className).toContain("bg-mist");
    expect(customer.getByTestId("abbreviations-stack").className).toContain("print:hidden");
    expect(customer.getByTestId("abbreviations-stack").textContent).toContain("Help with hand skills");
    cleanup();

    const professional = renderTable(false, "Abbreviations");
    const professionalTable = professional.getByTestId("abbreviations-table");
    expect(professionalTable.className).toContain("print:table");
    expect(within(professionalTable).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual([
      "Short form",
      "Stands for",
    ]);
    expect(within(professionalTable).queryByRole("columnheader", { name: "What it means" })).toBeNull();
    expect(screen.queryByText("Help with hand skills, like writing, and everyday tasks.")).toBeNull();
  });
});
