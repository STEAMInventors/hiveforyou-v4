// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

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
      <LandingStart />
    </FrontSignInProvider>,
  );
}

afterEach(() => {
  cleanup();
  saveGuestDraft.mockReset();
  saveGuestDraft.mockResolvedValue(undefined);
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
    expect(screen.getByTestId("sign-in-draft-echo").textContent).toContain("We'll start with: Reconcile vendor statements");
    expect((input as HTMLTextAreaElement).value).toContain("Reconcile vendor statements");

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByTestId("sign-in-panel")).toBeNull();
    expect((screen.getByLabelText("Describe your situation") as HTMLTextAreaElement).value).toContain(
      "Reconcile vendor statements",
    );
  });

  it("opens the same panel from the clients line, with one sign-in wording", () => {
    renderStart();
    fireEvent.click(screen.getByRole("button", { name: "Setting this up for clients?" }));
    const panel = screen.getByTestId("sign-in-panel");
    expect(panel.textContent).toContain("Continue with Google");
    expect(panel.textContent).toContain("Continue with Microsoft");
    expect(panel.textContent).not.toContain("Create your account");
    expect(screen.getByRole("button", { name: "Email me a code" })).toBeTruthy();
  });
});
