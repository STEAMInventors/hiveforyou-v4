// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { GALLERY_REPORT_FIXTURE } from "@/dev/gallery/fixtures/gallery-report";

import { StudyReport } from "./StudyReport";

afterEach(() => {
  cleanup();
});

describe("StudyReport index and header", () => {
  it("puts the index before the report body and hides pack status on the customer report", () => {
    const view = {
      ...GALLERY_REPORT_FIXTURE.view,
      packMeta: {
        packTitle: "Example pack",
        packVersion: 1,
        verified: "draft",
        personaWho: { customer: "a parent" },
      },
    };
    const { container } = render(
      <StudyReport
        hiveId="11111111-1111-4111-8111-111111111111"
        view={view}
        sources={GALLERY_REPORT_FIXTURE.sources}
        header={{
          kind: "report",
          audience: "CUSTOMER",
          fallbackTitle: GALLERY_REPORT_FIXTURE.title,
          revisionNumber: 3,
          writtenAt: GALLERY_REPORT_FIXTURE.writtenAt,
          currentRevisionNumber: 3,
        }}
        coverageGaps={GALLERY_REPORT_FIXTURE.coverageGaps}
        documentPages={GALLERY_REPORT_FIXTURE.documentPages}
      />,
    );
    const root = container.querySelector("[data-testid='study-view']");
    expect(root?.className).toContain("lg:grid-cols-[minmax(0,1fr)_240px]");
    const disclosure = screen.getByTestId("report-index-disclosure");
    const index = screen.getByTestId("report-index");
    expect(disclosure.className).toContain("lg:hidden");
    expect(index.className).toContain("lg:sticky");
    expect(index.className).toContain("lg:top-[88px]");
    const body = root?.lastElementChild;
    expect(disclosure.compareDocumentPosition(body!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(index.compareDocumentPosition(body!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.queryByTestId("pack-reviewed-with")).toBeNull();
    expect(screen.getByTestId("report-header").textContent).not.toContain("draft");
    expect(screen.getByTestId("report-header").textContent).not.toContain("Example pack");
  });
});
