import type { Hive } from "@hiveforyou/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchMyProfile = vi.fn();
const listHivesViaEdge = vi.fn();
const loadHiveOverview = vi.fn();

vi.mock("@/lib/auth/profile", () => ({
  fetchMyProfile: (...args: unknown[]) => fetchMyProfile(...args),
}));

vi.mock("@/server/auth/action-support", () => ({
  requestCorrelationId: async () => "corr-1",
}));

vi.mock("./hive-edge-gateway", () => ({
  listHivesViaEdge: (...args: unknown[]) => listHivesViaEdge(...args),
}));

vi.mock("./hive-summary", () => ({
  loadHiveOverview: (...args: unknown[]) => loadHiveOverview(...args),
}));

import { signedInLandingPath } from "./signed-in-landing";

function hive(id: string, updatedAt: string): Hive {
  return {
    id,
    hiveId: id,
    name: id,
    description: null,
    kind: "client",
    clientRequestId: id,
    createdAt: updatedAt,
    updatedAt,
  };
}

const auth = { ok: true as const, userId: "user-1", client: {} as never };

beforeEach(() => {
  fetchMyProfile.mockReset();
  listHivesViaEdge.mockReset();
  loadHiveOverview.mockReset();
  fetchMyProfile.mockResolvedValue({ profile: { id: "user-1" }, error: null });
});

describe("signedInLandingPath", () => {
  it("sends a person with no profile to welcome", async () => {
    fetchMyProfile.mockResolvedValue({ profile: null, error: null });
    await expect(signedInLandingPath(auth)).resolves.toBe("/welcome?next=%2F");
  });

  it("sends a person with no hives to the start screen", async () => {
    listHivesViaEdge.mockResolvedValue({ hives: [] });
    await expect(signedInLandingPath(auth)).resolves.toBe("/hives");
  });

  it("sends a person to the board of the hive opened most recently", async () => {
    const older = hive("older", "2026-11-01T00:00:00.000Z");
    const newer = hive("newer", "2026-11-10T00:00:00.000Z");
    listHivesViaEdge.mockResolvedValue({ hives: [older, newer] });
    loadHiveOverview.mockImplementation(async (_client: unknown, input: { hiveId: string }) => ({
      summary: {
        study:
          input.hiveId === "older"
            ? { acceptedAt: "2026-11-28T00:00:00.000Z" }
            : { acceptedAt: "2026-11-12T00:00:00.000Z" },
      },
    }));
    await expect(signedInLandingPath(auth)).resolves.toBe("/hives/older");
  });

  it("falls back to the start screen when the hive list fails", async () => {
    listHivesViaEdge.mockRejectedValue(new Error("offline"));
    await expect(signedInLandingPath(auth)).resolves.toBe("/hives");
  });
});
