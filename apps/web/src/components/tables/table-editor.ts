import {
  columnKeyFromHeader,
  describeTableSpec,
  removeColumn,
  type Column,
  type ColumnSource,
  type ColumnType,
  type TableRuleAction,
  type TableSpec,
} from "@hiveforyou/contracts";

export const KIND_LABEL: Record<ColumnSource, string> = {
  read: "Read from the documents",
  classify: "Hive picks one",
  computed: "Worked out",
  document: "From the document",
  followup: "Left blank for you",
};

export const TYPE_LABEL: Record<ColumnType, string> = {
  text: "Text",
  date: "Date",
  money: "Amount",
  number: "Number",
  integer: "Whole number",
  percent: "Percent",
  option: "Choice",
  yesno: "Yes or no",
};

export const EDITABLE_KINDS: readonly ColumnSource[] = ["read", "classify", "followup"];

export function mapSpecErrors(errors: readonly string[], spec: TableSpec): string[] {
  const columns = [...spec.columns].sort((left, right) => right.key.length - left.key.length);
  return errors.map((error) => {
    let text = error;
    for (const column of columns) {
      text = text.replace(new RegExp(`\\b${column.key}\\b`, "g"), column.header);
    }
    return text;
  });
}

export function addColumn(spec: TableSpec): TableSpec {
  const key = columnKeyFromHeader("New column", spec.columns.map((column) => column.key));
  return {
    ...spec,
    columns: [...spec.columns, { key, header: "New column", description: "", type: "text", source: "read", required: false }],
  };
}

export function moveColumn(spec: TableSpec, index: number, direction: -1 | 1): TableSpec {
  const next = index + direction;
  if (next < 0 || next >= spec.columns.length) return spec;
  const columns = spec.columns.slice();
  const [item] = columns.splice(index, 1);
  if (!item) return spec;
  columns.splice(next, 0, item);
  return { ...spec, columns };
}

export function setColumnSource(spec: TableSpec, key: string, source: ColumnSource): TableSpec {
  return {
    ...spec,
    columns: spec.columns.map((column) => {
      if (column.key !== key) return column;
      if (source === "followup") {
        return { key: column.key, header: column.header, description: column.description, type: "text", source, required: false };
      }
      if (source === "classify") {
        const type: ColumnType = column.type === "yesno" ? "yesno" : "option";
        const options = type === "option" ? choices(column) : undefined;
        return {
          key: column.key,
          header: column.header,
          description: column.description,
          type,
          source,
          required: column.required,
          ...(options ? { options } : {}),
        };
      }
      const options = column.type === "option" ? choices(column) : undefined;
      return {
        key: column.key,
        header: column.header,
        description: column.description,
        type: column.type,
        source: "read",
        required: column.required,
        ...(options ? { options } : {}),
      };
    }),
  };
}

export function setColumnType(spec: TableSpec, key: string, type: ColumnType): TableSpec {
  return {
    ...spec,
    columns: spec.columns.map((column) => {
      if (column.key !== key) return column;
      if (column.source === "computed" || column.source === "document" || column.source === "followup") return column;
      if (column.source === "classify" && type !== "option" && type !== "yesno") return column;
      const options = type === "option" ? choices(column) : undefined;
      const next: Column = {
        key: column.key,
        header: column.header,
        description: column.description,
        type,
        source: column.source,
        required: column.required,
      };
      if (options) next.options = options;
      return next;
    }),
  };
}

export function patchColumn(
  spec: TableSpec,
  key: string,
  patch: Partial<Pick<Column, "header" | "description" | "required" | "options">>,
): TableSpec {
  return {
    ...spec,
    columns: spec.columns.map((column) => (column.key === key ? { ...column, ...patch } : column)),
  };
}

export function dropColumn(spec: TableSpec, key: string): { spec: TableSpec; removedRules: number } | { error: string } {
  if (!spec.columns.some((column) => column.key === key)) return { error: "That column is not in the table." };
  if (spec.columns.length <= 1) return { error: "A table needs at least one column." };
  try {
    return removeColumn(spec, key);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "That column could not be removed." };
  }
}

export function dropRule(spec: TableSpec, action: Exclude<TableRuleAction, null>): { spec: TableSpec; error?: string } {
  if (action.kind === "filter") {
    return { spec: { ...spec, filters: spec.filters.filter((_, index) => index !== action.index) } };
  }
  if (action.kind === "total") {
    return { spec: { ...spec, totals: spec.totals.filter((_, index) => index !== action.index) } };
  }
  if (action.kind === "policy" && spec.merge) {
    return {
      spec: {
        ...spec,
        merge: { ...spec.merge, policies: { ...spec.merge.policies, [action.columnKey]: { policy: "conflict" } } },
      },
    };
  }
  if (action.kind === "computed") {
    const removed = dropColumn(spec, action.columnKey);
    if ("error" in removed) return { spec, error: removed.error };
    return { spec: removed.spec };
  }
  return { spec };
}

export function columnRule(spec: TableSpec, key: string): string | null {
  const described = describeTableSpec(spec);
  const index = described.actions.findIndex((action) => action?.kind === "computed" && action.columnKey === key);
  return index >= 0 ? (described.rules[index] ?? null) : null;
}

export function parseOptions(text: string): string[] {
  return text.split(",").map((item) => item.trim()).filter((item) => item.length > 0);
}

function choices(column: Column): string[] {
  return column.options && column.options.length >= 2 ? column.options : ["Yes", "No"];
}
