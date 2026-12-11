// @vitest-environment jsdom
import type { RequestItem } from "@hiveforyou/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PersonalHiveBoard } from "./PersonalHiveBoard";
import { EMPTY_PERSONAL_ROSTER } from "./personal-hive-roster";

const HIVE_ID = "11111111-1111-4111-8111-111111111111";
const OWNER = "22222222-2222-4222-8222-222222222222";

const nav = vi.hoisted(() => ({
  params: new URLSearchParams(),
  replace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/hives/${HIVE_ID}`,
  useSearchParams: () => nav.params,
}));

vi.mock("react-pdf", () => ({
  pdfjs: { GlobalWorkerOptions: { workerSrc: "" }, version: "5.0.0" },
  Document: () => null,
  Page: () => null,
}));

const emptyThread = {
  ok: true as const,
  page: {
    messages: [],
    participantRoleLabels: [],
    participantCount: 1,
    viewerLastReadAt: null,
    nextCursor: null,
  },
};

const hive = {
  id: HIVE_ID,
  hiveId: HIVE_ID,
  name: "Maya",
  description: "Personal file",
  kind: "own" as const,
  clientRequestId: "550e8400-e29b-41d4-a716-446655440000",
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
  isOwner: true,
  membershipRole: "owner" as const,
};

const packRequest = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  hiveId: HIVE_ID,
  source: "pack",
  packRowKey: "suggested",
  title: "Study suggestion",
  detail: null,
  position: 1,
  state: "WAITING",
  stateNote: null,
  acceptedBy: null,
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
  documents: [],
  latestCheck: null,
} satisfies RequestItem;

function renderBoard(search = "") {
  nav.params = new URLSearchParams(search);
  return render(
    <PersonalHiveBoard
      hive={hive}
      assistantName="HiveForYou"
      summary={{
        hasStudy: true,
        documentsIn: 2,
        paperCount: 9,
        checklistSize: 3,
        toReview: 1,
        stillToCome: 1,
        study: { revisionNumber: 4, acceptedLabel: "Nov 2" },
      }}
      requests={[packRequest]}
      uploadedDocuments={[{ id: "doc-1", fileName: "maya-lease.pdf", createdAt: "2026-11-02T00:00:00.000Z" }]}
      initialPeople={emptyThread}
      initialAsk={emptyThread}
      currentUserId={OWNER}
      roster={{ ...EMPTY_PERSONAL_ROSTER, ownerName: "Maya", pendingEmail: "pro@example.test" }}
      loadError={null}
      studyLoadError={null}
      view={null}
      sources={null}
      canonicalStudy={null}
      coverageGaps={[]}
      checklist={[{ id: "paper-1", title: "Progress report", status: "not_in" }]}
    />,
  );
}

afterEach(() => {
  cleanup();
  nav.replace.mockReset();
  vi.unstubAllGlobals();
});

describe("PersonalHiveBoard", () => {
  it("replaces the study home with a summary, My Work, and both channels", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ people: [], pendingInvitations: [] })),
    );
    renderBoard();
    expect(screen.getByTestId("section-head").textContent).toMatch(/Your hive · 9 papers · Checked Nov 2/);
    expect(screen.getByTestId("section-head").querySelector(".whitespace-nowrap")?.textContent).toMatch(/Checked Nov 2/);
    expect(screen.getByTestId("personal-case-summary").textContent).toMatch(
      /We read your papers\. Here's what to ask for next\./,
    );
    const counts = screen.getByTestId("overview-counts");
    expect(counts.querySelector("[data-count='read']")?.textContent).toMatch(/9/);
    expect(counts.querySelector("[data-count='read']")?.textContent).toMatch(/papers read/);
    expect(counts.querySelector("[data-count='ask']")?.textContent).toMatch(/1/);
    expect(counts.querySelector("[data-count='ask']")?.textContent).toMatch(/paper to ask for/);
    expect(counts.querySelector("[data-count='home']")).toBeNull();
    expect(counts.textContent).not.toMatch(/at home/);
    expect(screen.queryByTestId("overview-tally")).toBeNull();
    expect(screen.getByRole("link", { name: "See papers to find" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "See all 1" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Open the study" })).toBeNull();
    expect(screen.queryByText("What the documents show")).toBeNull();
    expect(screen.queryByText("Study suggestion")).toBeNull();
    expect(screen.queryByTestId("board-state-bar")).toBeNull();
    expect(screen.queryByText(/Nothing needed from you/)).toBeNull();
    expect(screen.queryByText("Everything else is in.")).toBeNull();
    expect(screen.queryByRole("tab", { name: "Ask about your papers" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Messages with your professional" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "What we need from you" })).toBeNull();
    const invite = screen.getByTestId("overview-invite");
    expect(invite.textContent).toMatch(/Share/);
    expect(invite.textContent).toMatch(/Someone you trust, or a professional/);
    expect(screen.getAllByRole("button", { name: "Share" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Invite", exact: true })).toBeNull();
    expect(screen.queryByText(/Get a second pair of eyes/)).toBeNull();
    expect(screen.queryByText("People in this hive")).toBeNull();
    const papers = document.getElementById("overview-missing");
    expect(papers).toBeTruthy();
    expect(invite.compareDocumentPosition(papers!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("links the might-help line to the documents checklist", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ people: [], pendingInvitations: [] })));
    render(
      <PersonalHiveBoard
        hive={hive}
        assistantName="HiveForYou"
        summary={{
          hasStudy: true,
          documentsIn: 2,
          paperCount: 9,
          checklistSize: 3,
          toReview: 1,
          stillToCome: 1,
          study: { revisionNumber: 4, acceptedLabel: "Nov 2" },
        }}
        requests={[]}
        uploadedDocuments={[]}
        initialPeople={emptyThread}
        initialAsk={emptyThread}
        currentUserId={OWNER}
        roster={{ ...EMPTY_PERSONAL_ROSTER, ownerName: "Maya", pendingEmail: "pro@example.test" }}
        loadError={null}
        studyLoadError={null}
        view={null}
        sources={null}
        canonicalStudy={null}
        coverageGaps={[]}
        checklist={[
          { id: "paper-1", title: "Progress report", status: "not_in" },
          { id: "opt-1", title: "Old report", status: "not_in" },
        ]}
        paperFlags={{ byKey: { "old report": "optional" } }}
      />,
    );
    const link = screen.getByRole("link", { name: "See them" });
    expect(screen.getByTestId("overview-might-help").textContent).toMatch(/1 paper you may have at home, like old report/);
    expect(link.getAttribute("href")).toBe(`/hives/${HIVE_ID}/documents#requested`);
    expect(link.className).toContain("text-blue-deep");
    expect(link.className).toContain("hover:underline");
  });

  it("lists an open request and hides All only when nothing is missing", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          people: [
            { userId: OWNER, role: "owner", displayName: "Maya Chen", state: "active", joined: true },
            {
              userId: "33333333-3333-4333-8333-333333333333",
              role: "professional",
              displayName: "Pat Pro",
              state: "active",
              joined: true,
            },
          ],
          pendingInvitations: [],
        }),
      ),
    );
    render(
      <PersonalHiveBoard
        hive={hive}
        assistantName="HiveForYou"
        summary={{
          hasStudy: true,
          documentsIn: 2,
          paperCount: 9,
          checklistSize: 3,
          toReview: 0,
          stillToCome: 0,
          missingCount: 1,
          study: { revisionNumber: 4, acceptedLabel: "Nov 2" },
        }}
        missingItems={[{ id: "gap-1", title: "A bank statement", chip: null }]}
        requests={[{ ...packRequest, source: "staff", title: "Send the lease" }]}
        uploadedDocuments={[]}
        initialPeople={emptyThread}
        initialAsk={emptyThread}
        currentUserId={OWNER}
        roster={{ ...EMPTY_PERSONAL_ROSTER, ownerName: "Maya Chen", professionalJoined: true, professionalName: "Pat Pro" }}
        loadError={null}
        studyLoadError={null}
        view={null}
        sources={null}
        canonicalStudy={null}
        coverageGaps={[]}
      />,
    );
    expect(screen.getByTestId("overview-requests").textContent).toMatch(/Send the lease/);
    expect(screen.queryByText("Everything else is in.")).toBeNull();
    expect(screen.queryByText(/Nothing needed from you/)).toBeNull();
    expect(document.getElementById("overview-missing")?.closest("section")?.textContent).toMatch(/See all 1/);
    expect(screen.getByText("A bank statement")).toBeTruthy();
    expect(screen.getByTestId("overview-professionals").textContent).toMatch(/Pat Pro/);
    expect(screen.getByTestId("section-head").textContent).toMatch(/Your hive · 9 papers/);
  });

  it("keeps an open request and says who asked on the matching paper", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          people: [
            { userId: OWNER, role: "owner", displayName: "Maya Chen", state: "active", joined: true },
            {
              userId: "33333333-3333-4333-8333-333333333333",
              role: "professional",
              displayName: "Pat Pro",
              state: "active",
              joined: true,
            },
          ],
          pendingInvitations: [],
        }),
      ),
    );
    render(
      <PersonalHiveBoard
        hive={hive}
        assistantName="HiveForYou"
        summary={{
          hasStudy: true,
          documentsIn: 2,
          paperCount: 9,
          checklistSize: 1,
          toReview: 0,
          stillToCome: 1,
          study: { revisionNumber: 4, acceptedLabel: "Nov 2" },
        }}
        requests={[{ ...packRequest, source: "staff", packRowKey: "document:plan", title: "Send the written plan" }]}
        uploadedDocuments={[]}
        initialPeople={emptyThread}
        initialAsk={emptyThread}
        currentUserId={OWNER}
        roster={{ ...EMPTY_PERSONAL_ROSTER, ownerName: "Maya Chen", professionalJoined: true, professionalName: "Pat Pro" }}
        loadError={null}
        studyLoadError={null}
        view={null}
        sources={null}
        canonicalStudy={null}
        coverageGaps={[]}
        checklist={[{ id: "document:plan", title: "Plan", status: "not_in" }]}
        paperCatalog={[
          {
            id: "document:plan",
            document: "Plan",
            plainLabel: "The written plan for your child's help",
            aliases: [],
            holder: "The school",
            mode: "ask",
            priority: 1,
            why: "This is the plan itself.",
            packOrder: 0,
          },
        ]}
      />,
    );
    expect(screen.getByTestId("overview-requests").textContent).toMatch(/Send the written plan/);
    expect(screen.getByText("The written plan for your child's help")).toBeTruthy();
    const asked = screen.getByText("Pat asked for this");
    expect(asked.className).toContain("text-ink-2");
    expect(screen.queryByText("The school")).toBeNull();
    expect(screen.queryByRole("button", { name: "Invite", exact: true })).toBeNull();
    expect(screen.queryByRole("button", { name: "Invite a professional" })).toBeNull();
    expect(screen.queryByTestId("overview-invite")).toBeNull();
    const card = screen.getByTestId("overview-professionals");
    const papers = document.getElementById("overview-missing");
    expect(papers).toBeTruthy();
    expect(card.compareDocumentPosition(papers!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("puts the invitation in the shared empty state and reports a document load failure", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ people: [], pendingInvitations: [] })));
    nav.params = new URLSearchParams("view=conversation");
    render(
      <PersonalHiveBoard
        hive={hive}
        assistantName="HiveForYou"
        summary={{ hasStudy: false, documentsIn: 0, checklistSize: null, toReview: 0, stillToCome: 0, study: null }}
        requests={[]}
        uploadedDocuments={[]}
        documentsLoadError={{ message: "Could not load your documents.", correlationId: "corr-9", retryable: true }}
        initialPeople={emptyThread}
        initialAsk={emptyThread}
        currentUserId={OWNER}
        roster={EMPTY_PERSONAL_ROSTER}
        loadError={null}
        studyLoadError={null}
        view={null}
        sources={null}
        canonicalStudy={null}
        coverageGaps={[]}
      />,
    );
    expect(screen.getByTestId("overview-invite").textContent).toMatch(/Share/);
    expect(screen.getAllByRole("button", { name: "Share" })).toHaveLength(1);
    expect(screen.queryByText(/Nothing needed from you/)).toBeNull();
    expect(screen.getByTestId("my-work-documents-error").textContent).toMatch(/Could not load your documents/);
    expect(screen.queryByText("No documents uploaded yet.")).toBeNull();
  });

  it("keeps the shared composer closed until a professional joins", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ people: [], pendingInvitations: [] })));
    renderBoard("view=conversation");
    expect(screen.getByTestId("overview-invite").textContent).toMatch(/Share/);
    expect(screen.queryByTestId("hive-pro-conversation-closed")).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Message" })).toBeNull();
  });

  it("lets an accepted professional add a request and write in the shared channel", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          people: [
            { userId: OWNER, role: "owner", displayName: "Maya", state: "active", joined: true },
            { role: "professional", displayName: "Pat Pro", state: "active", joined: true },
          ],
          pendingInvitations: [],
        }),
      ),
    );
    nav.params = new URLSearchParams("view=conversation");
    render(
      <PersonalHiveBoard
        hive={{ ...hive, isOwner: false, membershipRole: "professional" }}
        assistantName="HiveForYou"
        summary={{ hasStudy: true, documentsIn: 1, checklistSize: null, toReview: 0, stillToCome: 0, study: { revisionNumber: 4, acceptedLabel: "Nov 2" } }}
        requests={[]}
        uploadedDocuments={[]}
        initialPeople={emptyThread}
        initialAsk={emptyThread}
        currentUserId="33333333-3333-4333-8333-333333333333"
        roster={{
          professionalJoined: true,
          professionalName: "Pat Pro",
          ownerName: "Maya",
          pendingEmail: null,
          viewerRole: "professional",
          viewerJoined: true,
        }}
        loadError={null}
        studyLoadError={null}
        view={null}
        sources={null}
        canonicalStudy={null}
        coverageGaps={[]}
      />,
    );
    expect(screen.getByRole("button", { name: "Add a request" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Share with a professional" })).toBeNull();
    expect(screen.getByRole("textbox", { name: "Message" })).toBeTruthy();
    expect(screen.getByTestId("personal-pro-panel").textContent).toMatch(/With Maya/);
    expect(screen.getByTestId("hive-conversation-people-hint").textContent).toMatch(/Shared with Maya/);
    expect(screen.queryByRole("heading", { name: "Client requests" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Requests" })).toBeTruthy();
  });

  it("treats the people-list owner as the owner when the hive card has no owner role", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          people: [
            { userId: OWNER, role: "owner", displayName: "Aryya", state: "active", joined: true },
            {
              userId: "33333333-3333-4333-8333-333333333333",
              role: "professional",
              displayName: "Aryya Pro",
              state: "active",
              joined: true,
            },
          ],
          pendingInvitations: [],
        }),
      ),
    );
    nav.params = new URLSearchParams();
    render(
      <PersonalHiveBoard
        hive={{ ...hive, isOwner: false, membershipRole: "firm" }}
        assistantName="HiveForYou"
        summary={{ hasStudy: false, documentsIn: 1, checklistSize: null, toReview: 0, stillToCome: 0, study: null }}
        requests={[]}
        uploadedDocuments={[]}
        initialPeople={emptyThread}
        initialAsk={emptyThread}
        currentUserId={OWNER}
        roster={{
          professionalJoined: true,
          professionalName: "Aryya Pro",
          ownerName: "Aryya",
          pendingEmail: null,
          viewerRole: "owner",
          viewerJoined: true,
        }}
        loadError={null}
        studyLoadError={null}
        view={null}
        sources={null}
        canonicalStudy={null}
        coverageGaps={[]}
      />,
    );
    expect(screen.queryByRole("heading", { name: /What we need from you/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add a request" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Client requests" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Invite a professional" })).toBeNull();
    expect(screen.getByTestId("overview-professionals").textContent).toMatch(/Aryya Pro/);
  });

  it("asks a pending professional to join instead of opening the shared composer", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ people: [], pendingInvitations: [] })));
    nav.params = new URLSearchParams("view=conversation");
    render(
      <PersonalHiveBoard
        hive={{ ...hive, isOwner: false, membershipRole: "professional", memberState: "pending" }}
        assistantName="HiveForYou"
        summary={{ hasStudy: true, documentsIn: 1, checklistSize: null, toReview: 0, stillToCome: 0, study: { revisionNumber: 4, acceptedLabel: "Nov 2" } }}
        requests={[]}
        uploadedDocuments={[]}
        initialPeople={emptyThread}
        initialAsk={emptyThread}
        currentUserId="33333333-3333-4333-8333-333333333333"
        roster={{
          professionalJoined: false,
          professionalName: "Pat Pro",
          ownerName: "Maya",
          pendingEmail: null,
          viewerRole: "professional",
          viewerJoined: false,
        }}
        loadError={null}
        studyLoadError={null}
        view={null}
        sources={null}
        canonicalStudy={null}
        coverageGaps={[]}
      />,
    );
    expect(screen.getByTestId("personal-hive-join")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Join this hive" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Message" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add a request" })).toBeNull();
    expect(screen.getByTestId("hive-pro-conversation-closed").textContent).toMatch(/haven't joined/);
  });

  it("shows the parent's question and never the check statement", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ people: [], pendingInvitations: [] })));
    const check = "The record is current: the study date falls within the record dates.";
    render(
      <PersonalHiveBoard
        hive={hive}
        assistantName="HiveForYou"
        summary={{ hasStudy: true, documentsIn: 2, paperCount: 8, checklistSize: null, toReview: 0, stillToCome: 0, study: { revisionNumber: 4, acceptedLabel: "Nov 2" } }}
        requests={[]}
        uploadedDocuments={[]}
        initialPeople={emptyThread}
        initialAsk={emptyThread}
        currentUserId={OWNER}
        roster={{ ...EMPTY_PERSONAL_ROSTER, ownerName: "Maya", viewerRole: "owner", viewerJoined: true }}
        loadError={null}
        studyLoadError={null}
        view={null}
        sources={null}
        canonicalStudy={null}
        coverageGaps={[]}
        questions={["Is this record still current?"]}
      />,
    );
    expect(screen.getByText("Is this record still current?")).toBeTruthy();
    expect(screen.queryByText(check)).toBeNull();
  });

  it("names a pending invite on the invite card", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          people: [{ userId: OWNER, role: "owner", displayName: "Maya", state: "active", joined: true }],
          pendingInvitations: [
            {
              invitationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
              email: "dr.lee@clinic.org",
              role: "professional",
              invitedAt: "2026-12-01T16:00:00.000Z",
            },
          ],
        }),
      ),
    );
    renderBoard();
    const line = await screen.findByTestId("overview-invite-sent");
    expect(line.textContent).toMatch(/Invite sent to dr\.lee@clinic\.org/);
    expect(line.textContent).toMatch(/See people/);
    expect(screen.getByTestId("overview-invite")).toBeTruthy();
  });

  it("shows the looks-like line and usual papers before the first study, for the owner only", () => {
    window.localStorage.clear();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ people: [], pendingInvitations: [] })));
    const starter = {
      label: "records",
      papers: [{ id: "notice", label: "The written notice", why: "It explains the decision." }],
    };
    render(
      <PersonalHiveBoard
        hive={hive}
        assistantName="HiveForYou"
        summary={{
          hasStudy: false,
          documentsIn: 0,
          paperCount: 0,
          checklistSize: null,
          toReview: 0,
          stillToCome: 0,
          study: null,
        }}
        starter={starter}
        requests={[]}
        uploadedDocuments={[]}
        initialPeople={emptyThread}
        initialAsk={emptyThread}
        currentUserId={OWNER}
        roster={{ ...EMPTY_PERSONAL_ROSTER, ownerName: "Maya", viewerRole: "owner", viewerJoined: true }}
        loadError={null}
        studyLoadError={null}
        view={null}
        sources={null}
        canonicalStudy={null}
        coverageGaps={[]}
      />,
    );
    expect(screen.getByTestId("looks-like").textContent).toMatch(/Looks like a records question/);
    const papers = screen.getByTestId("usual-papers");
    expect(papers.textContent).toContain("The written notice");
    expect(papers.textContent).toContain("It explains the decision.");
    expect(papers.textContent).not.toMatch(/In|Missing/);
    expect(screen.getByRole("button", { name: "Add" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Got it" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(screen.queryByTestId("looks-like")).toBeNull();
    expect(screen.getByTestId("usual-papers")).toBeTruthy();
    expect(window.localStorage.getItem(`hiveforyou.looks-like.${HIVE_ID}`)).toBe("1");
  });

  it("hides the first-hive line once a study exists, and for someone who is not the owner", () => {
    window.localStorage.clear();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ people: [], pendingInvitations: [] })));
    const starter = {
      label: "records",
      papers: [{ id: "notice", label: "The written notice", why: "It explains the decision." }],
    };
    const { unmount } = render(
      <PersonalHiveBoard
        {...{
          hive,
          assistantName: "HiveForYou",
          summary: {
            hasStudy: true,
            documentsIn: 1,
            paperCount: 1,
            checklistSize: null,
            toReview: 0,
            stillToCome: 0,
            study: { revisionNumber: 1, acceptedLabel: "Nov 2" },
          },
          starter,
          requests: [],
          uploadedDocuments: [],
          initialPeople: emptyThread,
          initialAsk: emptyThread,
          currentUserId: OWNER,
          roster: { ...EMPTY_PERSONAL_ROSTER, ownerName: "Maya", viewerRole: "owner" as const, viewerJoined: true },
          loadError: null,
          studyLoadError: null,
          view: null,
          sources: null,
          canonicalStudy: null,
          coverageGaps: [],
        }}
      />,
    );
    expect(screen.queryByTestId("looks-like")).toBeNull();
    expect(screen.queryByTestId("usual-papers")).toBeNull();
    unmount();

    render(
      <PersonalHiveBoard
        hive={{ ...hive, isOwner: false, membershipRole: "member" }}
        assistantName="HiveForYou"
        summary={{
          hasStudy: false,
          documentsIn: 0,
          paperCount: 0,
          checklistSize: null,
          toReview: 0,
          stillToCome: 0,
          study: null,
        }}
        starter={starter}
        requests={[]}
        uploadedDocuments={[]}
        initialPeople={emptyThread}
        initialAsk={emptyThread}
        currentUserId={OWNER}
        roster={{ ...EMPTY_PERSONAL_ROSTER, viewerRole: "member", viewerJoined: true }}
        loadError={null}
        studyLoadError={null}
        view={null}
        sources={null}
        canonicalStudy={null}
        coverageGaps={[]}
      />,
    );
    expect(screen.queryByText("Looks like")).toBeNull();
    expect(screen.queryByText("Papers that usually help")).toBeNull();
  });
});
