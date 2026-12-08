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
    expect(root?.className).toContain("min-[1024px]:grid-cols-[minmax(0,860px)_220px]");
    expect(root?.className).toContain("min-[1440px]:grid-cols-[minmax(0,920px)_220px]");
    const disclosure = screen.getByTestId("report-index-disclosure");
    const index = screen.getByTestId("report-index");
    expect(disclosure.className).toContain("min-[1024px]:hidden");
    expect(disclosure.className).toContain("no-print");
    expect(index.className).toContain("min-[1024px]:sticky");
    expect(index.className).toContain("no-print");
    const body = root?.lastElementChild;
    expect(disclosure.compareDocumentPosition(body!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(index.compareDocumentPosition(body!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.queryByTestId("pack-reviewed-with")).toBeNull();
    expect(screen.getByTestId("report-header").textContent).not.toContain("draft");
    expect(screen.getByTestId("report-header").textContent).not.toContain("Example pack");

    const printHeader = screen.getByTestId("report-print-header");
    expect(printHeader.querySelector("[data-testid='hive-mark']")).toBeTruthy();
    expect(printHeader.textContent).toContain("HiveForYou");
    expect(screen.getByTestId("report-print-footer").textContent).toMatch(
      /Prepared with HiveForYou · hiveforyou\.com · Printed /,
    );
    expect(container.querySelector("[data-testid='hive-left-menu']")).toBeNull();
    expect(container.querySelector("nav.side, [data-testid='hive-menu']")).toBeNull();
  });

  it("does not say 0 documents when the study has no documents array", () => {
    const fixture = GALLERY_REPORT_FIXTURE;
    const view = {
      ...fixture.view,
      blocks: fixture.view.blocks.filter((block) => block.name !== "documents"),
    };
    render(
      <StudyReport
        hiveId={fixture.hiveId}
        view={view}
        sources={null}
        header={{
          kind: "report",
          audience: "CUSTOMER",
          fallbackTitle: fixture.title,
          revisionNumber: 3,
          writtenAt: fixture.writtenAt,
        }}
        canonicalStudy={null}
        documentPages={{}}
      />,
    );
    const header = screen.getByTestId("report-header");
    expect(header.textContent).not.toContain("0 documents");
    expect(header.textContent).toMatch(/Checked Nov 6/);
    expect(header.textContent).not.toContain("Based on");
  });

  it("uses the hive's loaded document count when the study carries none", () => {
    const fixture = GALLERY_REPORT_FIXTURE;
    const view = {
      ...fixture.view,
      blocks: fixture.view.blocks.filter((block) => block.name !== "documents"),
    };
    render(
      <StudyReport
        hiveId={fixture.hiveId}
        view={view}
        sources={null}
        header={{
          kind: "report",
          audience: "CUSTOMER",
          fallbackTitle: fixture.title,
          revisionNumber: 3,
          writtenAt: fixture.writtenAt,
        }}
        canonicalStudy={null}
        documentPages={{}}
        hiveDocumentCount={4}
      />,
    );
    const header = screen.getByTestId("report-header").textContent ?? "";
    expect(header).toContain("Based on 4 documents");
    expect(header).not.toContain("0 documents");
    expect(header).toContain("checked Nov 6");
  });
});
