import { describe, expect, it } from "vitest";

import { arrivalBannerCopy } from "./arrival-banner";

describe("arrivalBannerCopy", () => {
  it("builds the client banner from the firm and the count, not from a URL word", () => {
    const copy = arrivalBannerCopy({
      show: true,
      kind: "invited",
      firmName: "Brightwater Law Group",
      requestedItemCount: 4,
      viewerHasDisplayName: true,
    });
    expect(copy?.title).toBe("Brightwater Law Group asked you for 4 papers.");
    expect(copy?.body).toBe("Old, partial or out of order is fine. You can stop and come back.");
    expect(copy?.title).not.toContain("welcome");
  });

  it("builds the shared banners from the inviter, the hive, and the note", () => {
    const family = arrivalBannerCopy({
      show: true,
      kind: "shared",
      role: "member",
      inviterDisplayName: "Priya Raman",
      hiveName: "Arjun's hive",
      note: "Can you look at this before Thursday?",
      viewerHasDisplayName: false,
    });
    expect(family?.title).toBe("Priya Raman shared Arjun's hive with you.");
    expect(family?.body).toBe('"Can you look at this before Thursday?" You can see and add everything.');
    expect(family?.askName).toBe(true);

    const pro = arrivalBannerCopy({
      show: true,
      kind: "shared",
      role: "professional",
      inviterDisplayName: "Priya Raman",
      hiveName: "Arjun's hive",
      ownerFirstName: "Priya",
      viewerHasDisplayName: true,
    });
    expect(pro?.body).toBe("You can read everything and ask Priya for papers.");
    expect(pro?.askName).toBe(false);
  });

  it("builds the firm banner without the hand-over sentence", () => {
    const copy = arrivalBannerCopy({
      show: true,
      kind: "joined",
      firmName: "Brightwater Law Group",
      title: "Paralegal",
      viewerHasDisplayName: true,
    });
    expect(copy?.title).toBe("You joined Brightwater Law Group as Paralegal.");
    expect(copy?.body).toBe("Take a hive from Unassigned to start.");
    expect(copy?.body).not.toMatch(/Hand it over/);
  });
});
