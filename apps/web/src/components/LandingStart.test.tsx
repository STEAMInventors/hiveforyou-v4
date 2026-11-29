// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams("for=self"),
}));

const saveGuestDraft = vi.fn();
vi.mock("@/lib/guest-draft", () => ({
  saveGuestDraft: (...args: unknown[]) => saveGuestDraft(...args),
}));

import { CREATE_HIVE_AFTER_SIGN_UP_PATH } from "@/lib/hive-routes";

import { LandingStart } from "./LandingStart";

afterEach(() => {
  cleanup();
  push.mockReset();
  saveGuestDraft.mockReset();
  saveGuestDraft.mockResolvedValue(undefined);
});

describe("LandingStart", () => {
  it("renders the composer for everyone and no email field", () => {
    render(<LandingStart />);
    expect(screen.getByLabelText("Describe your situation")).toBeTruthy();
    expect(screen.queryByLabelText("Your work email")).toBeNull();
    expect(screen.queryByRole("group", { name: "Who is this for" })).toBeNull();
    expect(screen.queryByRole("button", { name: "For my clients" })).toBeNull();
    const clients = screen.getByRole("link", { name: "Start here" });
    expect(clients.getAttribute("href")).toBe("/sign-in?start=clients&new=1&next=%2Fhives");
    expect(screen.getByText(/Setting this up for your clients/)).toBeTruthy();
  });

  it("keeps the guest draft flow on Enter, including ?for=self", async () => {
    render(<LandingStart />);
    const input = screen.getByLabelText("Describe your situation");
    const file = new File(["%PDF"], "notice.pdf", { type: "application/pdf" });
    const landingPicker = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(landingPicker, { target: { files: [file] } });
    fireEvent.change(input, { target: { value: "Reconcile vendor statements for Q3" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await vi.waitFor(() => expect(saveGuestDraft).toHaveBeenCalledTimes(1));
    expect(push).toHaveBeenCalledWith(CREATE_HIVE_AFTER_SIGN_UP_PATH);
  });
});
