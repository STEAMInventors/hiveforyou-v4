import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const exchangeCodeForSession = vi.fn();
const getUser = vi.fn();

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      exchangeCodeForSession,
      getUser,
      signOut: vi.fn(),
    },
  }),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [],
    set: () => undefined,
  }),
}));

vi.mock("@/lib/supabase-config", () => ({
  getPublicSupabaseConfig: () => ({ url: "http://localhost", anonKey: "anon" }),
}));

vi.mock("@/server/config/app-origin", () => ({
  resolveAppOrigin: () => "http://localhost:3000",
}));

vi.mock("@/lib/auth/ensure-self-profile", () => ({
  ensureSelfProfile: vi.fn().mockResolvedValue({ status: "exists", suggestion: "" }),
}));

vi.mock("@/lib/auth/post-sign-in", () => ({
  resolvePostSignInPath: vi.fn(async (_client: unknown, next: string) => next),
}));

vi.mock("@/server/auth/action-support", () => ({
  logAuthFailure: vi.fn(),
  logAuthInfo: vi.fn(),
}));

import { GET } from "./route";

beforeEach(() => {
  exchangeCodeForSession.mockReset();
  getUser.mockReset();
  exchangeCodeForSession.mockResolvedValue({ error: null });
  getUser.mockResolvedValue({ data: { user: { email: "ada@example.com", user_metadata: {} } } });
});

describe("oauth callback", () => {
  for (const provider of ["google", "azure"] as const) {
    it(`keeps a draft's next path for ${provider}`, async () => {
      const request = new NextRequest(
        `http://localhost:3000/auth/callback?code=pkce&oauth=${provider}&next=${encodeURIComponent("/hives?create=1")}`,
      );
      const response = await GET(request);
      expect(response.headers.get("location")).toBe("http://localhost:3000/hives?create=1");
    });

    it(`keeps a plain next path for ${provider} when there is no draft`, async () => {
      const request = new NextRequest(`http://localhost:3000/auth/callback?code=pkce&oauth=${provider}&next=%2Fhives`);
      const response = await GET(request);
      expect(response.headers.get("location")).toBe("http://localhost:3000/hives");
    });
  }
});
