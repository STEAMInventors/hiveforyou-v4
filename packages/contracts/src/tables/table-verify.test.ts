import { describe, expect, it } from "vitest";

import { planTableParts, renderPageRange } from "./table-plan";
import { validateTableSpec, type TableSpec } from "./table-spec";
import { validateTableAnswer } from "./table-answer";
import { verifyTablePart } from "./table-verify";

function spec(overrides: Record<string, unknown> = {}): TableSpec {
  const validated = validateTableSpec({
    schema: "hive.table-spec/1",
    id: "shipments",
    title: "Shipments",
    rowIs: "one shipment",
    shape: "party",
    columns: [
      { key: "name", header: "Name", type: "text", source: "read", required: true },
      { key: "when", header: "When", type: "date", source: "read" },
      { key: "amount", header: "Amount", type: "money", source: "read" },
      { key: "count", header: "Count", type: "integer", source: "read" },
      { key: "share", header: "Share", type: "percent", source: "read" },
      { key: "every", header: "Every", type: "option", source: "read", options: ["week", "month", "day", "two weeks", "half month"] },
      { key: "paid", header: "Paid", type: "yesno", source: "read" },
      { key: "kind", header: "Kind", type: "option", source: "classify", options: ["box", "crate"], required: true },
    ],
    ...overrides,
  });
  if (!validated.ok) throw new Error(validated.errors.join("\n"));
  return validated.value;
}

const PAGE = "March 16, 2026 ship Northwind $1,200.00 weekly yes 30 45% box";

function answer(cells: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return {
    schema: "hive.table-extract-answer/1",
    documentDate: null,
    pagesWithNoRows: [],
    instructionsIgnored: [],
    rows: [{ evidence: [{ page: 1, quote: PAGE }], cells }],
    ...extra,
  };
}

function cell(asWritten: string, value: string | number | null = asWritten) {
  return { asWritten, value };
}

function run(raw: unknown, pages = [{ pageNumber: 1, text: PAGE }], table = spec()) {
  const validated = validateTableAnswer(raw, table, pages.map((page) => page.pageNumber));
  if (!validated.ok) throw new Error(validated.reason);
  return verifyTablePart(validated.value, table, pages, { id: "doc-1", fileName: "notes.txt" }, "1", validated.malformed);
}

describe("validateTableAnswer", () => {
  it("drops malformed items and keeps the row when a cell is unknown", () => {
    const validated = validateTableAnswer(
      {
        rows: [
          "nope",
          { cells: {} },
          {
            evidence: [{ page: 1, quote: PAGE }, { page: 2, quote: "b" }, { page: 3, quote: "c" }, { page: 4, quote: "d" }],
            cells: { name: cell("Northwind"), mystery: cell("x"), when: { asWritten: "March 16, 2026", page: 1 } },
          },
        ],
        pagesWithNoRows: [1, 9],
      },
      spec(),
      [1],
    );
    if (!validated.ok) throw new Error(validated.reason);
    expect(validated.malformed.row_not_object).toBe(1);
    expect(validated.malformed.row_evidence_missing).toBe(1);
    expect(validated.malformed.cell_unknown_column).toBe(1);
    expect(validated.malformed.cell_page_without_quote).toBe(1);
    expect(validated.value.rows[0]?.evidence).toHaveLength(3);
    expect(validated.value.rows[0]?.cells.name?.asWritten).toBe("Northwind");
    expect(validated.value.pagesWithNoRows).toEqual([1]);
  });

  it("rejects a non-object root", () => {
    expect(validateTableAnswer([], spec(), [1])).toEqual({ ok: false, reason: "answer_root_invalid" });
  });
});

describe("verifyTablePart", () => {
  it("keeps a quoted row and parses money, dates, options, and yesno", () => {
    const verified = run(answer({
      name: cell("Northwind"),
      when: cell("March 16, 2026", "2026-01-01"),
      amount: cell("$1,200.00", 1),
      count: cell("30"),
      share: cell("45%"),
      every: cell("weekly"),
      paid: cell("yes"),
      kind: cell("box", "box"),
    }));
    const row = verified.part.rows[0]!;
    expect(row.cells.when?.value).toBe("2026-03-16");
    expect(row.cells.when?.flags).toContain("model_value_differs");
    expect(row.cells.amount?.value).toBe(1200);
    expect(row.cells.count?.value).toBe(30);
    expect(row.cells.share?.value).toBe(45);
    expect(row.cells.every?.value).toBe("week");
    expect(row.cells.paid?.value).toBe("yes");
    expect(row.cells.kind?.value).toBe("box");
    expect(verified.stats.rowsKept).toBe(1);
  });

  it("parses signed money and rejects a decimal integer", () => {
    const text = "owed (1,200.00) and 30.5 and 800-";
    const verified = run(
      answer({
        name: cell("owed"),
        amount: cell("(1,200.00)"),
        count: cell("30.5"),
        kind: cell("box", "box"),
      }, { rows: [{ evidence: [{ page: 1, quote: text }], cells: { name: cell("owed"), amount: cell("(1,200.00)"), count: cell("30.5"), kind: cell("box", "box") } }] }),
      [{ pageNumber: 1, text }],
    );
    expect(verified.part.rows[0]?.cells.amount?.value).toBe(-1200);
    expect(verified.part.rows[0]?.cells.count?.status).toBe("unparsed");
    const trailing = run(
      { rows: [{ evidence: [{ page: 1, quote: text }], cells: { name: cell("owed"), amount: cell("800-"), kind: cell("box", "box") } }] },
      [{ pageNumber: 1, text }],
    );
    expect(trailing.part.rows[0]?.cells.amount?.value).toBe(-800);
  });

  it("drops a cell whose writing is not in the quote and a row with no surviving evidence", () => {
    const missing = run(answer({ name: cell("Southwind"), kind: cell("box", "box") }));
    expect(missing.part.rows).toHaveLength(0);
    expect(missing.stats.droppedByReason.cell_not_in_quote).toBeGreaterThan(0);
    expect(missing.stats.droppedByReason["required_missing:name"]).toBe(1);

    const rejected = run(answer({ name: cell("Northwind"), kind: cell("box", "box") }, {
      rows: [{ evidence: [{ page: 1, quote: "not on the page" }], cells: { name: cell("Northwind"), kind: cell("box", "box") } }],
    }));
    expect(rejected.part.rows).toHaveLength(0);
    expect(rejected.stats.droppedByReason.row_evidence_rejected).toBe(1);
  });

  it("drops a case-only cell match", () => {
    const verified = run(answer({ name: cell("northwind"), kind: cell("box", "box") }));
    expect(verified.part.rows).toHaveLength(0);
    expect(verified.stats.droppedByReason.cell_case_mismatch).toBeGreaterThan(0);
  });

  it("infers a year for a month and day, and does not treat 1043 as a year", () => {
    const text = "paid 03/16 check 1043";
    const pages = [{ pageNumber: 1, text: `Statement 2024 ${text}` }];
    const inferred = run(
      {
        documentDate: null,
        rows: [{ evidence: [{ page: 1, quote: text }], cells: { name: cell("paid"), when: cell("03/16", "2024-03-16"), kind: cell("box", "box") } }],
      },
      pages,
    );
    expect(inferred.part.rows[0]?.cells.when?.value).toBe("2024-03-16");
    expect(inferred.part.rows[0]?.cells.when?.flags).toContain("year_from_document");
    const refused = run(
      { rows: [{ evidence: [{ page: 1, quote: text }], cells: { name: cell("paid"), when: cell("03/16", "1043-03-16"), kind: cell("box", "box") } }] },
      [{ pageNumber: 1, text }],
    );
    expect(refused.part.rows[0]?.cells.when?.status).toBe("unparsed");
    const monthOnly = run(
      { rows: [{ evidence: [{ page: 1, quote: "March 2026" }], cells: { name: cell("March 2026"), when: cell("March 2026", "2026-03-01"), kind: cell("box", "box") } }] },
      [{ pageNumber: 1, text: "March 2026 Northwind box" }],
    );
    expect(monthOnly.part.rows[0]?.cells.when?.status).toBe("unparsed");
  });

  it("keeps an invalid classify option out and a missing support quote as a flag", () => {
    const invalid = run(answer({ name: cell("Northwind"), kind: cell("parcel", "parcel") }));
    expect(invalid.part.rows).toHaveLength(0);
    expect(invalid.stats.droppedByReason.option_invalid).toBe(1);
    const unsupported = run(answer({ name: cell("Northwind"), kind: { asWritten: "not written", value: "box" } }));
    expect(unsupported.part.rows[0]?.cells.kind?.value).toBe("box");
    expect(unsupported.part.rows[0]?.cells.kind?.asWritten).toBe("");
    expect(unsupported.stats.droppedByReason.classify_support_not_found).toBe(1);
  });

  it("keeps a required cell that is present but unparsed", () => {
    const table = spec({
      columns: [{ key: "when", header: "When", type: "date", source: "read", required: true }],
    });
    const verified = run(
      { rows: [{ evidence: [{ page: 1, quote: "March 2026" }], cells: { when: cell("March 2026", "2026-03-01") } }] },
      [{ pageNumber: 1, text: "March 2026" }],
      table,
    );
    expect(verified.part.rows).toHaveLength(1);
    expect(verified.part.rows[0]?.cells.when?.status).toBe("unparsed");
  });

  it("collapses a duplicate row and checks an ignored instruction line", () => {
    const row = { evidence: [{ page: 1, quote: PAGE }], cells: { name: cell("Northwind"), kind: cell("box", "box") } };
    const verified = run({
      rows: [row, row],
      instructionsIgnored: [{ page: 1, quote: "weekly yes" }, { page: 1, quote: "missing line" }],
    });
    expect(verified.part.rows).toHaveLength(1);
    expect(verified.stats.droppedByReason.duplicate_in_part).toBe(1);
    expect(verified.part.instructionsIgnored).toEqual([{ page: 1, quote: "weekly yes" }]);
    expect(verified.stats.droppedByReason.quote_not_found).toBe(1);
  });

  it("reads a document date only from a quote and does not invent its year", () => {
    const text = "Opened March 16, 2026 for Northwind";
    const dated = run(
      {
        documentDate: { asWritten: "March 16, 2026", value: "2026-03-16", page: 1, quote: "Opened March 16, 2026" },
        rows: [{ evidence: [{ page: 1, quote: "Northwind" }], cells: { name: cell("Northwind"), kind: cell("Northwind", "box") } }],
      },
      [{ pageNumber: 1, text }],
    );
    expect(dated.part.documentDate).toBe("2026-03-16");
    const yearless = run(
      {
        documentDate: { asWritten: "March 16", value: "2026-03-16", page: 1, quote: "Opened March 16" },
        rows: [{ evidence: [{ page: 1, quote: "Northwind" }], cells: { name: cell("Northwind"), kind: cell("box", "box") } }],
      },
      [{ pageNumber: 1, text: "Opened March 16 Northwind box" }],
    );
    expect(yearless.part.documentDate).toBeNull();
    expect(yearless.stats.droppedByReason.document_date_rejected).toBe(1);
  });
});

describe("planTableParts", () => {
  it("groups consecutive pages by count and character cap", () => {
    const pages = [1, 2, 3, 4, 5].map((pageNumber) => ({ pageNumber, text: "abc" }));
    expect(planTableParts(pages, 3).map((part) => part.pageRange)).toEqual(["1-3", "4-5"]);
    const gapped = [{ pageNumber: 1, text: "a" }, { pageNumber: 3, text: "b" }];
    expect(planTableParts(gapped, 8).map((part) => part.pageRange)).toEqual(["1", "3"]);
    const heavy = [{ pageNumber: 1, text: "x".repeat(10) }, { pageNumber: 2, text: "y".repeat(10) }];
    expect(planTableParts(heavy, 8, 12).map((part) => part.pageRange)).toEqual(["1", "2"]);
    const only = planTableParts([{ pageNumber: 1, text: "x".repeat(30) }], 3, 10);
    expect(only.map((part) => part.pageRange)).toEqual(["1"]);
    expect(renderPageRange(planTableParts(pages, 8)[0]!, 5)).toBe("all");
    expect(renderPageRange(planTableParts(pages, 3)[0]!, 5)).toBe("1-3");
  });
});
