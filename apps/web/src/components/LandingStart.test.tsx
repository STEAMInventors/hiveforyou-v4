// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { COMPOSER_EXAMPLE_INTERVAL_MS, HOME_DOMAINS, resolveHomeDomains } from "@/content/front-page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams("for=self"),
}));

const saveGuestDraft = vi.fn();
vi.mock("@/lib/guest-draft", () => ({
  saveGuestDraft: (...args: unknown[]) => saveGuestDraft(...args),
}));

vi.mock("@/lib/supabase-browser", () => ({
  createBrowserSupabaseClient: () => ({ auth: { signInWithOAuth: vi.fn() } }),
}));

import { FrontSignInProvider } from "./home/FrontSignInProvider";
import { LandingStart } from "./LandingStart";

function renderStart() {
  return render(
    <FrontSignInProvider>
      <LandingStart domains={resolveHomeDomains(new Set())} />
    </FrontSignInProvider>,
  );
}

afterEach(() => {
  cleanup();
  saveGuestDraft.mockReset();
  saveGuestDraft.mockResolvedValue(undefined);
  vi.useRealTimers();
});

describe("LandingStart", () => {
  it("renders the composer for everyone and no email field", () => {
    renderStart();
    expect(screen.getByLabelText("Describe your situation")).toBeTruthy();
    expect(screen.queryByLabelText("Your work email")).toBeNull();
    expect(screen.queryByRole("group", { name: "Who is this for" })).toBeNull();
    expect(screen.getByRole("button", { name: "Setting this up for clients?" })).toBeTruthy();
  });

  it("opens the sign-in panel on Enter and keeps the draft when the panel closes", async () => {
    renderStart();
    const input = screen.getByLabelText("Describe your situation");
    const file = new File(["%PDF"], "notice.pdf", { type: "application/pdf" });
    const landingPicker = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(landingPicker, { target: { files: [file] } });
    fireEvent.change(input, { target: { value: "Reconcile vendor statements for Q3" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await vi.waitFor(() => expect(screen.getByTestId("sign-in-panel")).toBeTruthy());
    expect(saveGuestDraft).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "Who is this for?" })).toBeTruthy();
    expect(screen.getByTestId("sign-in-panel").textContent).toContain("Reconcile vendor statements for Q3");
    expect(screen.getByTestId("sign-in-panel").textContent).toContain("1 document");
    expect((input as HTMLTextAreaElement).value).toContain("Reconcile vendor statements");

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByTestId("sign-in-panel")).toBeNull();
    expect((screen.getByLabelText("Describe your situation") as HTMLTextAreaElement).value).toContain(
      "Reconcile vendor statements",
    );
  });

  it("does not submit the example when the box is empty", () => {
    renderStart();
    const input = screen.getByLabelText("Describe your situation") as HTMLTextAreaElement;
    expect(input.value).toBe("");
    expect(input.placeholder.startsWith("e.g. ")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(screen.getByText("Describe what you're trying to get done.")).toBeTruthy();
    expect(screen.queryByTestId("sign-in-panel")).toBeNull();
    expect(input.value).toBe("");
  });

  it("does not rotate the example after a card is picked", () => {
    vi.useFakeTimers();
    renderStart();
    const input = screen.getByLabelText("Describe your situation") as HTMLTextAreaElement;
    const before = input.placeholder;
    fireEvent.click(screen.getByRole("button", { name: new RegExp(HOME_DOMAINS[0]!.title) }));
    act(() => {
      vi.advanceTimersByTime(COMPOSER_EXAMPLE_INTERVAL_MS * 2);
    });
    expect(input.value).toBe(HOME_DOMAINS[0]!.prompt);
    expect(input.placeholder).toBe(before);
  });

  it("opens the who step from the clients line", () => {
    renderStart();
    fireEvent.click(screen.getByRole("button", { name: "Setting this up for clients?" }));
    const panel = screen.getByTestId("sign-in-panel");
    expect(screen.getByRole("heading", { name: "Who is this for?" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /My clients/ }).getAttribute("aria-pressed")).toBe("true");
    expect(panel.textContent).not.toContain("Continue with Google");
  });
});
