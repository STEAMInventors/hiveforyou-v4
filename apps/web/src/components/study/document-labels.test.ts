import { describe, expect, it } from "vitest";

import { findingsChipLabel, paperChipName } from "./document-labels";

describe("findingsChipLabel", () => {
  it("keeps the full role label so CSS can truncate it", () => {
    const long = "Savings account statement";
    expect(findingsChipLabel(long)).toBe(long);
    expect(findingsChipLabel(long)).not.toMatch(/\.\.\.|…/);
  });
});

describe("paperChipName", () => {
  it("uses the short display name, then the pack type, then the file stem", () => {
    expect(
      paperChipName({ shortDisplayName: "IEP", packTypeLabel: "504 plan", fileName: "scan.pdf" }),
    ).toBe("IEP");
    expect(paperChipName({ shortDisplayName: "Document", packTypeLabel: "IEP", fileName: "scan.pdf" })).toBe("IEP");
    expect(paperChipName({ fileName: "IEP.pdf" })).toBe("IEP");
    expect(paperChipName({ typeInPlainWords: "IEP.pdf" })).toBe("IEP");
    expect(paperChipName({})).toBe("Document");
  });
});