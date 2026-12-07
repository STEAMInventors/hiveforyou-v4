import { describe, expect, it } from "vitest";

import { columnKeyFromHeader, removeColumn } from "./table-edit";
import { validateTableSpec, type TableSpec } from "./table-spec";

function spec(raw: unknown): TableSpec {
  const validated = validateTableSpec(raw);
  if (!validated.ok) throw new Error(validated.errors.join("\n"));
  return validated.value;
}

describe("columnKeyFromHeader", () => {
  it("builds a camelCase key and adds a number when the key is taken", () => {
    expect(columnKeyFromHeader("New column", [])).toBe("newColumn");
    expect(columnKeyFromHeader("New column", ["newColumn"])).toBe("newColumn2");
    expect(columnKeyFromHeader("Address 1", [])).toBe("address1");
    expect(columnKeyFromHeader("123 Main", [])).toBe("column123Main");
  });
});

describe("removeColumn", () => {
  it("drops a filter, a total, a sort, and a join key that use the column", () => {
    const start = spec({
      schema: "hive.table-spec/1",
      id: "rows",
      title: "Rows",
      rowIs: "one row",
      shape: "party",
      columns: [
        { key: "name", header: "Name", type: "text", source: "read" },
        { key: "amount", header: "Amount", type: "money", source: "read" },
        { key: "fee", header: "Fee", type: "money", source: "read" },
        { key: "when", header: "When", type: "date", source: "read" },
      ],
      merge: { by: ["name", "amount"], policies: { when: { policy: "latest" } } },
      filters: [{ column: "amount", op: "at_least", value: 5, keepEmpty: false }],
      totals: [{ label: "Sum", column: "fee", op: "sum", where: { column: "amount", equals: "5" } }],
      sort: [{ column: "amount", direction: "desc" }],
    });
    const removed = removeColumn(start, "amount");
    expect(validateTableSpec(removed.spec).ok).toBe(true);
    expect(removed.spec.filters).toEqual([]);
    expect(removed.spec.totals).toEqual([]);
    expect(removed.spec.sort).toEqual([]);
    expect(removed.spec.merge?.by).toEqual(["name"]);
    expect(removed.removedRules).toBeGreaterThan(0);
    expect(removed.spec.columns.map((column) => column.key)).not.toContain("amount");
  });

  it("drops a worked-out column that uses the removed column", () => {
    const start = spec({
      schema: "hive.table-spec/1",
      id: "rows",
      title: "Rows",
      rowIs: "one row",
      shape: "party",
      columns: [
        { key: "amount", header: "Amount", type: "money", source: "read" },
        { key: "name", header: "Name", type: "text", source: "read" },
        { key: "big", header: "Big", type: "yesno", source: "computed", compute: { op: "at_least", column: "amount", value: 1 } },
      ],
    });
    const removed = removeColumn(start, "amount");
    expect(removed.spec.columns.map((column) => column.key)).toEqual(["name"]);
    expect(removed.removedRules).toBe(1);
  });

  it("drops version rules and the change column when the version column goes", () => {
    const start = spec({
      schema: "hive.table-spec/1",
      id: "plans",
      title: "Plans",
      rowIs: "one line",
      shape: "version_item",
      columns: [
        { key: "planDate", header: "Plan date", type: "date", source: "read" },
        { key: "name", header: "Name", type: "text", source: "read" },
        { key: "minutes", header: "Minutes", type: "integer", source: "read" },
        { key: "change", header: "Change", type: "text", source: "computed", compute: { op: "change_from_previous_version" } },
      ],
      merge: { by: ["name", "planDate"], policies: {} },
      version: { column: "planDate", compare: ["minutes"] },
    });
    const removed = removeColumn(start, "planDate");
    expect(removed.spec.shape).toBe("party");
    expect(removed.spec.version).toBeNull();
    expect(removed.spec.columns.map((column) => column.key)).not.toContain("change");
    expect(validateTableSpec(removed.spec).ok).toBe(true);
  });
});
