import { normalizeInvitationLookup } from "@hiveforyou/contracts";
import { describe, expect, it } from "vitest";

import { usedInviteOpensHive } from "./used-invite";

const HIVE_ID = "11111111-1111-4111-8111-111111111111";
const ACCEPTER = "22222222-2222-4222-8222-222222222222";

describe("used invite", () => {
  it("opens the hive only when acceptedByViewer is true", () => {
    const same = normalizeInvitationLookup({
      status: "used",
      hiveId: HIVE_ID,
      email: "family@example.test",
      role: "member",
      acceptedByViewer: true,
    });
    expect(same?.acceptedByViewer).toBe(true);
    expect(usedInviteOpensHive(same!)).toBe(true);

    const other = normalizeInvitationLookup({
      status: "used",
      hiveId: HIVE_ID,
      email: "family@example.test",
      role: "member",
      acceptedByViewer: false,
      acceptedBy: ACCEPTER,
    });
    expect(other?.acceptedByViewer).toBe(false);
    expect(usedInviteOpensHive(other!)).toBe(false);

    const missing = normalizeInvitationLookup({
      status: "used",
      hiveId: HIVE_ID,
      email: "family@example.test",
      role: "member",
    });
    expect(usedInviteOpensHive(missing!)).toBe(false);
  });
});
