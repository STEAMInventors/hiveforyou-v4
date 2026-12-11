import { describe, expect, it, vi } from "vitest";

import { acceptHiveInvitation, invitationLandingPath } from "./accept-hive-invitation";

const HIVE = "11111111-1111-4111-8111-111111111111";

describe("invitationLandingPath", () => {
  it("sends a client to the requested papers and everyone else home", () => {
    expect(invitationLandingPath("client", HIVE)).toBe(`/hives/${HIVE}/documents?welcome=invited#requested`);
    expect(invitationLandingPath("professional", HIVE)).toBe(`/hives/${HIVE}?welcome=shared`);
    expect(invitationLandingPath("member", HIVE)).toBe(`/hives/${HIVE}?welcome=shared`);
  });
});

describe("acceptHiveInvitation", () => {
  it("accepts a member and does not activate a professional membership", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: { hiveId: HIVE, role: "member", memberState: "active" },
      error: null,
    });
    const accepted = await acceptHiveInvitation({ rpc }, "a".repeat(64));
    expect(accepted).toEqual({ hiveId: HIVE, role: "member", memberState: "active" });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0]?.[0]).toBe("accept_invitation");
  });

  it("activates a pending professional after accept", async () => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({ data: { hiveId: HIVE, role: "professional", memberState: "pending" }, error: null })
      .mockResolvedValueOnce({ data: { state: "active" }, error: null });
    const accepted = await acceptHiveInvitation({ rpc }, "b".repeat(64));
    expect(accepted.memberState).toBe("active");
    expect(rpc.mock.calls[1]?.[0]).toBe("activate_professional_membership");
  });
});
