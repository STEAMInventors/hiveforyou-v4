/**
 * Scripted investigation turn.
 * The only inputs are the outbound study-agent request and the tool results already inside it.
 */

export type ScriptedToolCall = {
  id: string;
  name: string;
  arguments: string;
};

type EvidenceRow = {
  extractionFactId: string;
  documentId: string;
  page: number;
  attribute?: string;
  subject?: string;
  category?: string;
};

type CatalogField = {
  entityId: string;
  fieldId: string;
  valueType: string;
};

const AUDIENCES = new Set(["customer", "professional", "all"]);

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function userText(outboundRequest: string): string {
  try {
    const parsed = JSON.parse(outboundRequest) as {
      messages?: { content?: string | null }[];
      request?: { messages?: { content?: string | null }[] };
    };
    const messages = parsed.messages ?? parsed.request?.messages ?? [];
    const text = messages.map((item) => item.content ?? "").join("\n");
    return text.length > 0 ? text : outboundRequest;
  } catch {
    return outboundRequest;
  }
}

function walk(value: unknown, visit: (item: Record<string, unknown>) => void): void {
  if (Array.isArray(value)) {
    for (const item of value) walk(item, visit);
    return;
  }
  if (!isObject(value)) return;
  visit(value);
  for (const child of Object.values(value)) walk(child, visit);
}

function fenced(text: string): unknown[] {
  const found: unknown[] = [];
  for (const match of text.matchAll(/<<<UNTRUSTED_DATA>>>\n([\s\S]*?)\n<<<END UNTRUSTED_DATA>>>/g)) {
    try {
      found.push(JSON.parse(match[1] ?? ""));
    } catch {
      // A broken fence is not a tool result.
    }
  }
  return found;
}

function lineObjects(text: string): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (isObject(parsed)) rows.push(parsed);
    } catch {
      // Instruction lines are not tool results.
    }
  }
  return rows;
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

function evidenceOf(item: Record<string, unknown>): EvidenceRow | null {
  const extractionFactId = textOf(item.extractionFactId);
  const documentId = textOf(item.documentId);
  const page = item.page;
  if (!extractionFactId || !documentId || typeof page !== "number" || !Number.isInteger(page)) return null;
  return {
    extractionFactId,
    documentId,
    page,
    attribute: textOf(item.attribute),
    subject: textOf(item.subject),
    category: textOf(item.category),
  };
}

function fieldOf(item: Record<string, unknown>): CatalogField | null {
  const entityId = textOf(item.entityId);
  const fieldId = textOf(item.fieldId);
  const valueType = textOf(item.valueType);
  if (!entityId || !fieldId || !valueType) return null;
  return { entityId, fieldId, valueType };
}

function collect(text: string): { evidence: EvidenceRow[]; fields: CatalogField[]; audiences: Map<string, string> } {
  const evidence: EvidenceRow[] = [];
  const fields: CatalogField[] = [];
  const audiences = new Map<string, string>();
  const seenFacts = new Set<string>();
  const seenFields = new Set<string>();
  const visit = (item: Record<string, unknown>) => {
    const row = evidenceOf(item);
    if (row && !seenFacts.has(row.documentId + "\0" + row.extractionFactId)) {
      seenFacts.add(row.documentId + "\0" + row.extractionFactId);
      evidence.push(row);
    }
    const field = fieldOf(item);
    if (field && !seenFields.has(field.entityId + "\0" + field.fieldId)) {
      seenFields.add(field.entityId + "\0" + field.fieldId);
      fields.push(field);
    }
    const questionId = textOf(item.definitionId);
    const detail = isObject(item.detail) ? item.detail : item;
    const audience = textOf(detail.audience);
    if (questionId && audience && AUDIENCES.has(audience)) audiences.set(questionId, audience);
  };
  for (const payload of fenced(text)) walk(payload, visit);
  for (const item of lineObjects(text)) visit(item);
  return { evidence, fields, audiences };
}

function tokens(value: string): string[] {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3);
}

function chooseField(row: EvidenceRow, fields: readonly CatalogField[], used: ReadonlySet<string>): CatalogField | null {
  const wanted = new Set(tokens([row.attribute, row.subject, row.category].filter((item): item is string => !!item).join(" ")));
  let best: CatalogField | null = null;
  let bestScore = 0;
  for (const field of fields) {
    if (used.has(field.entityId + "\0" + field.fieldId)) continue;
    const score = tokens(field.fieldId).filter((token) => wanted.has(token)).length;
    if (score > bestScore || (score > 0 && score === bestScore && best !== null && field.fieldId.localeCompare(best.fieldId) < 0)) {
      best = field;
      bestScore = score;
    }
  }
  return best;
}

function questionsOf(text: string): string[] {
  const match = /^QUESTIONS (.+)$/m.exec(text);
  if (!match?.[1]) return [];
  return match[1].trim().split(/\s+/).filter((id) => id.length > 0 && !id.startsWith("+"));
}

function searched(text: string): boolean {
  return text.includes("\"kind\":\"search\"") || text.includes("\"kind\":\"pages\"") || text.includes("\nDISCOVERED\n");
}

function roleOf(outboundRequest: string): string | null {
  if (outboundRequest.includes("\"SUPPORTING\"")) return "SUPPORTING";
  if (outboundRequest.includes("\"REFERENCE\"")) return "REFERENCE";
  return null;
}

function audienceOf(outboundRequest: string, known: string | undefined): string | null {
  if (known && AUDIENCES.has(known)) return known;
  if (outboundRequest.includes("\"customer\"")) return "customer";
  if (outboundRequest.includes("\"professional\"")) return "professional";
  if (outboundRequest.includes("\"all\"")) return "all";
  return null;
}

/** Tool calls for one withheld turn. Arguments come from the request text. */
export function scriptWithheldInvestigationTurn(outboundRequest: string): ScriptedToolCall[] {
  const text = userText(outboundRequest);
  const { evidence, fields, audiences } = collect(text);
  if (!searched(text)) {
    const query = evidence.flatMap((row) => [row.attribute, row.subject, row.category, row.extractionFactId]).find((value) => value && value.length >= 2);
    if (!query) return [];
    return [{ id: "search-1", name: "search_case", arguments: JSON.stringify({ query }) }];
  }
  const calls: ScriptedToolCall[] = [];
  const used = new Set<string>();
  const roles = new Set<string>();
  const factIds: string[] = [];
  const role = roleOf(outboundRequest);
  for (const row of evidence) {
    const field = chooseField(row, fields, used);
    if (!field) continue;
    used.add(field.entityId + "\0" + field.fieldId);
    factIds.push(row.extractionFactId);
    calls.push({
      id: "field-" + String(calls.length + 1),
      name: "propose_field",
      arguments: JSON.stringify({
        documentId: row.documentId,
        extractionFactId: row.extractionFactId,
        entityId: field.entityId,
        instanceId: field.entityId.split(":").pop() || "instance",
        fieldId: field.fieldId,
        valueType: field.valueType,
      }),
    });
    if (role && !roles.has(row.documentId)) {
      roles.add(row.documentId);
      calls.push({
        id: "role-" + String(roles.size),
        name: "propose_document_role",
        arguments: JSON.stringify({
          documentId: row.documentId,
          role,
          page: row.page,
          extractionFactId: row.extractionFactId,
        }),
      });
    }
  }
  const accepted = factIds.slice(0, 8);
  questionsOf(text).forEach((questionId, index) => {
    const audience = audienceOf(outboundRequest, audiences.get(questionId));
    if (!audience || accepted.length === 0) return;
    calls.push({
      id: "answer-" + String(index + 1),
      name: "propose_answer",
      arguments: JSON.stringify({ questionId, audience, factIds: accepted }),
    });
  });
  if (text.includes("last open window") && calls.length > 0) {
    calls.push({ id: "finish-1", name: "finish_investigation", arguments: JSON.stringify({ ready: true }) });
  }
  return calls;
}
