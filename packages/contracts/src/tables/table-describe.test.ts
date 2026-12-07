import { describe, expect, it } from "vitest";

import { describeTableSpec, windowPhrase } from "./table-describe";
import { validateTableSpec, type TableSpec } from "./table-spec";

function spec(raw: unknown): TableSpec {
  const validated = validateTableSpec(raw);
  if (!validated.ok) throw new Error(validated.errors.join("\n"));
  return validated.value;
}

const base = {
  schema: "hive.table-spec/1",
  id: "rows",
  title: "Rows",
  rowIs: "one shipment",
  shape: "party",
  columns: [{ key: "name", header: "Name", type: "text", source: "read" }],
};

describe("describeTableSpec", () => {
  it("names the row and the case date first", () => {
    const rules = describeTableSpec(spec({
      ...base,
      caseDate: { label: "Filing date", required: true },
    })).rules;
    expect(rules[0]).toBe("This table needs the filing date.");
    expect(rules[1]).toBe("Each row is one shipment.");
  });

  it("strips a leading one from every shape the same way", () => {
    expect(describeTableSpec(spec({ ...base, shape: "holding", rowIs: "One account." })).rules[0]).toBe("Each row is one account.");
  });

  it("joins one, two, and three columns, and keeps empty transactions apart", () => {
    const one = describeTableSpec(spec({
      ...base,
      merge: { by: ["name"], policies: {} },
    })).rules;
    expect(one).toContain("Rows from different documents are joined when Name matches.");
    expect(one).toContain("When the documents disagree on anything else, both values are shown so you can choose.");

    const two = describeTableSpec(spec({
      ...base,
      columns: [
        { key: "name", header: "Name", type: "text", source: "read" },
        { key: "city", header: "City", type: "text", source: "read" },
      ],
      merge: { by: ["name", "city"], policies: {} },
    })).rules;
    expect(two).toContain("Rows from different documents are joined when Name and City match.");

    const three = describeTableSpec(spec({
      ...base,
      shape: "transaction",
      columns: [
        { key: "name", header: "Name", type: "text", source: "read" },
        { key: "city", header: "City", type: "text", source: "read" },
        { key: "when", header: "When", type: "date", source: "read" },
      ],
      merge: { by: ["name", "city", "when"], policies: {} },
    })).rules;
    expect(three).toContain("Rows from different documents are joined when Name, City and When match. Rows with an empty When are never joined.");
  });

  it("states each merge policy", () => {
    const rules = describeTableSpec(spec({
      ...base,
      columns: [
        { key: "name", header: "Name", type: "text", source: "read" },
        { key: "when", header: "When", type: "date", source: "read" },
        { key: "amount", header: "Amount", type: "money", source: "read" },
        { key: "note", header: "Note", type: "text", source: "read" },
        { key: "kind", header: "Kind", type: "text", source: "read" },
        { key: "status", header: "Status", type: "option", source: "read", options: ["unknown", "known"] },
      ],
      merge: {
        by: ["name"],
        policies: {
          when: { policy: "earliest" },
          amount: { policy: "latest" },
          note: { policy: "latest_by", by: "when" },
          kind: { policy: "join" },
          status: { policy: "prefer_not", value: "unknown" },
        },
      },
    })).rules;
    expect(rules).toContain("If the documents give different When, the earliest is used.");
    expect(rules).toContain("If the documents give different Amount, the latest is used.");
    expect(rules).toContain("If the documents give different Note, the one with the latest When is used.");
    expect(rules).toContain("Different Kind values are all kept.");
    expect(rules).toContain('Status: "unknown" is used only when nothing else is found.');
  });

  it("states version, filters, worked-out columns, blanks, and totals", () => {
    const rules = describeTableSpec(spec({
      ...base,
      shape: "version_item",
      caseDate: { label: "As of date", required: true },
      columns: [
        { key: "planDate", header: "Plan date", type: "date", source: "read" },
        { key: "name", header: "Name", type: "text", source: "read" },
        { key: "amount", header: "Amount", type: "money", source: "read" },
        { key: "when", header: "When", type: "date", source: "read" },
        { key: "kind", header: "Kind", type: "option", source: "read", options: ["a", "b"] },
        { key: "per", header: "Per", type: "option", source: "read", options: ["month", "year"] },
        { key: "inWindow", header: "In window", type: "yesno", source: "computed", compute: { op: "in_window", date: "when", window: { before: { months: 6 } } } },
        { key: "big", header: "Big", type: "yesno", source: "computed", compute: { op: "at_least", column: "amount", value: 10 } },
        { key: "picked", header: "Picked", type: "yesno", source: "computed", compute: { op: "is_one_of", column: "kind", values: ["a", "b"] } },
        { key: "span", header: "Span", type: "integer", source: "computed", compute: { op: "days_between", from: "when", to: "caseDate" } },
        { key: "monthly", header: "Monthly", type: "number", source: "computed", compute: { op: "per_period", amount: "amount", per: "per", to: "month" } },
        { key: "change", header: "Change", type: "text", source: "computed", compute: { op: "change_from_previous_version" } },
        { key: "note", header: "Note", type: "text", source: "followup" },
      ],
      merge: { by: ["name", "planDate"], policies: {} },
      version: { column: "planDate", compare: ["amount", "kind"] },
      filters: [
        { column: "name", op: "equals", value: "North", keepEmpty: false },
        { column: "kind", op: "one_of", value: ["a", "b"], keepEmpty: false },
        { column: "amount", op: "at_least", value: 10.5, keepEmpty: false },
        { column: "amount", op: "at_most", value: 20, keepEmpty: false },
        { column: "when", op: "in_window", window: { before: { days: 30 } }, keepEmpty: false },
        { column: "when", op: "in_window", window: { before: { years: 2 } }, keepEmpty: false },
        { column: "when", op: "in_window", window: { before: { calendarMonths: 6 } }, keepEmpty: false },
        { column: "when", op: "in_window", window: { before: { months: 3 } }, keepEmpty: false },
      ],
      totals: [
        { label: "Sum", column: "amount", op: "sum", where: null },
        { label: "Count", column: "amount", op: "count", where: { column: "kind", equals: "a" } },
        { label: "Average", column: "amount", op: "average", where: null },
        { label: "Month", column: "amount", op: "monthly_average_over_window", window: { before: { months: 3 } }, where: null },
      ],
    })).rules;
    expect(rules).toContain("Each document is a version, dated by Plan date. Changes in Amount and Kind are shown.");
    expect(rules).toContain("Only rows where Name is North.");
    expect(rules).toContain("Only rows where Kind is one of: a, b.");
    expect(rules).toContain("Only rows where Amount is at least 10.50.");
    expect(rules).toContain("Only rows where Amount is at most 20.00.");
    expect(rules).toContain("Only rows where When is in the 30 days before the as of date.");
    expect(rules).toContain("Only rows where When is in the 2 years before the as of date.");
    expect(rules).toContain("Only rows where When is in the 6 full calendar months before the month of the as of date.");
    expect(rules).toContain("In window is worked out: yes when When is in the 6 months before the as of date.");
    expect(rules).toContain("Big is worked out: yes when Amount is at least 10.");
    expect(rules).toContain("Picked is worked out: yes when Kind is one of: a, b.");
    expect(rules).toContain("Span is worked out: the days from When to As of date.");
    expect(rules).toContain("Monthly is worked out: Amount converted to a month using Per.");
    expect(rules).toContain("Change is worked out: what changed since the previous version.");
    expect(rules).toContain("Note is left blank for you to fill in.");
    expect(rules).toContain('Total "Sum": sum of Amount.');
    expect(rules).toContain('Total "Count": count of rows with Amount where Kind is "a".');
    expect(rules).toContain('Total "Average": average of Amount.');
    expect(rules).toContain('Total "Month": monthly average over the 3 months before the as of date of Amount.');
  });

  it("phrases a window", () => {
    expect(windowPhrase({ before: { months: 6 } }, "Filing date")).toBe("the 6 months before the filing date");
  });
});
