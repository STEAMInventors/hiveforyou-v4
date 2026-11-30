import { describe, expect, it, vi } from "vitest";

import { resolvePostSignInPath } from "./post-sign-in";

describe("resolvePostSignInPath", () => {
  it("keeps next for a person with no profile and for a returning person", async () => {
    const supabase = {
      rpc: vi
        .fn()
        .mockResolvedValueOnce({ data: null, error: null })
        .mockResolvedValueOnce({
          data: {
            userId: "aaaaaaaa-0000-4000-8000-000000000001",
            startingView: "own",
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
          error: null,
        }),
    };

    await expect(resolvePostSignInPath(supabase as never, "/hives?create=1")).resolves.toBe("/hives?create=1");
    await expect(resolvePostSignInPath(supabase as never, "/hives")).resolves.toBe("/hives");
  });

  it("sends the clients path to setup until the profile is for clients", async () => {
    const supabase = {
      rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
    };
    await expect(resolvePostSignInPath(supabase as never, "/hives", { startClients: true })).resolves.toBe(
      "/setup?next=%2Fhives",
    );
  });

  it("refuses unsafe next destinations", async () => {
    const supabase = {
      rpc: vi.fn().mockResolvedValue({
        data: {
          userId: "aaaaaaaa-0000-4000-8000-000000000001",
          startingView: "own",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
        error: null,
      }),
    };
    await expect(
      resolvePostSignInPath(supabase as never, "https://evil.example.com"),
    ).resolves.toBe("/hives");
  });
});