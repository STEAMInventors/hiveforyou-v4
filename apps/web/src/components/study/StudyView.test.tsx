// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CANONICAL_STUDY_SCHEMA, STUDY_VIEW_SCHEMA, buildStudyView, buildStudyViewSources, type DocumentRequestItem, type StudyView as StudyViewData } from "@hiveforyou/contracts";

import { bankruptcyC13Fixture, bankruptcyC13Revision4Fixture, bankruptcyC13StudyOnlyFixture } from "./fixtures/bankruptcy-c13";
import { legacyCanonicalGapsFixture } from "./fixtures/legacy-canonical-gaps";
import { mayaIepFixture } from "./fixtures/maya-iep";
import { MAYA_REVISION_1_ANCHOR_GAP, MAYA_REVISION_1_PROGRESS_GAP, mayaRevision1Fixture } from "./fixtures/maya-revision-1";
import { noAnchorHouseholdFixture } from "./fixtures/no-anchor-household";
import { studyDocumentMeta, studyDocumentRequestCount, studyStateCounts } from "./study-summary";
import { DocumentRequestList } from "./DocumentRequestList";
import { ShowSourcesProvider } from "./show-sources";
import { StudyReport, titleFromIntent } from "./StudyReport";
import { StudyView } from "./StudyView";

const HIVE_ID = "11111111-1111-4111-8111-111111111111";

afterEach(cleanup);

function renderReport(audience: "CUSTOMER" | "PRO", fixture = bankruptcyC13Fixture(audience), coverageGaps = fixture.coverageGaps) {
  return render(
    <StudyReport
      hiveId={fixture.hiveId}
      view={fixture.view}
      sources={fixture.sources}
      header={{ kind: "report", audience, fallbackTitle: fixture.title, revisionNumber: 3, writtenAt: fixture.writtenAt }}
      coverageGaps={coverageGaps}
      documentPages={fixture.documentPages}
    />,
  );
}

describe("StudyReport", () => {
  it("shows the same state counts for both audiences", () => {
    renderReport("CUSTOMER");
    const customer = screen.getAllByRole("link").filter((link) => link.closest('[data-testid="state-bar"]')).map((link) => link.textContent);
    cleanup();
    renderReport("PRO");
    const pro = screen.getAllByRole("link").filter((link) => link.closest('[data-testid="state-bar"]')).map((link) => link.textContent);
    expect(customer).toEqual([
      "4 issues to resolve",
      "2 documents would help complete this review",
      "6 changes from the original",
      "3 facts confirmed",
    ]);
    expect(pro).toEqual(customer);
  });

  it("renders the header from the intent and meta, and never shows a file name outside the evidence viewer", () => {
    renderReport("PRO");
    const header = screen.getByTestId("report-header");
    expect(within(header).getByRole("heading", { level: 2 }).textContent).toBe(
      "Will the amended plan be approved at the May hearing, and what could stop it?",
    );
    expect(header.textContent).toContain("Based on");
    expect(header.textContent).toContain("checked Nov 6");
    expect(header.textContent).not.toContain("You asked:");
    expect(document.body.textContent).not.toMatch(/\.pdf/);
    expect(
      screen.getAllByTestId("source-chip").every((chip) => {
        const visible = chip.querySelector(".source-ref-screen")?.textContent?.replace(/\s+/g, " ").trim() ?? "";
        return /^.+ · p\.\d+$/.test(visible);
      }),
    ).toBe(true);
  });

  it("shows You asked only when the question differs from the title, for both audiences", () => {
    renderReport("CUSTOMER");
    expect(screen.getByTestId("report-header").textContent).toContain("You asked:");
    cleanup();

    const customer = bankruptcyC13Fixture("CUSTOMER");
    render(
      <StudyReport
        hiveId={customer.hiveId}
        view={{ ...customer.view, intent: customer.title }}
        sources={customer.sources}
        header={{ kind: "report", audience: "CUSTOMER", fallbackTitle: customer.title, revisionNumber: 3, writtenAt: customer.writtenAt }}
        documentPages={customer.documentPages}
      />,
    );
    expect(screen.getByTestId("report-header").textContent).not.toContain("You asked:");
    cleanup();

    const pro = bankruptcyC13Fixture("PRO");
    render(
      <StudyReport
        hiveId={pro.hiveId}
        view={{ ...pro.view, intent: "Will the amended plan be approved? Tell me what could stop it." }}
        sources={pro.sources}
        header={{ kind: "report", audience: "PRO", fallbackTitle: pro.title, revisionNumber: 3, writtenAt: pro.writtenAt }}
        documentPages={pro.documentPages}
      />,
    );
    expect(screen.getByTestId("report-header").textContent).toContain("You asked:");
    expect(screen.getByRole("button", { name: "Print or save as PDF" })).toBeTruthy();
  });

  it("hides the in-card state bar when the report revision matches the current revision", () => {
    const fixture = bankruptcyC13Fixture("CUSTOMER");
    render(
      <StudyReport
        hiveId={fixture.hiveId}
        view={fixture.view}
        sources={fixture.sources}
        header={{
          kind: "report",
          audience: "CUSTOMER",
          fallbackTitle: fixture.title,
          revisionNumber: 3,
          writtenAt: fixture.writtenAt,
          currentRevisionNumber: 3,
        }}
        coverageGaps={fixture.coverageGaps}
        documentPages={fixture.documentPages}
      />,
    );
    expect(screen.queryByTestId("state-bar")).toBeNull();
  });

  it("shows “As of revision” when the displayed report is older than the current revision", () => {
    const fixture = bankruptcyC13Fixture("CUSTOMER");
    render(
      <StudyReport
        hiveId={fixture.hiveId}
        view={fixture.view}
        sources={fixture.sources}
        header={{
          kind: "report",
          audience: "CUSTOMER",
          fallbackTitle: fixture.title,
          revisionNumber: 2,
          writtenAt: fixture.writtenAt,
          currentRevisionNumber: 3,
        }}
        coverageGaps={fixture.coverageGaps}
        documentPages={fixture.documentPages}
      />,
    );
    expect(screen.getByText(/As of revision 2/)).toBeTruthy();
    expect(screen.getByTestId("state-bar")).toBeTruthy();
  });

  it("builds At a glance from code: the upcoming hearing, the first disagreement and the open items", () => {
    renderReport("PRO");
    const glance = document.getElementById("at-a-glance")!;
    const text = glance.textContent ?? "";
    expect(text).toContain("Upcoming in the documents");
    expect(text).toContain("May 14, 2026 · Confirmation hearing.");
    expect(text).toContain("Where documents disagree");
    expect(text).toContain("Gross monthly wages: the schedules report $4,850.00");
    expect(text).toContain("Open items4Cure of the mortgage arrearage through the plan");
  });

  it("shows one comparison card per conflict with the code-computed difference", () => {
    renderReport("PRO");
    const cards = screen.getAllByTestId("comparison-card");
    expect(cards).toHaveLength(2);
    expect(within(cards[0]!).getAllByTestId("comparison-value").map((node) => node.textContent)).toEqual(["$4,850.00", "$5,325.00"]);
    expect(within(cards[0]!).getByTestId("comparison-difference").textContent).toContain(
      "Difference: $475.00 · calculated from the two amounts above",
    );
    expect(within(cards[1]!).getByTestId("comparison-difference").textContent).toContain("$2,580.00");
  });

  it("strikes through replaced values and lists what to ask for", () => {
    renderReport("PRO");
    const superseded = document.querySelector('[data-row-id="S2"]') as HTMLElement;
    expect(within(superseded).getByText("Changed")).toBeTruthy();
    expect(within(superseded).getByTestId("changed-value").querySelector("s")?.textContent).toContain("$510.00 per month for 60 months");
    const ask = screen.getByTestId("document-request-list");
    expect(ask.textContent).toContain("2025 federal income tax return");
    expect(within(ask).getAllByTestId("source-chip").length).toBeGreaterThanOrEqual(1);
    expect(ask.textContent).toContain("Schedule D");
    expect(ask.textContent).toContain("to expect later");
    expect(screen.getByRole("heading", { name: "Later" })).toBeTruthy();
    expect(ask.textContent).toContain("Court ruling on confirmation");
    expect(document.getElementById("missing-documents")).not.toBeNull();
  });

  it("labels documents by kind, with month and year for the two plan versions, and plain roles", () => {
    renderReport("PRO");
    const table = screen.getByTestId("documents-table");
    const rows = within(table).getAllByRole("row").slice(1).map((row) => Array.from(row.children).map((cell) => cell.textContent));
    expect(rows).toEqual([
      ["Bankruptcy petition", "Supporting", "Mar 2, 2026", "35"],
      ["Repayment plan", "Main document, earlier version", "Mar 2, 2026", "2"],
      ["Trustee's objection", "Supporting", "Apr 10, 2026", "1"],
      ["Repayment plan (amended)", "Main document", "Apr 28, 2026", "2"],
      ["Employer pay summary", "Supporting", "Feb 27, 2026", "1"],
      ["Mortgage servicer letter", "Supporting", "Apr 2, 2026", "1"],
    ]);
  });

  it("starts customer sources off, keeps professional sources on, and parks chips on the paragraph", () => {
    window.localStorage.clear();
    renderReport("CUSTOMER");
    const toggle = screen.getByTestId("show-sources") as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(screen.queryAllByTestId("source-chip")).toHaveLength(0);
    fireEvent.click(toggle);
    expect(window.localStorage.getItem("hiveforyou.report-sources.CUSTOMER")).toBe("on");
    const paragraph = screen.getAllByTestId("report-paragraph")[0];
    expect(paragraph).toBeTruthy();
    expect(paragraph?.textContent).toContain("payment. It now");
    expect(within(paragraph!).getAllByTestId("source-chip").length).toBeGreaterThan(0);
    for (const sentence of within(paragraph!).getAllByTestId("study-sentence")) {
      expect(within(sentence).queryByTestId("source-chip")).toBeNull();
    }
    cleanup();
    window.localStorage.clear();
    renderReport("PRO");
    expect((screen.getByTestId("show-sources") as HTMLInputElement).checked).toBe(true);
    expect(screen.getAllByTestId("source-chip").length).toBeGreaterThan(0);
  });

  it("hides the customer counts line and keeps it on the professional report", () => {
    renderReport("CUSTOMER");
    expect(screen.getByTestId("document-request-list").textContent).not.toMatch(/documents to ask for|to expect later/);
    cleanup();
    renderReport("PRO");
    expect(screen.getByTestId("document-request-list").textContent).toMatch(/to ask for/);
  });

  it("shows five customer requests, then More you can ask for, with no rule text", () => {
    const items = [1, 2, 3, 4, 5, 6].map((n) => ({
      id: `D${n}`,
      kind: "REQUESTABLE_DOCUMENT" as const,
      title: `Paper ${n}`,
      why: `Rule text ${n}`,
      holder: "The office",
      holderType: "THIRD_PARTY" as const,
      basis: { type: n === 2 ? ("MENTIONED" as const) : ("USUALLY_EXPECTED" as const) },
      packOrder: n,
      customerRequest:
        n === 1
          ? { mode: "ask" as const, priority: 1 as const, why: "The school has to explain each decision in writing." }
          : undefined,
    }));
    items.push(
      {
        id: "never-1",
        kind: "REQUESTABLE_DOCUMENT" as const,
        title: "Enrollment form",
        why: "Rule text enrollment",
        holder: "The office",
        holderType: "THIRD_PARTY" as const,
        basis: { type: "USUALLY_EXPECTED" as const },
        customerRequest: { mode: "never" as const },
      },
      {
        id: "have-doc",
        kind: "REQUESTABLE_DOCUMENT" as const,
        title: "Private testing report",
        why: "Rule text private",
        holder: "The office",
        holderType: "THIRD_PARTY" as const,
        basis: { type: "USUALLY_EXPECTED" as const },
        customerRequest: { mode: "ifYouHaveIt" as const, priority: 2 as const, why: "If you had testing done outside school, add it." },
      },
    );
    render(
      <ShowSourcesProvider show={false}>
        <DocumentRequestList
          customer
          sentenceChips={() => []}
          component={{
            name: "DocumentRequestList",
            items,
            courtRecordCount: 0,
            intakePrompts: [{ id: "have-1", text: "A copy you already have" }],
          }}
        />
      </ShowSourcesProvider>,
    );
    const list = screen.getByTestId("document-request-list");
    expect(list.textContent).not.toMatch(/5 to ask for first/);
    expect(list.textContent).not.toMatch(/documents to ask for|Rule text|Usually part of a case|Enrollment form/);
    expect(screen.getByRole("heading", { name: "Ask for these now" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "If you have these" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "If you have these, add them to your hive" })).toBeTruthy();
    expect(screen.getByText("If you had testing done outside school, add it.")).toBeTruthy();
    expect(screen.getByTestId("if-you-have-these").textContent).not.toMatch(/Who has it/);
    const first = screen.getByRole("heading", { name: "Ask for these now" }).parentElement;
    const titles = [...(first?.querySelectorAll("li") ?? [])].map((item) => item.querySelector(".font-medium")?.textContent);
    expect(titles[0]).toBe("Paper 2");
    expect(titles[1]).toBe("Paper 1");
    expect(screen.queryByTestId("more-you-can-ask-for")).toBeNull();
    expect(list.querySelector('[data-row-id="D1"]')?.textContent).toContain("The office has it");
    expect(list.querySelector('[data-row-id="D1"]')?.textContent).toContain("The school has to explain each decision in writing.");
    const checks = screen.getAllByRole("checkbox");
    expect(checks.filter((box) => (box as HTMLInputElement).checked)).toHaveLength(6);
    expect(screen.getByTestId("copy-request-letter").textContent).toContain("6 papers");
    fireEvent.click(checks[0]!);
    expect(screen.getByTestId("copy-request-letter").textContent).toContain("5 papers");
  });

  it("shows ten professional records, then More records, and leaves out records marked never", () => {
    const items: DocumentRequestItem[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => ({
      id: `D${n}`,
      kind: "REQUESTABLE_DOCUMENT" as const,
      title: `Record ${n}`,
      why: `Rule text ${n}`,
      holder: "The office",
      holderType: "THIRD_PARTY" as const,
      basis: { type: "USUALLY_EXPECTED" as const },
      packOrder: n,
    }));
    items.push({
      id: "never-1",
      kind: "REQUESTABLE_DOCUMENT",
      title: "Revocation of consent",
      why: "Rule text revocation",
      holder: "The office",
      holderType: "THIRD_PARTY",
      basis: { type: "USUALLY_EXPECTED" },
      packOrder: 0,
      customerRequest: { mode: "never" },
    });
    render(
      <ShowSourcesProvider show={false}>
        <DocumentRequestList
          customer={false}
          sentenceChips={() => []}
          component={{ name: "DocumentRequestList", items, courtRecordCount: 0 }}
        />
      </ShowSourcesProvider>,
    );
    const list = screen.getByTestId("document-request-list");
    expect(list.textContent).not.toContain("Revocation of consent");
    expect(list.textContent).toContain("Rule text 1");
    const more = screen.getByTestId("more-records");
    expect(more.hasAttribute("open")).toBe(false);
    expect(more.textContent).toContain("More records (2)");
    const before = [...list.querySelectorAll("li")].filter((item) => !more.contains(item));
    expect(before).toHaveLength(10);
    expect(more.querySelectorAll("li")).toHaveLength(2);
  });

  it("shows the canonical study pack edition on the professional report", () => {
    const fixture = bankruptcyC13Fixture("PRO");
    render(
      <StudyReport
        hiveId={fixture.hiveId}
        view={{
          ...fixture.view,
          packMeta: {
            packTitle: "IEP review (US federal, IDEA Part B)",
            packVersion: 1,
            packEdition: "0.6.0",
            verified: "checked",
            personaWho: {},
          },
        }}
        sources={fixture.sources}
        header={{ kind: "report", audience: "PRO", fallbackTitle: fixture.title, revisionNumber: 3, writtenAt: fixture.writtenAt }}
        showStateBar={false}
      />,
    );
    expect(screen.getByTestId("pack-reviewed-with").textContent).toContain("(v0.6.0)");
  });

  it("keeps the source switch usable when storage throws", () => {
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    renderReport("CUSTOMER");
    const toggle = screen.getByTestId("show-sources") as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(() => fireEvent.click(toggle)).not.toThrow();
    expect(toggle.checked).toBe(true);
    getItem.mockRestore();
    setItem.mockRestore();
  });

  it("collapses the tables for Customer under one disclosure and keeps them expanded for Pro", () => {
    renderReport("CUSTOMER");
    const toggle = screen.getByTestId("see-details");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("establish-table").closest("[hidden]")).not.toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("establish-table").closest("[hidden]")).toBeNull();
    cleanup();

    renderReport("PRO");
    expect(screen.queryByTestId("see-details")).toBeNull();
    expect(screen.getByTestId("establish-table").closest("[hidden]")).toBeNull();
  });

  it("opens the details when the rail links to a collapsed section", () => {
    renderReport("CUSTOMER");
    const rail = screen.getByRole("complementary", { name: "In this report" });
    fireEvent.click(within(rail).getByRole("link", { name: "What happened when" }));
    expect(screen.getByTestId("see-details").getAttribute("aria-expanded")).toBe("true");
  });

  it("notes the missing anchor without listing it as missing, and picks the next due date as upcoming", () => {
    const fixture = noAnchorHouseholdFixture("CUSTOMER");
    renderReport("CUSTOMER", fixture);
    expect(document.getElementById("what-documents-establish")?.textContent).toContain("No single document governs this case");
    expect(screen.getByTestId("document-request-list").textContent).not.toContain("No single document governs");
    expect(document.querySelector('[data-upcoming="true"]')?.textContent).toContain("Insurance premium due.");
    expect(screen.getByTestId("comparison-difference").textContent).toContain("$82.00");
  });

  it("shows the read-problem notice and a coral role when a document could not be read", () => {
    const fixture = noAnchorHouseholdFixture("PRO");
    renderReport("PRO", fixture, [
      {
        key: "k",
        sourceDocumentId: "40e10002-0000-4000-8000-000000000002",
        fileName: "02_water_bill.pdf",
        reason: "NO_TEXT",
        pageNumbers: [],
        material: true,
      },
    ]);
    const notice = screen.getByTestId("read-problem-notice");
    expect(notice.textContent).toContain("Water bill could not be read.");
    expect(notice.textContent).toContain("1 page came back without text, so it is not part of this report.");
    expect(within(notice).getByRole("link", { name: "Upload a clearer copy" }).getAttribute("href")).toBe(
      "/hives/40e140e1-0000-4000-8000-000000000000/documents",
    );
    expect(within(notice).queryByTestId("source-chip")).toBeNull();
    expect(screen.getByTestId("missing-list").querySelector('[data-group="unreadable"]')?.textContent).toContain("Water bill");
    expect(screen.getByText("Could not be read", { selector: "td" })).toBeTruthy();
    expect(screen.getByText("2 documents would help complete this review")).toBeTruthy();
  });
});

describe("DocumentRequestList", () => {
  it("bankruptcy revision 4 lists 4 ask-now slots, 3 claims-register items, and 2 later", () => {
    const fixture = bankruptcyC13Revision4Fixture("PRO");
    render(
      <StudyReport
        hiveId={fixture.hiveId}
        view={fixture.view}
        sources={fixture.sources}
        header={{ kind: "report", audience: "PRO", fallbackTitle: fixture.title, revisionNumber: 4, writtenAt: fixture.writtenAt }}
        documentPages={fixture.documentPages}
      />,
    );
    const list = screen.getByTestId("document-request-list");
    expect(list.querySelectorAll('[data-kind="REQUESTABLE_DOCUMENT"]')).toHaveLength(4);
    expect(list.querySelectorAll('[data-kind="FUTURE_RECORD"]')).toHaveLength(2);
    expect(screen.getByTestId("court-register-line").textContent).toContain("3 items");
    expect(screen.getByTestId("court-register-line").textContent).toContain("claims register");
    expect(screen.getByRole("heading", { name: "Documents we don't have" })).toBeTruthy();
  });

  it("renders statement-only legacy gaps as a plain list under the rebuild hint", () => {
    const fixture = legacyCanonicalGapsFixture();
    render(
      <StudyView
        hiveId={fixture.hiveId}
        revisionFormat="canonical-study-1"
        view={fixture.view}
        sources={fixture.sources}
        revisionNumber={1}
      />,
    );
    const list = screen.getByTestId("document-request-list");
    expect(list.querySelectorAll('[data-kind="REQUESTABLE_DOCUMENT"]')).toHaveLength(0);
    expect(list.querySelectorAll('[data-kind="LEGACY_STATEMENT"]')).toHaveLength(2);
    expect(screen.getByTestId("document-request-legacy-hint").textContent).toContain("Rebuild the study for a clearer list");
    expect(list.textContent).not.toContain("Likely held by");
    expect(list.querySelector('input[type="checkbox"]')).toBeNull();
    expect(screen.queryByText(/documents missing/)).toBeNull();
    expect(document.getElementById("missing-documents")).not.toBeNull();
    expect(studyDocumentRequestCount(fixture.view)).toBe(0);
  });

  it("drops Maya revision-1 pipeline gaps from Missing documents and does not count the rest", () => {
    const fixture = mayaRevision1Fixture();
    render(
      <StudyView
        hiveId={fixture.hiveId}
        revisionFormat="canonical-study-1"
        view={fixture.view}
        sources={fixture.sources}
        revisionNumber={1}
      />,
    );
    const missing = document.getElementById("missing-documents");
    expect(missing?.textContent).toContain(MAYA_REVISION_1_PROGRESS_GAP);
    expect(missing?.textContent).not.toContain(MAYA_REVISION_1_ANCHOR_GAP);
    expect(missing?.textContent).not.toContain("page could not");
    expect(missing?.textContent).not.toContain("Likely held by");
    expect(missing?.textContent).not.toContain("You or your client");
    expect(missing?.querySelectorAll('[data-kind="LEGACY_STATEMENT"]')).toHaveLength(1);
    expect(screen.queryByText(/documents missing/)).toBeNull();
    expect(studyDocumentRequestCount(fixture.view)).toBe(0);
  });

  it("does not repeat a reason that equals the title", () => {
    const study = {
      schema: CANONICAL_STUDY_SCHEMA,
      domainLabel: "",
      spineSource: null,
      documents: [],
      spine: [],
      outsideSpine: [],
      conflicts: [],
      timeline: [],
      gaps: [
        {
          id: "X1",
          statement: "Tax return",
          relatedSpineIds: [],
          kind: "REQUESTABLE_DOCUMENT" as const,
          title: "Tax return",
          why: "Tax return",
          holder: "Debtor",
          holderType: "ASKER_OR_CLIENT" as const,
          when: null,
          basisType: "USUALLY_EXPECTED" as const,
          relatedFactIds: [],
        },
      ],
    };
    const { view } = buildStudyView(study, { sections: [], blocks: [] }, [], {});
    render(
      <StudyView
        hiveId={HIVE_ID}
        revisionFormat="canonical-study-1"
        view={view}
        sources={buildStudyViewSources(view, [], new Map())}
        revisionNumber={1}
      />,
    );
    const row = document.querySelector('[data-row-id="X1"]');
    expect(row?.textContent?.match(/Tax return/g)).toHaveLength(1);
    expect(row?.textContent).toContain("Who has it: Debtor");
  });

  it("shows Maya's Hive with 4 ask-now, 2 later, and attaches one observation to the spine row", () => {
    const fixture = mayaIepFixture("CUSTOMER");
    render(
      <StudyReport
        hiveId={fixture.hiveId}
        view={fixture.view}
        sources={fixture.sources}
        header={{ kind: "report", audience: "CUSTOMER", fallbackTitle: fixture.title, revisionNumber: 1, writtenAt: fixture.writtenAt }}
        documentPages={fixture.documentPages}
      />,
    );
    const list = screen.getByTestId("document-request-list");
    expect(list.querySelectorAll('[data-kind="REQUESTABLE_DOCUMENT"]')).toHaveLength(4);
    expect(list.querySelectorAll('[data-kind="FUTURE_RECORD"]')).toHaveLength(2);
    expect(document.querySelector('[data-row-id="S1"] [data-observation="true"]')?.textContent).toContain("comprehension");
  });

  it("falls back to a plain list when the write model invents items", () => {
    const fixture = bankruptcyC13Fixture("PRO");
    const badWrite = {
      ...fixture.view,
      components: [{ ...fixture.view.components[0]!, fallback: true }],
    };
    render(
      <StudyReport
        hiveId={fixture.hiveId}
        view={badWrite}
        sources={fixture.sources}
        header={{ kind: "report", audience: "PRO", fallbackTitle: fixture.title, revisionNumber: 3, writtenAt: fixture.writtenAt }}
        documentPages={fixture.documentPages}
      />,
    );
    expect(screen.getByTestId("document-request-list").getAttribute("data-fallback")).toBe("true");
    expect(screen.queryByRole("checkbox", { name: /Include / })).toBeNull();
  });
});

describe("StudyView", () => {
  it("renders revision actions beside the revision line", () => {
    const fixture = bankruptcyC13Fixture("CUSTOMER");
    render(
      <StudyView
        hiveId={HIVE_ID}
        revisionFormat="canonical-study-1"
        view={fixture.view}
        sources={fixture.sources}
        revisionNumber={2}
        documentPages={fixture.documentPages}
        revisionActions={<button type="button">Rebuild study</button>}
      />,
    );
    const header = screen.getByTestId("report-header");
    expect(within(header).getByRole("button", { name: "Rebuild study" })).toBeTruthy();
    expect(header.textContent).toContain("From study revision 2");
  });

  it("renders the study in the report layout without narrative or audience switch", () => {
    const fixture = bankruptcyC13Fixture("CUSTOMER");
    render(
      <StudyView
        hiveId={HIVE_ID}
        revisionFormat="canonical-study-1"
        view={fixture.view}
        sources={fixture.sources}
        revisionNumber={2}
        documentPages={fixture.documentPages}
      />,
    );
    expect(screen.getByTestId("report-header").textContent).toContain("From study revision 2");
    expect(screen.queryAllByTestId("study-view-section")).toHaveLength(0);
    expect(document.getElementById("at-a-glance")).toBeNull();
    expect(screen.getAllByTestId("comparison-card")).toHaveLength(2);
    expect(screen.queryByTestId("see-details")).toBeNull();
    expect(screen.getByTestId("establish-table")).toBeTruthy();
  });

  it("shows a Rebuild notice instead of a view for investigation-1 revisions", () => {
    const fixture = bankruptcyC13Fixture("CUSTOMER");
    render(
      <StudyView
        hiveId={HIVE_ID}
        revisionFormat="investigation-1"
        view={fixture.view}
        sources={fixture.sources}
        revisionNumber={4}
      />,
    );
    expect(screen.getByTestId("study-legacy-notice")).toBeTruthy();
    expect(screen.getByTestId("accepted-study-revision").textContent).toContain("revision 4");
    expect(screen.getByTestId("study-legacy-rebuild").getAttribute("href")).toBe(
      `/hives/${HIVE_ID}/study`,
    );
    expect(screen.queryByTestId("study-view")).toBeNull();
  });

  it("shows the investigation engine and pack edition without leaving the study page", () => {
    render(
      <StudyView
        hiveId={HIVE_ID}
        revisionFormat="investigation-1"
        view={null}
        sources={null}
        revisionNumber={10}
        identityLine="Investigation engine hive-canonicalize/1. Domain pack iep-initial 7. Revision 10 accepted."
      />,
    );
    expect(screen.getByTestId("study-revision-identity").textContent).toContain("iep-initial 7");
    expect(screen.getByTestId("study-revision-identity").textContent).not.toContain("0.5.0");
    expect(screen.getByTestId("study-legacy-rebuild").getAttribute("href")).toContain("/study");
  });

  it("treats a revision without a format as investigation-1", () => {
    render(<StudyView hiveId={HIVE_ID} revisionFormat={undefined} view={null} sources={null} />);
    expect(screen.getByTestId("study-legacy-notice")).toBeTruthy();
  });

  it("shows an error notice when the study view could not be built", () => {
    render(<StudyView hiveId={HIVE_ID} revisionFormat="canonical-study-1" view={null} sources={null} />);
    expect(screen.getByTestId("study-view-unavailable")).toBeTruthy();
  });

  it("renders a revision that has no write output from the canonical study alone", () => {
    const fixture = bankruptcyC13StudyOnlyFixture();
    expect(fixture.view.sections).toHaveLength(0);
    render(
      <StudyView
        hiveId={HIVE_ID}
        revisionFormat="canonical-study-1"
        view={fixture.view}
        sources={fixture.sources}
        revisionNumber={3}
        coverageGaps={fixture.coverageGaps}
        documentPages={fixture.documentPages}
      />,
    );
    expect(screen.getByTestId("study-view").getAttribute("data-audience")).toBe("STUDY");
    expect(within(screen.getByTestId("report-header")).getByRole("heading", { level: 2 }).textContent).toBe(
      titleFromIntent(fixture.view.intent),
    );
    expect(screen.queryAllByTestId("study-view-section")).toHaveLength(0);
    expect(screen.getByTestId("establish-table")).toBeTruthy();
    expect(screen.getAllByTestId("comparison-card")).toHaveLength(2);
    expect(document.getElementById("missing-documents")).not.toBeNull();
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.queryByTestId("state-bar")).toBeNull();
  });
});

describe("study summary", () => {
  it("gives the page header the same counts the report's state bar shows", () => {
    const fixture = bankruptcyC13Fixture("PRO");
    expect(studyStateCounts(fixture.view, fixture.coverageGaps)).toEqual({ needs: 4, changed: 6, missing: 2, checked: 3 });
    expect(studyStateCounts(bankruptcyC13StudyOnlyFixture().view, fixture.coverageGaps)).toEqual({
      needs: 4,
      changed: 6,
      missing: 2,
      checked: 3,
    });
  });

  it("shows only needs and changed items on the review surface, and an empty line when none remain", () => {
    const value = {
      factId: "f1",
      valueAsWritten: "12",
      sourceRef: { sourceDocumentId: "doc-1", pageNumber: 1, quote: "12" },
    };
    const view: StudyViewData = {
      schema: STUDY_VIEW_SCHEMA,
      sections: [],
      blocks: [
        {
          name: "spine_table",
          rows: [
            { id: "need", label: "Open question", status: "CONFLICTED", values: [value] },
            { id: "changed", label: "Updated figure", status: "SUPERSEDED", values: [value] },
            { id: "checked", label: "Settled fact", status: "SUPPORTED", values: [value] },
          ],
        },
        {
          name: "conflicts",
          rows: [{ id: "conflict", statement: "Two amounts differ", status: "CONFLICTED", values: [] }],
        },
      ],
      components: [],
    };
    render(
      <StudyView hiveId={HIVE_ID} revisionFormat="canonical-study-1" view={view} sources={null} workspaceSurface="review" />,
    );
    expect(screen.getByText("Open question")).toBeTruthy();
    expect(screen.getByText("Updated figure")).toBeTruthy();
    expect(screen.getByText("Two amounts differ")).toBeTruthy();
    expect(screen.queryByText("Settled fact")).toBeNull();

    cleanup();
    render(
      <StudyView
        hiveId={HIVE_ID}
        revisionFormat="canonical-study-1"
        view={{
          ...view,
          blocks: [
            { name: "spine_table", rows: [{ id: "checked", label: "Settled fact", status: "SUPPORTED", values: [value] }] },
            { name: "conflicts", rows: [] },
          ],
        }}
        sources={null}
        workspaceSurface="review"
      />,
    );
    expect(screen.getByText("Nothing to review right now.")).toBeTruthy();
    expect(screen.queryByText("Settled fact")).toBeNull();
  });

  it("labels documents the way the report does", () => {
    const fixture = bankruptcyC13Fixture("PRO");
    const meta = studyDocumentMeta(fixture.view);
    const documents = fixture.view.blocks.find((block) => block.name === "documents")!.rows;
    expect(Object.keys(meta)).toHaveLength(documents.length);
    for (const row of documents) expect(meta[row.id.toLowerCase()]?.label).toBeTruthy();
  });
});
