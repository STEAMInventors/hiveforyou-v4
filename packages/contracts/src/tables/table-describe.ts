import { roundHalfAway, type Column, type ColumnType, type TableSpec, type Window } from "./table-spec";

/**
 * Plain-words rules for a table spec. Headers only, never column keys.
 * Order: case date, what a row is, join, policies, disagreement, versions,
 * filters, worked-out columns, blank columns, totals.
 */
export type TableRuleAction =
  | { kind: "filter"; index: number }
  | { kind: "total"; index: number }
  | { kind: "policy"; columnKey: string }
  | { kind: "computed"; columnKey: string }
  | null;

export function describeTableSpec(spec: TableSpec): { rules: string[]; actions: TableRuleAction[] } {
  const header = new Map(spec.columns.map((column) => [column.key, column.header]));
  const name = (key: string) => header.get(key) ?? key;
  const label = spec.caseDate?.label?.trim() || "date";
  const items: { text: string; action: TableRuleAction }[] = [];
  const push = (text: string, action: TableRuleAction = null) => items.push({ text, action });

  if (spec.caseDate) push(`This table needs the ${label.toLowerCase()}.`);

  const rest = spec.rowIs.replace(/^one\s+/i, "").replace(/\.$/, "");
  push(`Each row is one ${rest}.`);

  if (spec.merge && spec.merge.by.length > 0) {
    const names = spec.merge.by.map(name);
    const joined =
      names.length === 1
        ? `Rows from different documents are joined when ${names[0]} matches.`
        : `Rows from different documents are joined when ${listAnd(names)} match.`;
    const empty =
      spec.shape === "transaction" ? ` Rows with an empty ${names[names.length - 1]} are never joined.` : "";
    push(`${joined}${empty}`);

    for (const column of spec.columns) {
      const policy = spec.merge.policies[column.key] ?? (
        column.source === "document" && (column.document === "fileName" || column.document === "pages")
          ? { policy: "join" as const }
          : undefined
      );
      if (!policy || policy.policy === "conflict") continue;
      if (policy.policy === "earliest") push(`If the documents give different ${column.header}, the earliest is used.`, { kind: "policy", columnKey: column.key });
      else if (policy.policy === "latest") push(`If the documents give different ${column.header}, the latest is used.`, { kind: "policy", columnKey: column.key });
      else if (policy.policy === "latest_by") {
        push(`If the documents give different ${column.header}, the one with the latest ${name(policy.by)} is used.`, { kind: "policy", columnKey: column.key });
      } else if (policy.policy === "join") push(`Different ${column.header} values are all kept.`, { kind: "policy", columnKey: column.key });
      else push(`${column.header}: "${policy.value}" is used only when nothing else is found.`, { kind: "policy", columnKey: column.key });
    }
    push("When the documents disagree on anything else, both values are shown so you can choose.");
  }

  if (spec.version) {
    const compared = spec.version.compare.map(name);
    push(`Each document is a version, dated by ${name(spec.version.column)}. Changes in ${listAnd(compared)} are shown.`);
  }

  spec.filters.forEach((filter, index) => {
    const column = spec.columns.find((item) => item.key === filter.column);
    const h = name(filter.column);
    if (filter.op === "equals") push(`Only rows where ${h} is ${filter.value}.`, { kind: "filter", index });
    else if (filter.op === "one_of") {
      const values = Array.isArray(filter.value) ? filter.value.join(", ") : String(filter.value ?? "");
      push(`Only rows where ${h} is one of: ${values}.`, { kind: "filter", index });
    } else if (filter.op === "at_least" || filter.op === "at_most") {
      const word = filter.op === "at_least" ? "at least" : "at most";
      const shown = column && typeof filter.value === "number" ? formatColumnValue(column.type, filter.value) : String(filter.value ?? "");
      push(`Only rows where ${h} is ${word} ${shown}.`, { kind: "filter", index });
    } else if (filter.window) {
      push(`Only rows where ${h} is in ${windowPhrase(filter.window, label)}.`, { kind: "filter", index });
    }
  });

  for (const column of spec.columns) {
    if (column.source !== "computed" || !column.compute) continue;
    push(`${column.header} is worked out: ${computeRule(column, name, label)}.`, { kind: "computed", columnKey: column.key });
  }
  for (const column of spec.columns) {
    if (column.source === "followup") push(`${column.header} is left blank for you to fill in.`);
  }

  spec.totals.forEach((total, index) => {
    const h = name(total.column);
    let op: string;
    if (total.op === "sum") op = "sum of";
    else if (total.op === "count") op = "count of rows with";
    else if (total.op === "average") op = "average of";
    else op = `monthly average over ${total.window ? windowPhrase(total.window, label) : "the window"} of`;
    const where = total.where ? ` where ${name(total.where.column)} is "${total.where.equals}"` : "";
    push(`Total "${total.label}": ${op} ${h}${where}.`, { kind: "total", index });
  });

  return { rules: items.map((item) => item.text), actions: items.map((item) => item.action) };
}

export function formatSpecNumber(type: ColumnType, value: number): string {
  return formatColumnValue(type, value);
}

function listAnd(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** The window phrase shared by filters, computed columns, and totals. */
export function windowPhrase(window: Window, label: string): string {
  const lower = label.toLowerCase();
  const before = window.before;
  if ("calendarMonths" in before) return `the ${before.calendarMonths} full calendar months before the month of the ${lower}`;
  if ("months" in before) return `the ${before.months} months before the ${lower}`;
  if ("days" in before) return `the ${before.days} days before the ${lower}`;
  return `the ${before.years} years before the ${lower}`;
}

function formatColumnValue(type: ColumnType, value: number): string {
  if (type === "money" || type === "percent") {
    const negative = value < 0;
    const cents = roundHalfAway(Math.abs(value) * 100, 0);
    const whole = Math.trunc(cents / 100);
    const frac = Math.trunc(cents % 100);
    return `${negative ? "-" : ""}${whole}.${String(frac).padStart(2, "0")}`;
  }
  if (type === "integer") return String(Math.trunc(value));
  if (Number.isInteger(value)) return String(value);
  return String(value);
}

function computeRule(column: Column, name: (key: string) => string, label: string): string {
  const compute = column.compute;
  if (!compute) return "";
  if (compute.op === "per_period") return `${name(compute.amount)} converted to a ${compute.to} using ${name(compute.per)}`;
  if (compute.op === "in_window") return `yes when ${name(compute.date)} is in ${windowPhrase(compute.window, label)}`;
  if (compute.op === "at_least") return `yes when ${name(compute.column)} is at least ${compute.value}`;
  if (compute.op === "is_one_of") return `yes when ${name(compute.column)} is one of: ${compute.values.join(", ")}`;
  if (compute.op === "days_between") {
    const to = compute.to === "caseDate" ? label : name(compute.to);
    return `the days from ${name(compute.from)} to ${to}`;
  }
  return "what changed since the previous version";
}
