import type { Hive } from "@hiveforyou/contracts";
import { describe, expect, it } from "vitest";

import { latestOpenedHive } from "./latest-opened-hive";

function hive(id: string, updatedAt: string, deletingAt?: string): Hive {
  return {
    id,
    hiveId: id,
    name: id,
    description: null,
    kind: "own",
    clientRequestId: id,
    createdAt: updatedAt,
    updatedAt,
    ...(deletingAt ? { deletingAt } : {}),
  };
}

describe("latestOpenedHive", () => {
  it("picks the hive with the latest activity and skips one being deleted", () => {
    const older = hive("older", "2026-11-01T00:00:00.000Z");
    const newer = hive("newer", "2026-11-20T00:00:00.000Z");
    const deleting = hive("deleting", "2026-11-29T00:00:00.000Z", "2026-11-29T01:00:00.000Z");
    const picked = latestOpenedHive([older, deleting, newer], (item) => item.updatedAt);
    expect(picked?.id).toBe("newer");
  });

  it("returns null when every hive is being deleted", () => {
    const deleting = hive("deleting", "2026-11-29T00:00:00.000Z", "2026-11-29T01:00:00.000Z");
    expect(latestOpenedHive([deleting], (item) => item.updatedAt)).toBeNull();
  });
});
