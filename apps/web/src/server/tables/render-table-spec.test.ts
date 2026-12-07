import { readFileSync } from "node:fs";
import path from "node:path";

import { validateTableSpec } from "@hiveforyou/contracts";
import { describe, expect, it } from "vitest";

import { loadPromptCatalog, resolvePromptsRoot } from "@/server/study-preparation/prompt-catalog";

import { renderTableSpecUserMessage } from "./render-table-spec";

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

describe("table spec prompt", () => {
  it("fills the request, the current spec, and the document lines", () => {
    const catalog = loadPromptCatalog();
    expect(catalog.tableSpec).toMatchObject({ task: "table_spec", id: "hive-table-spec/1" });
    const spec = validateTableSpec({
      schema: "hive.table-spec/1",
      id: "shipments",
      title: "Shipments",
      rowIs: "one shipment",
      shape: "party",
      columns: [{ key: "name", header: "Name", type: "text", source: "read" }],
    });
    if (!spec.ok) throw new Error(spec.errors.join("\n"));
    const documents = [
      ...Array.from({ length: 60 }, (_, index) => ({ fileName: `file-${index}.pdf`, pageCount: index + 1 })),
      { fileName: "extra.pdf", pageCount: 2 },
    ];
    const message = renderTableSpecUserMessage(catalog.tableSpec.userTemplate, {
      request: "  one row per shipment  ",
      currentSpec: spec.value,
      documents,
    });
    expect(message).toContain("one row per shipment");
    expect(message).toContain('"title":"Shipments"');
    expect(message).toContain("- file-0.pdf (1 pages)");
    expect(message).toContain("- and 1 more");
    expect(message).not.toMatch(/\{\{[^}]+\}\}/);
    const empty = renderTableSpecUserMessage(catalog.tableSpec.userTemplate, {
      request: "rows",
      currentSpec: null,
      documents: [],
    });
    expect(empty).toContain("none");
    expect(() => renderTableSpecUserMessage(`${catalog.tableSpec.userTemplate}\n{{leftover}}`, {
      request: "rows",
      currentSpec: null,
      documents: [],
    })).toThrow(/placeholder/);
  });

  it("has none of the domain terms in the prompt file", () => {
    const root = resolvePromptsRoot("hive-table-spec/HiveForYou-TableSpec-v1.md");
    const file = readFileSync(path.join(root, "hive-table-spec/HiveForYou-TableSpec-v1.md"), "utf8");
    for (const pattern of DOMAIN_TERMS) expect(file).not.toMatch(pattern);
  });
});
