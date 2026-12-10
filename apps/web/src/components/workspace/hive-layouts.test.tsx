// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Hive } from "@hiveforyou/contracts";

vi.mock("next/navigation", () => ({
  usePathname: () => "/hives/11111111-1111-4111-8111-111111111111/board",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/components/app-header", () => ({
  useHiveHeaderWorkspace: () => ({ setWorkspace: vi.fn() }),
}));

vi.mock("@/lib/use-left-menu-wide", () => ({
  useLeftMenuWide: () => true,
}));

vi.mock("@/lib/hive-chat-context", () => ({
  HiveChatProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useHiveChat: () => ({ assistantOn: true, openChat: vi.fn(), config: { hiveId: "11111111-1111-4111-8111-111111111111" } }),
}));

import { DocumentDropZone } from "@/components/hives/DocumentDropZone";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import { PhoneActionBar, PhonePrimaryProvider, SectionPrimary } from "@/components/workspace/phone-primary";

const hive: Hive = {
  id: "11111111-1111-4111-8111-111111111111",
  hiveId: "11111111-1111-4111-8111-111111111111",
  name: "Dana Ellis",
  description: "Family benefits application",
  kind: "client",
  firmId: "33333333-3333-4333-8333-333333333333",
  membershipRole: "professional",
  clientRequestId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
};

const counts = { toReviewCount: 1, documents: 2, reports: null, teamNotes: null, unreadMessages: null };

function stubWidth(width: number) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const mins = [...query.matchAll(/min-width:\s*(\d+)px/g)].map((match) => Number(match[1]));
    const maxes = [...query.matchAll(/max-width:\s*(\d+)px/g)].map((match) => Number(match[1]));
    const matches = mins.every((value) => width >= value) && maxes.every((value) => width <= value);
    return {
      matches,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      onchange: null,
      dispatchEvent: () => false,
    };
  });
}

function renderShell() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ people: [], pendingInvitations: [] })),
  );
  return render(
    <WorkspaceShell
      hive={hive}
      startingView="clients"
      counts={counts}
      firm={null}
      currentUserId="user"
      assigneeLabel="Priya"
      assistantName="Sarah"
      initialAssistant={{
        ok: true,
        page: {
          messages: [],
          nextCursor: null,
          participantCount: 0,
          participantRoleLabels: [],
          viewerLastReadAt: null,
          pendingAssistant: false,
          assistantRepliesOn: true,
          assistantAvailable: true,
          assistantName: "Sarah",
          failedAssistantForMessageIds: [],
          assistantThreads: [],
        },
      }}
    >
      <SectionPrimary label="Add documents">
        <button type="button">Add documents</button>
      </SectionPrimary>
    </WorkspaceShell>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("hive layouts", () => {
  it("renders every menu without matchMedia and leaves the choice to CSS", () => {
    vi.stubGlobal("matchMedia", undefined);
    renderShell();
    const side = screen.getByTestId("hive-left-menu");
    const rail = screen.getByTestId("hive-menu-rail");
    const tabs = screen.getByTestId("hive-phone-tabs");
    const bar = screen.getByTestId("hive-phone-action");
    expect(side.className).toContain("hidden");
    expect(side.className).toContain("min-[1100px]:flex");
    expect(rail.className).toContain("hidden");
    expect(rail.className).toContain("min-[760px]:flex");
    expect(rail.className).toContain("min-[1100px]:hidden");
    expect(tabs.className).toContain("flex");
    expect(tabs.className).toContain("min-[760px]:hidden");
    expect(bar.className).toContain("flex");
    expect(bar.className).toContain("min-[760px]:hidden");
    expect(document.querySelector("[data-phone-primary]")?.className).toContain("max-[759px]:hidden");
  });

  it("puts the page on the white frame and the full menu at 1440px", () => {
    stubWidth(1440);
    renderShell();
    const panel = screen.getByTestId("hive-work-panel");
    expect(panel.className).toContain("bg-paper");
    expect(panel.className).not.toContain("border-line-strong");
    expect(panel.className).not.toContain("mx-auto");
    const current = screen.getByTestId("hive-left-menu").querySelector("[aria-current='page']");
    expect(current?.className).toContain("bg-blue-deep");
    expect(current?.className).not.toContain("bg-ink");
    expect(current?.className).not.toContain("bg-blue-wash");
    expect(screen.getByTestId("hive-menu-rail").innerHTML).not.toContain("bg-blue-wash");
    expect(screen.getByTestId("hive-left-menu").className).toContain("min-[1100px]:flex");
    expect(screen.getByTestId("hive-phone-tabs").className).toContain("min-[760px]:hidden");
    expect(screen.getByTestId("hive-menu-rail").className).toContain("min-[1100px]:hidden");
    expect(screen.getAllByRole("button", { name: "Add documents" }).length).toBeGreaterThan(0);
  });

  it("uses the icon rail at 820px and opens the full menu over the panel", () => {
    stubWidth(820);
    renderShell();
    expect(screen.getByTestId("hive-menu-rail").className).toContain("min-[760px]:flex");
    expect(screen.getByTestId("hive-phone-tabs").className).toContain("min-[760px]:hidden");
    expect(screen.getByTestId("hive-left-menu").className).toContain("hidden");
    const current = screen.getByTestId("hive-menu-rail").querySelector("[aria-current='page']");
    expect(current?.className).toContain("bg-blue-deep");
    expect(current?.className).not.toContain("hover:bg-mist");
    const documents = screen.getByTestId("hive-menu-rail").querySelector('[data-tab="documents"]');
    expect(documents?.className).toContain("hover:bg-mist");
    expect(documents?.getAttribute("aria-label")).toBe("Documents");
    expect(documents?.getAttribute("title")).toBe("Documents");
    expect(documents?.textContent).toContain("Docs");
    expect(documents?.textContent).not.toContain("…");
    expect(documents?.querySelector(".truncate")).toBeNull();
    const notes = screen.getByTestId("hive-menu-rail").querySelector('[data-tab="notes"]');
    expect(notes?.textContent).toContain("Notes");
    expect(notes?.getAttribute("aria-label")).toBe("Team notes");
    const audit = screen.getByTestId("hive-menu-rail").querySelector('[data-tab="audit"]');
    expect(audit?.textContent).toContain("Audit");
    expect(audit?.getAttribute("aria-label")).toBe("Audit trail");
    fireEvent.click(screen.getByTestId("hive-rail-toggle"));
    const overlay = screen.getByTestId("hive-menu-overlay");
    expect(overlay.querySelector("[data-testid='hive-left-menu']")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("hive-menu-overlay")).toBeNull();
  });

  it("uses five phone tabs at 390px, lists the rest under More, and moves the primary into the action bar", () => {
    stubWidth(390);
    renderShell();
    const tabs = screen.getByTestId("hive-phone-tabs");
    expect(tabs.className).toContain("min-[760px]:hidden");
    expect(tabs.querySelectorAll("a")).toHaveLength(4);
    const currentTab = tabs.querySelector("[aria-current='page']");
    expect(currentTab?.className).toContain("text-blue-deep");
    expect(currentTab?.querySelector("span")?.className).toContain("bg-blue-deep");
    expect(screen.getByTestId("hive-phone-more").textContent).toContain("More");
    fireEvent.click(screen.getByTestId("hive-phone-more"));
    const more = screen.getByTestId("hive-more-sheet");
    expect(more.textContent).toContain("Timeline");
    expect(more.textContent).toContain("Tables");
    expect(more.textContent).toContain("Notes");
    expect(more.textContent).toContain("Audit");
    const bar = screen.getByTestId("hive-phone-action");
    expect(bar.textContent).toContain("Add documents");
    expect(bar.querySelector("button")?.textContent).toContain("Add documents");
    expect(document.querySelector("[data-phone-primary]")?.className).toContain("max-[759px]:hidden");
  });

  it("sets capture on a phone upload input", () => {
    stubWidth(390);
    render(
      <DocumentDropZone onAdd={() => undefined} quotaText="Room for more" />,
    );
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.getAttribute("capture")).toBe("environment");
    expect(input.getAttribute("accept")).toBeTruthy();
  });
});

describe("phone primary hydration", () => {
  it("matches the server HTML on the first client render, then portals after mount", () => {
    const tree = (
      <PhonePrimaryProvider>
        <SectionPrimary label="See what needs your eye">
          <button type="button">See what needs your eye</button>
        </SectionPrimary>
        <PhoneActionBar />
      </PhonePrimaryProvider>
    );
    const html = renderToString(tree);
    expect(html.match(/data-phone-primary/g)).toHaveLength(1);
    const container = document.createElement("div");
    document.body.appendChild(container);
    container.innerHTML = html;
    const errors: string[] = [];
    const warn = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
      warn(...args);
    };
    let root: ReturnType<typeof hydrateRoot> | null = null;
    try {
      act(() => {
        root = hydrateRoot(container, tree);
      });
    } finally {
      console.error = warn;
    }
    expect(errors.some((line) => /hydration|did not match/i.test(line))).toBe(false);
    expect(container.querySelector("[data-testid='hive-phone-action']")?.textContent).toContain("See what needs your eye");
    act(() => {
      root?.unmount();
    });
    container.remove();
  });
});

describe("phone action bar without a shell", () => {
  it("keeps the primary in place when the layout is desktop", () => {
    stubWidth(1440);
    render(
      <PhonePrimaryProvider>
        <SectionPrimary label="New table">
          <button type="button">New table</button>
        </SectionPrimary>
        <PhoneActionBar />
      </PhonePrimaryProvider>,
    );
    expect(screen.getAllByRole("button", { name: "New table" }).length).toBeGreaterThan(0);
    const bar = screen.getByTestId("hive-phone-action");
    expect(bar.className).toContain("min-[760px]:hidden");
    expect(bar.textContent).toContain("New table");
  });
});
