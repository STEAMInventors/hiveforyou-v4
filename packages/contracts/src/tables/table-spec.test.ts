import { describe, expect, it } from "vitest";

import {
  canonicalTableJson,
  dateInWindow,
  defaultPageBatch,
  extractionDigest,
  perPeriodValue,
  sha256Hex,
  specDigest,
  validateTableSpec,
  windowBounds,
  type TableSpec,
} from "./table-spec";

const PROMPT = `sha256:${"ab".repeat(32)}`;

function column(overrides: Record<string, unknown> = {}) {
  return { key: "name", header: "Name", type: "text", source: "read", ...overrides };
}

function raw(overrides: Record<string, unknown> = {}) {
  return {
    schema: "hive.table-spec/1",
    id: "shipments",
    title: "Shipments",
    rowIs: "one shipment",
    shape: "party",
    columns: [column({ required: true }), column({ key: "amount", header: "Amount", type: "money" })],
    ...overrides,
  };
}

function ok(overrides: Record<string, unknown> = {}): TableSpec {
  const validated = validateTableSpec(raw(overrides));
  if (!validated.ok) throw new Error(validated.errors.join("\n"));
  return validated.value;
}

function errorsOf(overrides: Record<string, unknown>): string[] {
  const validated = validateTableSpec(raw(overrides));
  if (validated.ok) throw new Error("expected errors");
  return validated.errors;
}

describe("validateTableSpec", () => {
  it("fills defaults so two equivalent specs compare equal", () => {
    const filled = ok();
    expect(filled.instructions).toBe("");
    expect(filled.caseDate).toBeNull();
    expect(filled.merge).toBeNull();
    expect(filled.version).toBeNull();
    expect(filled.filters).toEqual([]);
    expect(filled.sort).toEqual([]);
    expect(filled.totals).toEqual([]);
    expect(filled.pageBatch).toBe(defaultPageBatch("party"));
    expect(filled.columns[0]?.description).toBe("");
    expect(filled.columns[0]?.required).toBe(true);
    expect(filled.columns[1]?.required).toBe(false);
    const implied = ok({ instructions: "", pageBatch: null, filters: [], sort: [], totals: [], caseDate: null, merge: null, version: null });
    expect(specDigest(implied)).toBe(specDigest(filled));
    expect(canonicalTableJson(implied)).toBe(canonicalTableJson(filled));
  });

  it("hashes canonical json with sorted keys and a known sha256", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    const left = ok({ title: "Shipments" });
    expect(specDigest(left)).toBe(specDigest(ok()));
    expect(canonicalTableJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
  });

  it("keeps the extraction digest stable for code-only changes", () => {
    const base = ok({
      shape: "transaction",
      caseDate: { label: "Opened", required: true },
      columns: [
        column({ key: "when", header: "When", type: "date", required: true }),
        column({ key: "amount", header: "Amount", type: "money", required: true }),
        column({ key: "kind", header: "Kind", type: "option", source: "classify", options: ["box", "crate"], required: true }),
        column({ key: "big", header: "Big", type: "yesno", source: "computed", compute: { op: "at_least", column: "amount", value: 10 } }),
      ],
      filters: [{ column: "amount", op: "at_least", value: 5 }],
      sort: [{ column: "when", direction: "asc" }],
      totals: [{ label: "Sum", column: "amount", op: "sum" }],
      merge: { by: ["kind"], policies: { amount: { policy: "latest" } } },
    });
    const changedCode = ok({
      shape: "transaction",
      caseDate: { label: "Closed", required: false },
      columns: [
        column({ key: "when", header: "When", type: "date", required: true }),
        column({ key: "amount", header: "Amount", type: "money", required: true }),
        column({ key: "kind", header: "Kind", type: "option", source: "classify", options: ["box", "crate"], required: true }),
        column({ key: "big", header: "Large", type: "yesno", source: "computed", compute: { op: "at_least", column: "amount", value: 99 } }),
      ],
      filters: [{ column: "amount", op: "at_least", value: 9 }],
      sort: [{ column: "amount", direction: "desc" }],
      totals: [{ label: "Other", column: "amount", op: "count" }],
      merge: { by: ["kind"], policies: { amount: { policy: "earliest" } } },
    });
    expect(extractionDigest(changedCode, PROMPT)).toBe(extractionDigest(base, PROMPT));
    expect(specDigest(changedCode)).not.toBe(specDigest(base));
    expect(extractionDigest(ok({ ...raw(), rowIs: "one parcel" }), PROMPT)).not.toBe(extractionDigest(base, PROMPT));
    const instructions = ok({ instructions: "Skip blanks." });
    expect(extractionDigest(instructions, PROMPT)).not.toBe(extractionDigest(ok(), PROMPT));
    const option = ok({
      columns: [column({ key: "kind", header: "Kind", type: "option", options: ["box", "bag"], source: "read", required: true })],
    });
    const optionChanged = ok({
      columns: [column({ key: "kind", header: "Kind", type: "option", options: ["box", "crate"], source: "read", required: true })],
    });
    expect(extractionDigest(option, PROMPT)).not.toBe(extractionDigest(optionChanged, PROMPT));
    const batched = ok({ shape: "party", pageBatch: 4 });
    expect(extractionDigest(batched, PROMPT)).not.toBe(extractionDigest(ok(), PROMPT));
  });

  it("names the field on every rejected rule", () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ schema: "other" }, "schema"],
      [{ id: "Bad" }, "id"],
      [{ title: "" }, "title"],
      [{ rowIs: "" }, "rowIs"],
      [{ instructions: "x".repeat(1501) }, "instructions"],
      [{ shape: "ledger" }, "shape"],
      [{ extra: true }, "extra"],
      [{ columns: [] }, "columns"],
      [{ columns: [column({ key: "1bad" })] }, "key"],
      [{ columns: [column(), column()] }, "header"],
      [{ columns: [column({ key: "name", header: "Name" }), column({ key: "title", header: "name" })] }, "header"],
      [{ columns: [column({ description: "x".repeat(401) })] }, "description"],
      [{ columns: [column({ type: "flag" })] }, "type"],
      [{ columns: [column({ type: "option", options: ["only"] })] }, "options"],
      [{ columns: [column({ type: "text", options: ["a", "b"] })] }, "options"],
      [{ columns: [column({ source: "classify", type: "text" })] }, "type"],
      [{ columns: [column({ source: "followup", type: "money" })] }, "type"],
      [{ columns: [column({ source: "document" })] }, "document"],
      [{ columns: [column({ source: "document", document: "fileName", type: "date" })] }, "type"],
      [{ columns: [column({ source: "document", document: "documentDate", type: "text" })] }, "type"],
      [{ columns: [column({ source: "followup", required: true, type: "text" })] }, "required"],
      [{ columns: [column({ source: "computed", type: "text", compute: { op: "at_least", column: "amount", value: 1 } })] }, "type"],
      [{ pageBatch: 0 }, "pageBatch"],
      [{ pageBatch: 21 }, "pageBatch"],
      [{ filters: [{ column: "missing", op: "equals", value: "a" }] }, "column"],
      [{ sort: [{ column: "name", direction: "sideways" }] }, "direction"],
      [{ totals: [{ label: "T", column: "name", op: "sum" }] }, "column"],
      [{
        columns: [column({ required: true }), column({ key: "note", header: "Note", type: "text", source: "followup" })],
        merge: { by: ["note"], policies: {} },
      }, "merge.by"],
      [{ merge: { by: ["name"], policies: { name: { policy: "join" } } } }, "policies"],
      [{ version: { column: "name", compare: ["amount"] } }, "version"],
    ];
    for (const [overrides, field] of cases) {
      const errors = errorsOf(overrides);
      expect(errors.some((error) => error.includes(field)), errors.join(" | ")).toBe(true);
    }
  });

  it("accepts one neutral spec for each shape", () => {
    expect(ok({ shape: "party" }).shape).toBe("party");
    expect(ok({ shape: "holding", pageBatch: null }).pageBatch).toBe(8);
    expect(ok({
      shape: "measurement",
      columns: [
        column({ key: "probe", header: "Probe", required: true }),
        column({ key: "reading", header: "Reading", type: "number", required: true }),
        column({ key: "taken", header: "Taken", type: "date", required: true }),
      ],
      merge: { by: ["probe", "taken"], policies: {} },
    }).shape).toBe("measurement");
    const transaction = ok({
      shape: "transaction",
      caseDate: { label: "Opened", required: true },
      columns: [
        column({ key: "when", header: "When", type: "date", required: true }),
        column({ key: "amount", header: "Amount", type: "money", required: true }),
        column({ key: "inside", header: "Inside", type: "yesno", source: "computed", compute: { op: "in_window", date: "when", window: { before: { months: 60 } } } }),
      ],
      filters: [{ column: "when", op: "in_window", window: { before: { months: 60 } } }],
    });
    expect(transaction.pageBatch).toBe(3);
    const versioned = ok({
      shape: "version_item",
      columns: [
        column({ key: "edition", header: "Edition", type: "date", source: "document", document: "documentDate" }),
        column({ key: "item", header: "Item", required: true }),
        column({ key: "count", header: "Count", type: "integer", required: true }),
        column({ key: "every", header: "Every", type: "option", options: ["week", "month", "day"], required: true }),
        column({ key: "perWeek", header: "Per week", type: "number", source: "computed", compute: { op: "per_period", amount: "count", per: "every", to: "week" } }),
        column({ key: "delta", header: "Delta", type: "text", source: "computed", compute: { op: "change_from_previous_version" } }),
      ],
      merge: { by: ["edition", "item"], policies: {} },
      version: { column: "edition", compare: ["count", "every"] },
    });
    expect(versioned.version?.column).toBe("edition");
    expect(errorsOf({
      shape: "version_item",
      columns: [column({ key: "edition", header: "Edition", type: "date" }), column({ key: "item", header: "Item" })],
      merge: { by: ["item"], policies: {} },
      version: { column: "edition", compare: ["item"] },
    }).some((error) => error.includes("version.column"))).toBe(true);
    expect(errorsOf({
      columns: [column({ key: "mark", header: "Mark", type: "text", source: "computed", compute: { op: "change_from_previous_version" } })],
    }).some((error) => error.includes("change_from_previous_version"))).toBe(true);
  });

  it("rejects a window without a case date and a day window on a monthly average", () => {
    expect(errorsOf({
      columns: [column({ key: "when", header: "When", type: "date" }), column({ key: "inside", header: "Inside", type: "yesno", source: "computed", compute: { op: "in_window", date: "when", window: { before: { days: 10 } } } })],
    }).some((error) => error.includes("caseDate"))).toBe(true);
    expect(errorsOf({
      shape: "transaction",
      caseDate: { label: "Opened", required: true },
      columns: [column({ key: "when", header: "When", type: "date" }), column({ key: "amount", header: "Amount", type: "money" })],
      filters: [{ column: "when", op: "in_window", window: { before: { days: 10 } } }],
      totals: [{ label: "Avg", column: "amount", op: "monthly_average_over_window", window: { before: { days: 10 } } }],
    }).some((error) => error.includes("days"))).toBe(true);
    expect(errorsOf({
      columns: [column({ key: "amount", header: "Amount", type: "money" })],
      totals: [{ label: "Avg", column: "amount", op: "monthly_average_over_window", window: { before: { months: 6 } } }],
    }).some((error) => error.includes("in_window"))).toBe(true);
  });
});

describe("windows and per_period", () => {
  it("covers months, shorter months, days, years, and calendar months", () => {
    expect(windowBounds("2026-03-31", { before: { months: 1 } })).toEqual({ start: "2026-02-28", end: "2026-03-31" });
    expect(windowBounds("2026-03-16", { before: { days: 10 } })).toEqual({ start: "2026-03-06", end: "2026-03-16" });
    expect(windowBounds("2026-03-16", { before: { years: 1 } })).toEqual({ start: "2025-03-16", end: "2026-03-16" });
    expect(windowBounds("2026-03-16", { before: { calendarMonths: 6 } })).toEqual({ start: "2025-09-01", end: "2026-02-28" });
    expect(windowBounds("2026-01-15", { before: { calendarMonths: 6 } })).toEqual({ start: "2025-07-01", end: "2025-12-31" });
    expect(dateInWindow("2025-09-01", "2026-03-16", { before: { calendarMonths: 6 } })).toBe(true);
    expect(dateInWindow("2026-03-01", "2026-03-16", { before: { calendarMonths: 6 } })).toBe(false);
    expect(dateInWindow("2026-02-02", "2026-02-02", { before: { months: 60 } })).toBe(true);
  });

  it("converts periods and rounds half away from zero", () => {
    expect(perPeriodValue(120, "month", "week")).toBe(27.69);
    expect(perPeriodValue(30, "month", "week")).toBe(6.92);
    expect(perPeriodValue(150, "week", "week")).toBe(150);
    expect(perPeriodValue(90, "week", "week")).toBe(90);
    expect(perPeriodValue(10, "day", "week")).toBe("cannot_convert_period");
  });
});
