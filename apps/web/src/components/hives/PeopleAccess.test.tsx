// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { InviteSentLine, PeoplePageView, ProfessionalOverview } from "./PeopleAccess";

const HIVE_ID = "11111111-1111-4111-8111-111111111111";
const OWNER = "22222222-2222-4222-8222-222222222222";
const PAT = "33333333-3333-4333-8333-333333333333";
const SAM = "44444444-4444-4444-8444-444444444444";
const INVITE = "55555555-5555-4555-8555-555555555555";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/hives/${HIVE_ID}/people`,
  useSearchParams: () => new URLSearchParams(),
}));

const ownerHive = {
  id: HIVE_ID,
  hiveId: HIVE_ID,
  name: "Maya's Hive 11/05",
  description: null,
  kind: "own" as const,
  clientRequestId: "550e8400-e29b-41d4-a716-446655440000",
  createdAt: "2026-11-05T16:00:00.000Z",
  updatedAt: "2026-11-05T16:00:00.000Z",
  isOwner: true,
  membershipRole: "owner" as const,
  firmId: null,
};

const proHive = { ...ownerHive, isOwner: false, membershipRole: "professional" as const };

function peopleBody(options: { inviteEmail: string | null; includePat?: boolean }) {
  return {
    people: [
      {
        userId: OWNER,
        role: "owner",
        displayName: "Maya Chen",
        email: "maya@example.test",
        state: "active",
        joined: true,
        joinedAt: "2026-11-05T16:00:00.000Z",
      },
      ...(options.includePat === false
        ? []
        : [
            {
              userId: PAT,
              role: "professional",
              displayName: "Pat Price",
              email: "pat.price@example.test",
              state: "active",
              joined: true,
              joinedAt: "2026-11-20T16:00:00.000Z",
              lastActiveAt: "2026-12-08T16:00:00.000Z",
            },
          ]),
    ],
    pendingInvitations: [
      {
        invitationId: INVITE,
        email: options.inviteEmail,
        role: "professional",
        invitedAt: "2026-12-01T16:00:00.000Z",
        expiresAt: "2026-12-15T16:00:00.000Z",
      },
    ],
  };
}

const activityBody = {
  byUser: {
    [PAT]: [
      {
        at: "2026-12-06T16:00:00.000Z",
        actorUserId: PAT,
        kind: "message",
        text: "sent you a message",
      },
    ],
  },
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("People page", () => {
  it("shows a joined person, a pending invite, and you", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/people/activity")) return Response.json(activityBody);
        return Response.json(peopleBody({ inviteEmail: "dr.lee@clinic.org" }));
      }),
    );
    render(<PeoplePageView hive={ownerHive} currentUserId={OWNER} />);
    expect(await screen.findByText("Pat Price")).toBeTruthy();
    expect(screen.getByText("Professional")).toBeTruthy();
    expect(screen.getByText("dr.lee@clinic.org")).toBeTruthy();
    expect(screen.getByText("Invited")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove access" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel invite" })).toBeTruthy();
    const you = screen.getByText("You").closest("article");
    expect(you?.textContent).toContain("MC");
    expect(you?.textContent).not.toContain("YO");
    expect(screen.getByText("Owner")).toBeTruthy();
    expect(screen.getByText(/Started this hive/)).toBeTruthy();
    expect(await screen.findByText("Sent you a message")).toBeTruthy();
    expect(screen.getByRole("link", { name: /See all of Pat's activity/ }).getAttribute("href")).toBe(
      `/hives/${HIVE_ID}/audit?actor=${PAT}`,
    );
  });

  it("is read-only for a professional and hides a missing invite email", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/people/activity")) return Response.json(activityBody);
        return Response.json(peopleBody({ inviteEmail: null }));
      }),
    );
    render(<PeoplePageView hive={proHive} currentUserId={PAT} />);
    expect(await screen.findByText("Invited person")).toBeTruthy();
    expect(screen.getByText("Maya Chen")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove access" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel invite" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Invite a professional" })).toBeNull();
    expect(screen.queryByText("dr.lee@clinic.org")).toBeNull();
    expect(screen.getByRole("button", { name: "Message" })).toBeTruthy();
    expect(await screen.findByText("You sent a message")).toBeTruthy();
    expect(screen.queryByText("Sent you a message")).toBeNull();
    expect(screen.getByRole("link", { name: "See all your activity" }).getAttribute("href")).toBe(
      `/hives/${HIVE_ID}/audit?actor=${PAT}`,
    );
    const you = screen.getByText("You").closest("article");
    expect(you?.textContent).toContain("PP");
    expect(you?.textContent).not.toContain("YO");
  });

  it("removes access through the dialog and drops the row", async () => {
    let removed = false;
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push(`${init?.method ?? "GET"} ${url}`);
        if (url.includes("/people/activity")) return Response.json(activityBody);
        if ((init?.method ?? "GET") === "POST" && url.includes(`/people/${PAT}/remove`)) {
          removed = true;
          return Response.json({ ok: true });
        }
        return Response.json(peopleBody({ inviteEmail: "dr.lee@clinic.org", includePat: !removed }));
      }),
    );
    render(<PeoplePageView hive={ownerHive} currentUserId={OWNER} />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove access" }));
    const backdrop = screen.getByTestId("people-confirm-backdrop");
    expect(backdrop.className).toContain("fixed");
    expect(backdrop.className).toContain("bg-ink/35");
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(backdrop.contains(dialog)).toBe(true);
    expect(screen.getByRole("heading", { name: "Remove Pat Price?" })).toBeTruthy();
    expect(screen.getByText(/Pat will no longer see Maya's papers/)).toBeTruthy();
    fireEvent.click(screen.getByRole("dialog").querySelector("button.bg-coral-deep") as HTMLButtonElement);
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Pat Price no longer has access/));
    expect(calls.some((call) => call.startsWith("POST") && call.includes(`/people/${PAT}/remove`))).toBe(true);
    await waitFor(() => expect(screen.queryByText("Pat Price")).toBeNull());
  });

  it("cancels an invite through the dialog", async () => {
    let cancelled = false;
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push(`${init?.method ?? "GET"} ${url}`);
        if (url.includes("/people/activity")) return Response.json({ byUser: {} });
        if ((init?.method ?? "GET") === "POST" && url.includes(`/invitations/${INVITE}/revoke`)) {
          cancelled = true;
          return Response.json({ ok: true });
        }
        return Response.json(
          cancelled
            ? { ...peopleBody({ inviteEmail: "dr.lee@clinic.org" }), pendingInvitations: [] }
            : peopleBody({ inviteEmail: "dr.lee@clinic.org" }),
        );
      }),
    );
    render(<PeoplePageView hive={ownerHive} currentUserId={OWNER} />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel invite" }));
    expect(screen.getByRole("heading", { name: "Cancel the invite to dr.lee@clinic.org?" })).toBeTruthy();
    expect(screen.getByText("The link in their email will stop working.")).toBeTruthy();
    fireEvent.click(screen.getByRole("dialog").querySelector("button.bg-coral-deep") as HTMLButtonElement);
    await waitFor(() => expect(calls.some((call) => call.includes(`/invitations/${INVITE}/revoke`))).toBe(true));
    await waitFor(() => expect(screen.queryByText("dr.lee@clinic.org")).toBeNull());
  });

  it("closes the remove dialog on Escape and keeps the person", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/people/activity")) return Response.json(activityBody);
        return Response.json(peopleBody({ inviteEmail: "dr.lee@clinic.org" }));
      }),
    );
    render(<PeoplePageView hive={ownerHive} currentUserId={OWNER} />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove access" }));
    expect(screen.getByRole("dialog").getAttribute("aria-modal")).toBe("true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Pat Price")).toBeTruthy();
  });
});

describe("Overview professional cards", () => {
  it("swaps in one card, two cards, and and 1 more", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ byUser: {} })));
    const person = (userId: string, name: string, joinedAt: string) => ({
      userId,
      role: "professional",
      state: "active",
      displayName: name,
      email: null,
      joined: true,
      joinedAt,
      lastActiveAt: null,
    });
    const { rerender } = render(
      <ProfessionalOverview hiveId={HIVE_ID} list={{ people: [person(PAT, "Pat Price", "2026-11-20T16:00:00.000Z")], pendingInvitations: [] }} />,
    );
    expect(screen.getAllByRole("article")).toHaveLength(1);
    rerender(
      <ProfessionalOverview
        hiveId={HIVE_ID}
        list={{
          people: [person(PAT, "Pat Price", "2026-11-20T16:00:00.000Z"), person(SAM, "Sam Lee", "2026-11-21T16:00:00.000Z")],
          pendingInvitations: [],
        }}
      />,
    );
    expect(screen.getAllByRole("article")).toHaveLength(2);
    rerender(
      <ProfessionalOverview
        hiveId={HIVE_ID}
        list={{
          people: [
            person(PAT, "Pat Price", "2026-11-20T16:00:00.000Z"),
            person(SAM, "Sam Lee", "2026-11-21T16:00:00.000Z"),
            person(OWNER, "Ada Quinn", "2026-11-22T16:00:00.000Z"),
          ],
          pendingInvitations: [],
        }}
      />,
    );
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(screen.getByText(/and 1 more/)).toBeTruthy();
    expect(screen.getByText("Ada Quinn")).toBeTruthy();
    expect(screen.queryByText("Pat Price")).toBeNull();
  });

  it("puts the pending invite on its own line", () => {
    render(
      <InviteSentLine
        hiveId={HIVE_ID}
        list={{
          people: [],
          pendingInvitations: [
            {
              invitationId: INVITE,
              email: "dr.lee@clinic.org",
              role: "professional",
              invitedAt: "2026-12-01T16:00:00.000Z",
              expiresAt: null,
            },
          ],
        }}
      />,
    );
    expect(screen.getByTestId("overview-invite-sent").textContent).toMatch(/Invite sent to dr\.lee@clinic\.org · Dec 1/);
  });
});
