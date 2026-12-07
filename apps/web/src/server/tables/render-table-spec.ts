import { canonicalTableJson, type TableSpec } from "@hiveforyou/contracts";

export type TableSpecDocumentLine = {
  readonly fileName: string;
  readonly pageCount: number;
};

const REQUEST_MAX = 2000;
const DOCUMENT_LINES = 60;

/** Fills the table-spec user template. Throws when a placeholder is left over. */
export function renderTableSpecUserMessage(
  template: string,
  input: {
    readonly request: string;
    readonly currentSpec: TableSpec | null;
    readonly documents: readonly TableSpecDocumentLine[];
  },
): string {
  const request = input.request.trim().slice(0, REQUEST_MAX);
  const currentSpec = input.currentSpec ? canonicalTableJson(input.currentSpec) : "none";
  let documents = "none";
  if (input.documents.length > 0) {
    const shown = input.documents.slice(0, DOCUMENT_LINES);
    const lines = shown.map((document) => `- ${document.fileName} (${document.pageCount} pages)`);
    const extra = input.documents.length - shown.length;
    if (extra > 0) lines.push(`- and ${extra} more`);
    documents = lines.join("\n");
  }
  const filled = template
    .split("{{request}}").join(request)
    .split("{{currentSpec}}").join(currentSpec)
    .split("{{documents}}").join(documents);
  if (/\{\{[^}]+\}\}/.test(filled)) throw new Error("table_spec_template_placeholder_unfilled");
  return filled;
}
