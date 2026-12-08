import { describe, expect, it } from "vitest";

import { findingsChipLabel } from "./document-labels";

describe("findingsChipLabel", () => {
  it("keeps the full role label so CSS can truncate it", () => {
    const long = "Savings account statement";
    expect(findingsChipLabel(long)).toBe(long);
    expect(findingsChipLabel(long)).not.toMatch(/\.\.\.|…/);
  });
});