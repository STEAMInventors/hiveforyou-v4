// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/auth/auth-actions", () => ({
  requestSignInCodeAction: vi.fn(),
  verifySignInCodeAction: vi.fn(),
}));

const { signInWithOAuth } = vi.hoisted(() => ({ signInWithOAuth: vi.fn() }));
vi.mock("@/lib/supabase-browser", () => ({
  createBrowserSupabaseClient: () => ({ auth: { signInWithOAuth } }),
}));

import {
  requestSignInCodeAction,
  verifySignInCodeAction,
} from "@/server/auth/auth-actions";
import { authLinkErrorMessage } from "@/server/auth/messages";

import { filledAuthButtons } from "./auth-test-helpers";
import { SignInFlow } from "./SignInFlow";

const TEST_EMAIL = "maya.rivera@example.test";
const EMAIL_STEP_LEDE = "We'll email you a 6-digit code. No password needed.";

const mockedRequest = vi.mocked(requestSignInCodeAction);
const mockedVerify = vi.mocked(verifySignInCodeAction);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

const defaultFlowProps = {
  nextPath: "/hives",
  startClients: false,
  createAccount: false,
};

async function goToCodeStep(
  next = "/hives",
  extra: Partial<{ startClients: boolean; createAccount: boolean }> = {},
) {
  mockedRequest.mockResolvedValue({ step: "code", email: TEST_EMAIL, next });
  render(<SignInFlow {...defaultFlowProps} nextPath={next} {...extra} />);
  const form = screen.getByLabelText("Email").closest("form")!;
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: TEST_EMAIL } });
  fireEvent.submit(form);
  await waitFor(() => expect(screen.getByLabelText("Code from the email")).toBeTruthy());
  await waitFor(() => expect(screen.getByText(/The code works for 10 minutes/)).toBeTruthy());
}

function hiddenValue(form: HTMLFormElement, name: string): string | undefined {
  return form.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value;
}

describe("SignInFlow", () => {
  it("shows the email step with the sign-in title, one sentence, and Email me a code", () => {
    render(<SignInFlow {...defaultFlowProps} />);
    expect(screen.getByTestId("hive-mark")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Sign in to HiveForYou", level: 1 })).toBeTruthy();
    expect(screen.getByText(EMAIL_STEP_LEDE)).toBeTruthy();
    expect(screen.getByLabelText("Email")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Email me a code" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Privacy" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Terms" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Help" })).toBeTruthy();
    expect(screen.queryByText(/No password to remember/)).toBeNull();
    expect(screen.queryByRole("heading", { name: "Who is this for?" })).toBeNull();
  });

  it("hides the lede and switches back when the create-account step offers sign-in", () => {
    const onSignInInstead = vi.fn();
    render(<SignInFlow {...defaultFlowProps} shell={false} createAccount hideLede onSignInInstead={onSignInInstead} />);
    expect(screen.queryByText(EMAIL_STEP_LEDE)).toBeNull();
    expect(screen.queryByRole("heading", { name: "Who is this for?" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(onSignInInstead).toHaveBeenCalledTimes(1);
  });

  it("fills the email from a front-page prefill and leaves it editable", () => {
    render(<SignInFlow {...defaultFlowProps} createAccount prefillEmail="Dana@Firm.example" />);
    const email = screen.getByLabelText("Email") as HTMLInputElement;
    expect(email.value).toBe("dana@firm.example");
    expect(email.readOnly).toBe(false);
    fireEvent.change(email, { target: { value: "other@firm.example" } });
    expect(email.value).toBe("other@firm.example");
  });

  it("locks an invitation's address, and the invitation wins over a prefill", () => {
    render(
      <SignInFlow
        {...defaultFlowProps}
        initialEmail="invited@firm.example"
        lockEmail
        prefillEmail="dana@firm.example"
      />,
    );
    const email = screen.getByLabelText("Email") as HTMLInputElement;
    expect(email.value).toBe("invited@firm.example");
    expect(email.readOnly).toBe(true);
  });

  it("shows the code step with the address in the lede and quiet secondary actions", async () => {
    await goToCodeStep();
    expect(screen.getByRole("heading", { name: "Check your email", level: 1 })).toBeTruthy();
    expect(screen.getByLabelText("Code from the email")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Use a different email" }).className).not.toContain("bg-blue-deep");
    expect(screen.getByRole("button", { name: /Resend/ }).className).not.toContain("bg-blue-deep");
  });

  it("keeps the same sign-in title when new=1", () => {
    render(<SignInFlow {...defaultFlowProps} createAccount />);
    expect(screen.getByRole("heading", { name: "Sign in to HiveForYou" })).toBeTruthy();
    expect(screen.getByText(EMAIL_STEP_LEDE)).toBeTruthy();
  });

  it("keeps exactly one filled button on the email and code steps", async () => {
    const { unmount } = render(<SignInFlow {...defaultFlowProps} />);
    expect(filledAuthButtons()).toHaveLength(1);
    expect(filledAuthButtons()[0]?.textContent).toBe("Email me a code");
    unmount();

    await goToCodeStep();
    expect(filledAuthButtons()).toHaveLength(1);
    expect(filledAuthButtons()[0]?.textContent).toBe("Sign in");
  });

  it("shows the same account-setup line when start=clients", () => {
    render(<SignInFlow {...defaultFlowProps} startClients linkError={null} />);
    expect(screen.getByText(EMAIL_STEP_LEDE)).toBeTruthy();
    expect(
      screen.queryByText(
        "New here? Use your email. Signing in and creating an account are the same step.",
      ),
    ).toBeNull();
  });

  it("surfaces an expired link banner", () => {
    render(
      <SignInFlow
        {...defaultFlowProps}
        linkError="That link has already been used or has expired. Enter the code from the email, or send a new one."
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain("already been used");
  });

  it("maps otp_expired query copy to a role=alert banner on the email step", () => {
    const message = authLinkErrorMessage("otp_expired");
    expect(message).toBeTruthy();
    render(<SignInFlow {...defaultFlowProps} linkError={message} />);
    const banner = screen.getByRole("alert");
    expect(banner.textContent).toContain("already been used");
    expect(within(banner).queryByLabelText("Email")).toBeNull();
  });

  it("keeps next, start, and new in hidden fields on the email and code steps", async () => {
    const next = "/hives/abc";
    render(<SignInFlow nextPath={next} startClients createAccount />);
    const emailForm = screen.getByRole("button", { name: "Email me a code" }).closest("form")!;
    expect(hiddenValue(emailForm, "next")).toBe(next);
    expect(hiddenValue(emailForm, "start")).toBe("clients");
    expect(hiddenValue(emailForm, "new")).toBe("1");

    mockedRequest.mockResolvedValue({ step: "code", email: TEST_EMAIL, next });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: TEST_EMAIL } });
    fireEvent.submit(emailForm);
    await waitFor(() => expect(screen.getByLabelText("Code from the email")).toBeTruthy());

    const verifyForm = screen.getByRole("button", { name: "Sign in" }).closest("form")!;
    expect(hiddenValue(verifyForm, "next")).toBe(next);
    expect(hiddenValue(verifyForm, "email")).toBe(TEST_EMAIL);
    expect(hiddenValue(verifyForm, "start")).toBe("clients");
    expect(hiddenValue(verifyForm, "new")).toBe("1");

    const resendForm = screen.getByRole("button", { name: /Resend/ }).closest("form")!;
    expect(hiddenValue(resendForm, "next")).toBe(next);
    expect(hiddenValue(resendForm, "start")).toBe("clients");
    expect(hiddenValue(resendForm, "new")).toBe("1");
  });

  it("falls back to /hives for unsafe next paths in hidden fields", () => {
    render(<SignInFlow {...defaultFlowProps} nextPath="https://evil.example" />);
    const emailForm = screen.getByRole("button", { name: "Email me a code" }).closest("form")!;
    expect(hiddenValue(emailForm, "next")).toBe("/hives");

    cleanup();
    render(<SignInFlow {...defaultFlowProps} nextPath="//evil.example" />);
    const form = screen.getByRole("button", { name: "Email me a code" }).closest("form")!;
    expect(hiddenValue(form, "next")).toBe("/hives");
  });

  describe("code step errors", () => {
    const cases = [
      { name: "wrong code", error: "That code didn't work. Check it, or send a new one." },
      { name: "expired code", error: "That code has expired. Send a new one." },
      {
        name: "too many attempts",
        error: "Too many attempts. Wait a few minutes and try again.",
      },
    ] as const;

    for (const { name, error } of cases) {
      it(`shows ${name} next to the code field and keeps the email on the code step`, async () => {
        await goToCodeStep("/hives/x");
        const codeInput = screen.getByLabelText("Code from the email");
        codeInput.focus();
        mockedVerify.mockResolvedValue({
          error,
          field: "code",
          email: TEST_EMAIL,
          step: "code",
          next: "/hives/x",
        });
        fireEvent.change(codeInput, { target: { value: "123456" } });
        fireEvent.submit(codeInput.closest("form")!);

        await waitFor(() => {
          expect(screen.getByText(error)).toBeTruthy();
        });
        expect(screen.getByRole("heading", { name: "Check your email" })).toBeTruthy();
        expect(screen.getByText(new RegExp(TEST_EMAIL.replace(".", "\\.")))).toBeTruthy();
        const verifyForm = screen.getByRole("button", { name: "Sign in" }).closest("form")!;
        expect(hiddenValue(verifyForm, "email")).toBe(TEST_EMAIL);
        expect(screen.getByRole("alert").textContent).toBe(error);
        expect(document.activeElement).toBe(codeInput);
      });
    }
  });

  it("disables resend for 30 seconds, then resubmits via requestSignInCodeAction", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      mockedRequest.mockResolvedValue({ step: "code", email: TEST_EMAIL, next: "/hives" });
      render(<SignInFlow {...defaultFlowProps} />);
      fireEvent.change(screen.getByLabelText("Email"), { target: { value: TEST_EMAIL } });
      fireEvent.submit(screen.getByLabelText("Email").closest("form")!);
      await waitFor(() => expect(screen.getByLabelText("Code from the email")).toBeTruthy());

      const resend = screen.getByRole("button", { name: /Resend/ });
      expect(resend.hasAttribute("disabled")).toBe(true);
      expect(resend.textContent).toMatch(/\(30s\)/);

      await vi.advanceTimersByTimeAsync(30_000);

      await waitFor(() => {
        const enabled = screen.getByRole("button", { name: "Resend" });
        expect(enabled.hasAttribute("disabled")).toBe(false);
      });

      mockedRequest.mockClear();
      mockedRequest.mockResolvedValue({ step: "code", email: TEST_EMAIL, next: "/hives" });
      fireEvent.submit(screen.getByRole("button", { name: "Resend" }).closest("form")!);

      await waitFor(() => expect(mockedRequest).toHaveBeenCalledTimes(1));
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns to the email step with the address filled when choosing "Use a different email"', async () => {
    await goToCodeStep();
    fireEvent.click(screen.getByRole("button", { name: "Use a different email" }));
    expect(screen.getByRole("heading", { name: "Sign in to HiveForYou", level: 1 })).toBeTruthy();
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe(TEST_EMAIL);
  });

  it("asks Google and Microsoft to return through the same callback", async () => {
    signInWithOAuth.mockResolvedValue({ error: null });
    const first = render(<SignInFlow {...defaultFlowProps} nextPath="/hives?create=1" />);
    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    await waitFor(() => expect(signInWithOAuth).toHaveBeenCalledTimes(1));
    first.unmount();
    render(<SignInFlow {...defaultFlowProps} nextPath="/hives?create=1" />);
    fireEvent.click(screen.getByRole("button", { name: "Continue with Microsoft" }));
    await waitFor(() => expect(signInWithOAuth).toHaveBeenCalledTimes(2));
    expect(signInWithOAuth).toHaveBeenNthCalledWith(1, {
      provider: "google",
      options: {
        scopes: "email profile openid",
        redirectTo: `${window.location.origin}/auth/callback?next=%2Fhives%3Fcreate%3D1&oauth=google`,
      },
    });
    expect(signInWithOAuth).toHaveBeenNthCalledWith(2, {
      provider: "azure",
      options: {
        scopes: "email profile openid",
        redirectTo: `${window.location.origin}/auth/callback?next=%2Fhives%3Fcreate%3D1&oauth=azure`,
      },
    });
  });
});