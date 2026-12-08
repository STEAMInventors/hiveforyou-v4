import { describe, expect, it } from "vitest";

import { truncateChipLabel } from "./truncate-chip-label";

describe("truncateChipLabel", () => {
  it("does not cut the label or append dots", () => {
    const long = "Savings account statement";
    expect(truncateChipLabel(long, 24)).toBe(long);
    expect(truncateChipLabel(long)).not.toMatch(/\.\.\.|…/);
    expect(truncateChipLabel("Bank statement")).toBe("Bank statement");
  });
});