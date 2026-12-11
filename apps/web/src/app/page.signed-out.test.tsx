// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EXAMPLE_CASE_HREF, FRONT_PAGE_COPY, HERO_PREVIEW, HOME_DOMAINS } from "@/content/front-page";
import { MY_HIVES_PATH } from "@/lib/hive-routes";

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/server/supabase/server-client", () => ({
  requireAuthenticatedUser: vi.fn().mockResolvedValue({ ok: false }),
}));

const loadPracticeAreaSetupOptions = vi.fn();
vi.mock("@/server/firm/practice-area-options", () => ({
  loadPracticeAreaSetupOptions: () => loadPracticeAreaSetupOptions(),
}));

const readCatalogExamples = vi.fn();
vi.mock("@/server/examples/catalog-examples", () => ({
  readCatalogExamples: () => readCatalogExamples(),
}));

const loadExampleSnapshot = vi.fn();
vi.mock("@/server/examples/load-example", () => ({
  loadExampleSnapshot: (...args: unknown[]) => loadExampleSnapshot(...args),
}));

vi.mock("@/lib/guest-draft", () => ({
  saveGuestDraft: vi.fn(),
}));

vi.mock("@/lib/supabase-browser", () => ({
  createBrowserSupabaseClient: () => ({ auth: { signInWithOAuth: vi.fn() } }),
}));

import LandingPage from "./page";

afterEach(() => {
  cleanup();
  loadPracticeAreaSetupOptions.mockReset();
  readCatalogExamples.mockReset();
  loadExampleSnapshot.mockReset();
});

function published(packIds: readonly string[]) {
  loadPracticeAreaSetupOptions.mockReturnValue(
    packIds.map((packId) => ({ packId, label: "Published area", description: "A published area." })),
  );
}

function catalog(packIds: readonly string[]) {
  readCatalogExamples.mockReturnValue(packIds.map((packId) => ({ packId })));
}

function card(title: string) {
  const heading = screen.getByRole("heading", { name: title });
  const article = heading.closest("article");
  if (!article) throw new Error(`No card for ${title}`);
  return article;
}

function domainCard(title: string) {
  return screen.getByRole("button", { name: new RegExp(title) });
}

async function renderPage() {
  render(await LandingPage());
}

describe("signed-out front page", () => {
  it("renders the hero, the sections in order, the footer, and one filled button", async () => {
    published([]);
    catalog([]);
    loadExampleSnapshot.mockReturnValue({ status: "ready" });
    const { container } = render(await LandingPage());

    const heroTitle = screen.getByRole("heading", { level: 1, name: FRONT_PAGE_COPY.heroTitle });
    expect(heroTitle.className).toContain("text-[clamp(36px,5vw,60px)]");
    expect(heroTitle.className).toContain("leading-[1.05]");
    expect(heroTitle.className).toContain("tracking-[-0.025em]");
    const eyebrow = screen.getByText(
      (_content, element) =>
        element?.tagName === "P" && element.textContent === `${FRONT_PAGE_COPY.eyebrowLead}${FRONT_PAGE_COPY.eyebrowMark}`,
    );
    expect(eyebrow.className).toContain("text-[17px]");
    expect(eyebrow.className).toContain("text-ink-2");
    expect(eyebrow.querySelector("span")?.className).toContain("hive-it-mark");
    expect(screen.getByText(FRONT_PAGE_COPY.forYouLine).tagName).toBe("SPAN");
    expect(screen.getByText(FRONT_PAGE_COPY.forProsLine).tagName).toBe("SPAN");
    expect(eyebrow.compareDocumentPosition(heroTitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const item of FRONT_PAGE_COPY.how) {
      const mark = card(item.title).querySelector("svg");
      expect(mark?.getAttribute("aria-hidden")).toBe("true");
      expect(mark?.getAttribute("width")).toBe("22");
      expect(mark?.parentElement?.className).toContain("h-[44px]");
      expect(mark?.parentElement?.className).toContain("rounded-[12px]");
    }

    const main = container.querySelector("main")!;
    const headings = within(main)
      .getAllByRole("heading")
      .filter((heading) => heading.tagName === "H1" || heading.tagName === "H2")
      .map((heading) => `${heading.tagName}:${heading.textContent}`);
    const hero = heroTitle.closest("section")!;
    const frame = hero.firstElementChild as HTMLElement;
    expect(frame.className).toContain("max-w-[1100px]");
    expect(frame.className).toContain("pt-10");
    expect(frame.className).toContain("min-[1024px]:pt-16");
    const column = frame.firstElementChild as HTMLElement;
    expect(column.className).toContain("max-w-[760px]");
    expect(column.className).toContain("text-center");
    const lede = screen.getByText(FRONT_PAGE_COPY.heroLede);
    const composer = screen.getByLabelText("Describe your situation");
    const picked = domainCard(HOME_DOMAINS[0]!.title);
    const clients = screen.getByRole("button", { name: FRONT_PAGE_COPY.clientsPrompt });
    const trust = screen.getByText(FRONT_PAGE_COPY.trust);
    const returned = screen.getByRole("heading", { name: FRONT_PAGE_COPY.returnTitle });
    const previewTitle = screen.getByText(HERO_PREVIEW.title);
    const follows = (earlier: Element, later: Element) => {
      expect(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    };
    follows(heroTitle, lede);
    follows(lede, composer);
    follows(composer, clients);
    follows(clients, picked);
    follows(picked, trust);
    follows(trust, returned);
    follows(returned, previewTitle);
    expect(lede.className).toContain("text-center");
    expect(picked.closest("#domains")?.className).toContain("min-[1100px]:grid-cols-4");
    expect(returned.className).toContain("font-brand");
    expect(returned.className).toContain("text-[15px]");
    expect(returned.className).toContain("font-semibold");
    expect(returned.className).toContain("text-ink-2");
    expect(returned.closest("section")?.className).toContain("bg-paper");
    expect(previewTitle.closest("section")).toBe(returned.closest("section"));
    const addButtons = screen.getAllByRole("button", { name: "Add documents" });
    expect(addButtons).toHaveLength(1);
    expect(addButtons[0]!.closest("[data-front-start]")).toBe(composer.closest("[data-front-start]"));
    expect(hero.contains(addButtons[0]!)).toBe(true);

    expect(headings).toEqual([
      `H1:${FRONT_PAGE_COPY.heroTitle}`,
      `H2:${FRONT_PAGE_COPY.returnTitle}`,
      `H2:${FRONT_PAGE_COPY.howTitle}`,
      `H2:${FRONT_PAGE_COPY.reportsTitle}`,
      `H2:${FRONT_PAGE_COPY.shareTitle}`,
      `H2:${FRONT_PAGE_COPY.prosTitle}`,
      `H2:${FRONT_PAGE_COPY.privateTitle}`,
      `H2:${FRONT_PAGE_COPY.closingTitle}`,
    ]);

    expect(screen.getByRole("navigation", { name: "Main" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Privacy" }).getAttribute("href")).toBe("/privacy");
    expect(screen.getByRole("link", { name: "Terms" }).getAttribute("href")).toBe("/terms");
    expect(container.textContent).not.toContain("Chris Morgan");
    expect(container.textContent).not.toContain("Chapter 7 intake");

    const signIn = screen.getByRole("button", { name: "Sign in" });
    expect(signIn.className).not.toContain("bg-blue-deep");
    const signUp = screen.getByRole("button", { name: "Sign up" });
    expect(signUp.className).not.toContain("bg-blue-deep");
    const filled = [...screen.getAllByRole("button"), ...screen.getAllByRole("link")].filter((el) =>
      el.className.includes("bg-blue-deep"),
    );
    expect(filled.map((el) => el.textContent)).toEqual(["Start", FRONT_PAGE_COPY.setupPractice]);
    expect(screen.getByRole("button", { name: FRONT_PAGE_COPY.startAHive }).className).not.toContain("bg-blue-deep");
    expect(screen.queryByText(/measured across/)).toBeNull();
  });

  it("shows Ready now when the catalog lists the pack, and Coming soon when catalog and options are empty", async () => {
    published([]);
    catalog([HOME_DOMAINS[0]!.packIds[0]!]);
    loadExampleSnapshot.mockReturnValue({ status: "refused" });
    await renderPage();
    expect(within(domainCard(HOME_DOMAINS[0]!.title)).getByText("Ready now")).toBeTruthy();
    expect(within(domainCard(HOME_DOMAINS[1]!.title)).getByText("Coming soon")).toBeTruthy();
    expect(within(domainCard(HOME_DOMAINS[2]!.title)).getByText("Coming soon")).toBeTruthy();
    expect(within(domainCard(HOME_DOMAINS[3]!.title)).getByText("Any document")).toBeTruthy();
    cleanup();

    published([HOME_DOMAINS[0]!.packIds[0]!]);
    catalog([]);
    loadExampleSnapshot.mockReturnValue({ status: "refused" });
    await renderPage();
    expect(within(domainCard(HOME_DOMAINS[0]!.title)).getByText("Ready now")).toBeTruthy();
    cleanup();

    published([]);
    catalog([]);
    loadExampleSnapshot.mockReturnValue({ status: "refused" });
    await renderPage();
    expect(within(domainCard(HOME_DOMAINS[0]!.title)).getByText("Coming soon")).toBeTruthy();
    expect(within(domainCard(HOME_DOMAINS[1]!.title)).getByText("Coming soon")).toBeTruthy();
    expect(within(domainCard(HOME_DOMAINS[2]!.title)).getByText("Coming soon")).toBeTruthy();
    expect(screen.queryByText("Ready now")).toBeNull();
  });

  it("links the example case when the snapshot is ready and hides it when refused or invalid", async () => {
    published([]);
    catalog([]);
    loadExampleSnapshot.mockReturnValue({ status: "ready" });
    await renderPage();
    expect(loadExampleSnapshot).toHaveBeenCalledWith(HOME_DOMAINS[0]!.packIds[0]);
    const example = screen.getByRole("link", { name: FRONT_PAGE_COPY.exampleCase });
    expect(example.getAttribute("href")).toBe(EXAMPLE_CASE_HREF);
    expect(example.className).not.toContain("bg-blue-deep");
    cleanup();

    loadExampleSnapshot.mockReturnValue({ status: "refused" });
    await renderPage();
    expect(screen.queryByRole("link", { name: FRONT_PAGE_COPY.exampleCase })).toBeNull();
    cleanup();

    loadExampleSnapshot.mockReturnValue({ status: "invalid" });
    await renderPage();
    expect(screen.queryByRole("link", { name: FRONT_PAGE_COPY.exampleCase })).toBeNull();
  });

  it("opens the preview on the parent view and moves to the professional view", async () => {
    published([]);
    catalog([]);
    loadExampleSnapshot.mockReturnValue({ status: "ready" });
    await renderPage();
    const parent = screen.getByRole("tab", { name: HERO_PREVIEW.tabs[0].label });
    const professional = screen.getByRole("tab", { name: HERO_PREVIEW.tabs[1].label });
    const panel = () => screen.getByRole("tabpanel");
    expect(parent.getAttribute("aria-selected")).toBe("true");
    expect(professional.getAttribute("aria-selected")).toBe("false");
    expect(parent.getAttribute("aria-controls")).toBe("hero-preview-panel");
    expect(professional.getAttribute("aria-controls")).toBe("hero-preview-panel");
    expect(panel().id).toBe("hero-preview-panel");
    expect(panel().getAttribute("aria-labelledby")).toBe(parent.id);
    expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
    expect(screen.getByText(HERO_PREVIEW.parent[0].label)).toBeTruthy();
    expect(screen.queryByText(HERO_PREVIEW.professional[0].label)).toBeNull();

    fireEvent.click(professional);
    expect(professional.getAttribute("aria-selected")).toBe("true");
    expect(parent.getAttribute("aria-selected")).toBe("false");
    expect(panel().id).toBe("hero-preview-panel");
    expect(panel().getAttribute("aria-labelledby")).toBe(professional.id);
    expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
    expect(screen.getByText(HERO_PREVIEW.professional[0].label)).toBeTruthy();

    fireEvent.keyDown(professional, { key: "ArrowRight" });
    expect(parent.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText(HERO_PREVIEW.parent[0].label)).toBeTruthy();
    fireEvent.keyDown(parent, { key: "ArrowRight" });
    expect(professional.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText(HERO_PREVIEW.professional[1].label)).toBeTruthy();
  });

  it("puts chosen files inside the composer", async () => {
    published([]);
    catalog([]);
    loadExampleSnapshot.mockReturnValue({ status: "ready" });
    await renderPage();
    const add = screen.getByRole("button", { name: "Add documents" });
    const box = add.closest("[data-front-start]");
    if (!box) throw new Error("Add documents is outside the composer");
    const input = box.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.multiple).toBe(true);
    const file = new File(["%PDF"], "notice.pdf", { type: "application/pdf" });
    fireEvent.change(input, { target: { files: [file] } });
    const chips = screen.getByRole("list", { name: "Attached documents" });
    expect(box.contains(chips)).toBe(true);
    expect(screen.getByText("notice.pdf")).toBeTruthy();
  });

  it("fills the composer from a card", async () => {
    published([]);
    catalog([]);
    loadExampleSnapshot.mockReturnValue({ status: "ready" });
    await renderPage();
    const domain = HOME_DOMAINS[0]!;
    fireEvent.click(screen.getByRole("button", { name: new RegExp(domain.title) }));
    expect((screen.getByLabelText("Describe your situation") as HTMLTextAreaElement).value).toBe(domain.prompt);
  });

  it("opens professional sign-in from Set up your practice, matching the clients link", async () => {
    published([]);
    catalog([]);
    loadExampleSnapshot.mockReturnValue({ status: "ready" });
    await renderPage();

    function fields() {
      const panel = screen.getByTestId("sign-in-panel");
      return {
        start: panel.querySelector('input[name="start"]')?.getAttribute("value"),
        created: panel.querySelector('input[name="new"]')?.getAttribute("value"),
        next: panel.querySelector('input[name="next"]')?.getAttribute("value"),
      };
    }

    fireEvent.click(screen.getByRole("button", { name: FRONT_PAGE_COPY.setupPractice }));
    expect(screen.getByRole("heading", { name: "Who is this for?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    const fromPractice = fields();
    expect(fromPractice).toEqual({ start: "clients", created: "1", next: MY_HIVES_PATH });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    fireEvent.click(screen.getByRole("button", { name: FRONT_PAGE_COPY.clientsPrompt }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(fields()).toEqual(fromPractice);
  });
});
