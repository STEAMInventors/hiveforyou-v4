import { readFileSync } from "node:fs";
import path from "node:path";

import { validateTableSpec } from "@hiveforyou/contracts";
import { describe, expect, it } from "vitest";

import { loadPromptCatalog, resolvePromptsRoot } from "@/server/study-preparation/prompt-catalog";

import { renderTableExtractUserMessage } from "./render-table-extract";

const phrase = (words: string[]) => new RegExp(words.join(" "), "i");
const DOMAIN_TERMS = [
  /\biep\b/i,
  phrase(["special", "education"]),
  /\bstudent\b/i,
  /\bmedicaid\b/i,
  /\bbankruptcy\b/i,
  /\bdebtor\b/i,
  /\bcreditor\b/i,
  phrase(["chapter", "13"]),
  /\bclaimant\b/i,
  /\bpatient\b/i,
  /\bdiagnosis\b/i,
];

describe("table extract prompt", () => {
  it("loads hive-table-extract/1 and fills every placeholder", () => {
    const catalog = loadPromptCatalog();
    expect(catalog.tableExtract).toMatchObject({ task: "table_extract", id: "hive-table-extract/1" });
    const spec = validateTableSpec({
      schema: "hive.table-spec/1",
      id: "shipments",
      title: "Shipments",
      rowIs: "one shipment",
      shape: "party",
      instructions: "",
      columns: [
        { key: "name", header: "Name", type: "text", source: "read", required: true },
        { key: "kind", header: "Kind", type: "yesno", source: "classify", required: true },
        { key: "note", header: "Note", type: "text", source: "followup" },
      ],
    });
    if (!spec.ok) throw new Error(spec.errors.join("\n"));
    const message = renderTableExtractUserMessage(catalog.tableExtract.userTemplate, spec.value, {
      fileName: "notes.txt",
      documentId: "doc-1",
      pageRange: "1-2",
      pageCount: 4,
      pages: [{ pageNumber: 1, text: "alpha" }, { pageNumber: 2, text: "beta" }],
    });
    expect(message).toContain("Shipments");
    expect(message).toContain("one shipment");
    expect(message).toContain("none");
    expect(message).toContain('"kind":"classify"');
    expect(message).toContain('"options":["yes","no"]');
    expect(message).not.toContain('"key":"note"');
    expect(message).toContain("=== PAGE 1 ===\nalpha");
    expect(message).toContain("=== PAGE 2 ===\nbeta");
    expect(message).not.toMatch(/\{\{[^}]+\}\}/);
    expect(() => renderTableExtractUserMessage(`${catalog.tableExtract.userTemplate}\n{{leftover}}`, spec.value, {
      fileName: "notes.txt",
      documentId: "doc-1",
      pageRange: "1",
      pageCount: 1,
      pages: [{ pageNumber: 1, text: "alpha" }],
    })).toThrow(/placeholder/);
  });

  it("has none of the domain terms in the prompt file", () => {
    const root = resolvePromptsRoot("hive-table-extract/HiveForYou-TableExtract-v1.md");
    const file = readFileSync(path.join(root, "hive-table-extract/HiveForYou-TableExtract-v1.md"), "utf8");
    for (const pattern of DOMAIN_TERMS) expect(file).not.toMatch(pattern);
  });
});
