import { describe, expect, it, vi, beforeAll } from "vitest";

const redirect = vi.fn();
vi.mock("next/navigation", () => ({
  redirect: (...args: unknown[]) => redirect(...args),
}));

const requireAuthenticatedUser = vi.fn();
vi.mock("@/server/supabase/server-client", () => ({
  requireAuthenticatedUser: () => requireAuthenticatedUser(),
}));

const signedInLandingPath = vi.fn();
vi.mock("@/server/hives/signed-in-landing", () => ({
  signedInLandingPath: (...args: unknown[]) => signedInLandingPath(...args),
}));

describe("LandingPage", () => {
  let LandingPage: () => Promise<unknown>;

  beforeAll(async () => {
    ({ default: LandingPage } = await import("./page"));
  }, 30_000);

  it("redirects a signed-in visitor with hives to the latest hive board", async () => {
    requireAuthenticatedUser.mockResolvedValue({ ok: true, userId: "user-1", client: {} });
    signedInLandingPath.mockResolvedValue("/hives/hive-latest");
    redirect.mockImplementation(() => {
      throw new Error("NEXT_REDIRECT");
    });
    await expect(LandingPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith("/hives/hive-latest");
  });

  it("redirects a signed-in visitor with no hives to the start screen", async () => {
    requireAuthenticatedUser.mockResolvedValue({ ok: true, userId: "user-1", client: {} });
    signedInLandingPath.mockResolvedValue("/hives");
    redirect.mockImplementation(() => {
      throw new Error("NEXT_REDIRECT");
    });
    await expect(LandingPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith("/hives");
  });
});