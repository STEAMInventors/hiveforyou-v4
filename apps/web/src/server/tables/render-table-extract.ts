import { modelColumn, type Column, type TableSpec } from "@hiveforyou/contracts";

export type TableExtractRenderInput = {
  readonly fileName: string;
  readonly documentId: string;
  readonly pageRange: string;
  readonly pageCount: number;
  readonly pages: readonly { readonly pageNumber: number; readonly text: string }[];
};

function columnForModel(column: Column): Record<string, unknown> {
  const shown = modelColumn(column);
  const row: Record<string, unknown> = {
    key: shown.key,
    header: shown.header,
    description: shown.description,
    type: shown.type,
    kind: shown.source,
    required: shown.required,
  };
  if (shown.options) row.options = shown.options;
  return row;
}

/** Fills the table-extract user template. Throws when a placeholder is left over. */
export function renderTableExtractUserMessage(template: string, spec: TableSpec, input: TableExtractRenderInput): string {
  const columns = spec.columns.filter((column) => column.source === "read" || column.source === "classify").map(columnForModel);
  const pages = input.pages.map((page) => `=== PAGE ${page.pageNumber} ===\n${page.text}`).join("\n\n");
  const filled = template
    .split("{{title}}").join(spec.title)
    .split("{{rowIs}}").join(spec.rowIs)
    .split("{{instructions}}").join(spec.instructions.trim() === "" ? "none" : spec.instructions)
    .split("{{columns}}").join(JSON.stringify(columns))
    .split("{{fileName}}").join(input.fileName)
    .split("{{documentId}}").join(input.documentId)
    .split("{{pageRange}}").join(input.pageRange)
    .split("{{pageCount}}").join(String(input.pageCount))
    .split("{{pages}}").join(pages);
  if (/\{\{[^}]+\}\}/.test(filled)) throw new Error("table_extract_template_placeholder_unfilled");
  return filled;
}
