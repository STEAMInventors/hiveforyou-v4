import { describe, expect, it } from "vitest";

import { reorderIssueParagraphs } from "./open-issues";

describe("reorderIssueParagraphs", () => {
  it("puts tagged paragraphs into menu order and leaves untagged paragraphs in place", () => {
    const paragraphs = [
      { text: "G", issueId: "rankGroup:g" },
      { text: "A", issueId: "rankGroup:a" },
      { text: "U" },
      { text: "B", issueId: "rankGroup:b" },
    ];
    const menu = [{ id: "rankGroup:a" }, { id: "rankGroup:b" }, { id: "rankGroup:g" }];
    const result = reorderIssueParagraphs(paragraphs, menu);
    expect(result.paragraphs.map((paragraph) => paragraph.text)).toEqual(["A", "B", "U", "G"]);
    expect(result.changed).toBe(true);
  });
});
