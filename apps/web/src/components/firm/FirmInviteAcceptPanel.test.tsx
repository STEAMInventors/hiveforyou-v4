// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/server/auth/auth-actions", () => ({ signOutAction: vi.fn() }));

import { FirmInviteAcceptPanel } from "./FirmInviteAcceptPanel";

afterEach(() => cleanup());

describe("FirmInviteAcceptPanel", () => {
  it("refuses used, revoked, expired, and mismatched invitations", () => {
    for (const mode of ["used", "revoked", "expired", "invalid"] as const) {
      render(<FirmInviteAcceptPanel mode={mode} />);
      expect(screen.getByTestId(`firm-invite-${mode}`)).toBeTruthy();
      expect(screen.getByRole("heading", { name: "This link cannot be used" })).toBeTruthy();
      cleanup();
    }

    render(
      <FirmInviteAcceptPanel
        mode="wrong_email"
        invitedEmail="dana@example.com"
        sessionEmail="other@example.com"
      />,
    );
    expect(screen.getByText(/dana@example.com/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });
});
