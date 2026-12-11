// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { signedOutSignUpClass } from "@/components/button-classes";
import { LandingStart } from "@/components/LandingStart";
import {
  FRONT_PAGE_COPY,
  WHO_CLIENT_REASON,
  WHO_FAMILY_REASON,
  WHO_PRACTICE_REASON,
  resolveHomeDomains,
} from "@/content/front-page";
import { MY_HIVES_CREATE_PATH, MY_HIVES_PATH } from "@/lib/hive-routes";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/guest-draft", () => ({
  saveGuestDraft: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/supabase-browser", () => ({
  createBrowserSupabaseClient: () => ({ auth: { signInWithOAuth: vi.fn() } }),
}));

import { FrontSignInProvider } from "./FrontSignInProvider";
import { HomeHeaderNav } from "./SignedOutChrome";

function renderFront() {
  return render(
    <FrontSignInProvider>
      <HomeHeaderNav />
      <LandingStart domains={resolveHomeDomains(new Set())} />
    </FrontSignInProvider>,
  );
}

function panel() {
  return screen.getByTestId("sign-in-panel");
}

function hidden(name: string): string | null {
  return panel().querySelector(`input[name="${name}"]`)?.getAttribute("value") ?? null;
}

afterEach(() => {
  cleanup();
});

describe("signedOutSignUpClass", () => {
  it("outlines Sign up while the hero Start is the filled button", () => {
    expect(signedOutSignUpClass(true)).not.toContain("bg-blue-deep");
    expect(signedOutSignUpClass(false)).toContain("bg-blue-deep");
  });
});

describe("sign-up panel", () => {
  it("renders the who step and the sign-in step into document.body", () => {
    renderFront();
    fireEvent.click(screen.getByRole("button", { name: "Sign up" }));
    const who = screen.getByTestId("sign-in-panel");
    const whoScrim = screen.getByRole("button", { name: "Close sign-in" });
    expect(who.parentElement?.parentElement).toBe(document.body);
    expect(whoScrim.parentElement).toBe(who.parentElement);
    expect(who.className).toContain("shadow-popover");
    expect(whoScrim.className).toContain("bg-ink/40");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    const signIn = screen.getByTestId("sign-in-panel");
    const signInScrim = screen.getByRole("button", { name: "Close sign-in" });
    expect(signIn.parentElement?.parentElement).toBe(document.body);
    expect(signInScrim.parentElement).toBe(signIn.parentElement);
    expect(signIn.className).toContain("shadow-popover");
    expect(signInScrim.className).toContain("bg-ink/40");
    expect(signIn.className).toBe(who.className);
    expect(signInScrim.className).toBe(whoScrim.className);
  });

  it("opens the question from Start, Sign up, For professionals, and the clients link, and skips it for Sign in", async () => {
    renderFront();
    const box = screen.getByLabelText("Describe your situation");

    fireEvent.click(screen.getByRole("button", { name: "Sign up" }));
    expect(screen.getByRole("heading", { name: "Who is this for?" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continue" }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByTestId("who-reason")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    const file = new File(["%PDF"], "notice.pdf", { type: "application/pdf" });
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });
    fireEvent.change(box, { target: { value: "Help for my mom" } });
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect((await screen.findByRole("button", { name: /Me or my family/ })).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("who-reason").textContent).toBe(WHO_FAMILY_REASON);
    expect(screen.getByRole("button", { name: "Continue" }).hasAttribute("disabled")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    fireEvent.click(screen.getByRole("button", { name: FRONT_PAGE_COPY.navPros }));
    expect(screen.getByRole("button", { name: /My clients/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("who-reason").textContent).toBe(WHO_PRACTICE_REASON);
    fireEvent.click(screen.getByRole("button", { name: /Me or my family/ }));
    expect(screen.queryByTestId("who-reason")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    fireEvent.click(screen.getByRole("button", { name: FRONT_PAGE_COPY.clientsPrompt }));
    expect(screen.getByTestId("who-reason").textContent).toBe(WHO_PRACTICE_REASON);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("heading", { name: "Create your account" })).toBeTruthy();
    expect(panel().textContent).toContain("For your practice. Free to start.");
    expect(hidden("start")).toBe("clients");
    expect(hidden("new")).toBe("1");
    expect(hidden("next")).toBe(MY_HIVES_CREATE_PATH);
    fireEvent.click(within(panel()).getByRole("button", { name: "Sign in" }));
    expect(screen.queryByRole("heading", { name: "Who is this for?" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
    expect(hidden("start")).toBeNull();
    expect(hidden("new")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.queryByRole("heading", { name: "Who is this for?" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
    expect(panel().textContent).toContain("Continue with Google");
    expect(hidden("start")).toBeNull();
    expect(hidden("next")).toBe(MY_HIVES_PATH);
  });

  it("lets a client phrase win, then sends a family choice on without the clients flag", async () => {
    renderFront();
    fireEvent.change(screen.getByLabelText("Describe your situation"), {
      target: { value: "my mom asked me to help a client" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign up" }));
    expect((await screen.findByRole("button", { name: /My clients/ })).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("who-reason").textContent).toBe(WHO_CLIENT_REASON);
    fireEvent.click(screen.getByRole("button", { name: /Me or my family/ }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(panel().textContent).toContain("For you and your family. Free to start.");
    expect(hidden("start")).toBeNull();
    expect(hidden("new")).toBe("1");
  });
});
