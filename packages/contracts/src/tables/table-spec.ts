/**
 * `hive.table-spec/1`: a professional's description of one table.
 * The validator is strict (unknown keys are errors, every error is listed) and fills defaults
 * so two specs that mean the same thing compare equal. Digests use an in-file SHA-256 so this
 * module can ship on the contracts barrel, which middleware loads and which cannot import node:crypto.
 */

export const TABLE_SPEC_SCHEMA = "hive.table-spec/1" as const;
export const TABLE_ENGINE_VERSION = "table-engine/1" as const;
export const TABLE_PART_CHAR_CAP = 24_000;

export const TABLE_SHAPES = ["party", "transaction", "holding", "version_item", "measurement"] as const;
export type TableShape = (typeof TABLE_SHAPES)[number];

export const COLUMN_TYPES = ["text", "date", "money", "number", "integer", "percent", "option", "yesno"] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];

export const COLUMN_SOURCES = ["read", "classify", "computed", "document", "followup"] as const;
export type ColumnSource = (typeof COLUMN_SOURCES)[number];

export const DOCUMENT_FIELDS = ["fileName", "documentDate", "pages"] as const;
export type DocumentField = (typeof DOCUMENT_FIELDS)[number];

/** Period words a `per_period` option column may use. `day` is never converted. */
export const PERIODS = ["week", "two weeks", "half month", "month", "quarter", "year", "day"] as const;
export type Period = (typeof PERIODS)[number];

export const PERIODS_PER_YEAR: Record<Period, number | null> = {
  week: 52,
  "two weeks": 26,
  "half month": 24,
  month: 12,
  quarter: 4,
  year: 1,
  day: null,
};

const NUMERIC_TYPES = new Set<ColumnType>(["money", "number", "integer", "percent"]);
const ORDERED_TYPES = new Set<ColumnType>(["date", "money", "number", "integer", "percent"]);

export type Window =
  | { before: { months: number } }
  | { before: { days: number } }
  | { before: { years: number } }
  | { before: { calendarMonths: number } };

export type Compute =
  | { op: "per_period"; amount: string; per: string; to: "week" | "month" | "year" }
  | { op: "in_window"; date: string; window: Window }
  | { op: "at_least"; column: string; value: number }
  | { op: "is_one_of"; column: string; values: string[] }
  | { op: "days_between"; from: string; to: string }
  | { op: "change_from_previous_version" };

export type MergePolicy =
  | { policy: "conflict" }
  | { policy: "earliest" }
  | { policy: "latest" }
  | { policy: "latest_by"; by: string }
  | { policy: "join" }
  | { policy: "prefer_not"; value: string };

export type Column = {
  key: string;
  header: string;
  description: string;
  type: ColumnType;
  options?: string[];
  source: ColumnSource;
  required: boolean;
  document?: DocumentField;
  compute?: Compute;
};

export type Filter = {
  column: string;
  op: "equals" | "one_of" | "at_least" | "at_most" | "in_window";
  value?: string | number | string[];
  window?: Window;
  keepEmpty: boolean;
};

export type Total = {
  label: string;
  column: string;
  op: "sum" | "count" | "average" | "monthly_average_over_window";
  window?: Window;
  where: { column: string; equals: string } | null;
};

export type TableSpec = {
  schema: typeof TABLE_SPEC_SCHEMA;
  id: string;
  title: string;
  rowIs: string;
  instructions: string;
  shape: TableShape;
  caseDate: { label: string; required: boolean } | null;
  columns: Column[];
  merge: { by: string[]; policies: Record<string, MergePolicy> } | null;
  version: { column: string; compare: string[] } | null;
  filters: Filter[];
  sort: { column: string; direction: "asc" | "desc" }[];
  totals: Total[];
  pageBatch: number;
};

export type TableSpecValidation = { ok: true; value: TableSpec } | { ok: false; errors: string[] };

const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const KEY_RE = /^[a-z][a-zA-Z0-9]{0,39}$/;

const SPEC_KEYS = new Set([
  "schema", "id", "title", "rowIs", "instructions", "shape", "caseDate", "columns", "merge", "version",
  "filters", "sort", "totals", "pageBatch",
]);
const COLUMN_KEYS = new Set(["key", "header", "description", "type", "options", "source", "required", "document", "compute"]);
const WINDOW_BEFORE_KEYS = ["months", "days", "years", "calendarMonths"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pushUnknown(record: Record<string, unknown>, allowed: ReadonlySet<string>, path: string, errors: string[]): void {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) errors.push(`${path}.${key}: unknown key`);
  }
}

export function defaultPageBatch(shape: TableShape): number {
  return shape === "transaction" ? 3 : 8;
}

export function canonicalTableJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    const child = value[key];
    if (child !== undefined) out[key] = sortKeys(child);
  }
  return out;
}

export function sha256Hex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const bitLen = bytes.length * 8;
  const withOne = bytes.length + 1;
  const mod = withOne % 64;
  const padLen = mod <= 56 ? 56 - mod : 56 + 64 - mod;
  const total = bytes.length + 1 + padLen + 8;
  const buf = new Uint8Array(total);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(total - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(total - 4, bitLen >>> 0, false);

  const k = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let i = 0; i < buf.length; i += 64) {
    for (let t = 0; t < 16; t++) w[t] = view.getUint32(i + t * 4, false);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(w[t - 15]!, 7) ^ rotr(w[t - 15]!, 18) ^ (w[t - 15]! >>> 3);
      const s1 = rotr(w[t - 2]!, 17) ^ rotr(w[t - 2]!, 19) ^ (w[t - 2]! >>> 10);
      w[t] = (w[t - 16]! + s0 + w[t - 7]! + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let t = 0; t < 64; t++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + k[t]! + w[t]!) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0; d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((n) => n.toString(16).padStart(8, "0")).join("");
}

export function specDigest(spec: TableSpec): string {
  return `sha256:${sha256Hex(canonicalTableJson(spec))}`;
}

/** What the model is shown for one read or classify column. */
export function modelColumn(column: Column): {
  key: string;
  header: string;
  description: string;
  type: ColumnType;
  source: ColumnSource;
  required: boolean;
  options?: string[];
} {
  const base = {
    key: column.key,
    header: column.header,
    description: column.description,
    type: column.type,
    source: column.source,
    required: column.required,
  };
  if (column.type === "option" && column.options) return { ...base, options: column.options };
  if (column.type === "yesno" && column.source === "classify") return { ...base, options: ["yes", "no"] };
  return base;
}

export function extractionDigest(spec: TableSpec, promptDigest: string): string {
  const body = {
    schema: spec.schema,
    title: spec.title,
    rowIs: spec.rowIs,
    instructions: spec.instructions,
    pageBatch: spec.pageBatch,
    columns: spec.columns.filter((column) => column.source === "read" || column.source === "classify").map(modelColumn),
    promptDigest,
    engineVersion: TABLE_ENGINE_VERSION,
  };
  return `sha256:${sha256Hex(canonicalTableJson(body))}`;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function addCalendarMonths(iso: string, delta: number): string | null {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!parts) return null;
  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  const index = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(index / 12);
  const nextMonth = (((index % 12) + 12) % 12) + 1;
  const clamped = Math.min(day, daysInMonth(nextYear, nextMonth));
  return formatIso(nextYear, nextMonth, clamped);
}

export function addDays(iso: string, delta: number): string | null {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!parts) return null;
  const date = new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])));
  date.setUTCDate(date.getUTCDate() + delta);
  return formatIso(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function formatIso(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function windowBounds(caseDate: string, window: Window): { start: string; end: string } | null {
  const before = window.before;
  if ("days" in before) {
    const start = addDays(caseDate, -before.days);
    return start ? { start, end: caseDate } : null;
  }
  if ("calendarMonths" in before) {
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(caseDate);
    if (!parts) return null;
    const firstOfMonth = formatIso(Number(parts[1]), Number(parts[2]), 1);
    const end = addDays(firstOfMonth, -1);
    if (!end) return null;
    const endParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(end)!;
    const firstOfEnd = formatIso(Number(endParts[1]), Number(endParts[2]), 1);
    const start = addCalendarMonths(firstOfEnd, -(before.calendarMonths - 1));
    return start ? { start, end } : null;
  }
  const months = "years" in before ? before.years * 12 : before.months;
  const start = addCalendarMonths(caseDate, -months);
  return start ? { start, end: caseDate } : null;
}

export function dateInWindow(iso: string, caseDate: string, window: Window): boolean {
  const bounds = windowBounds(caseDate, window);
  if (!bounds) return false;
  return iso >= bounds.start && iso <= bounds.end;
}

export function monthsInWindow(window: Window): number | null {
  const before = window.before;
  if ("days" in before) return null;
  if ("calendarMonths" in before) return before.calendarMonths;
  if ("years" in before) return before.years * 12;
  return before.months;
}

/** Half away from zero. */
export function roundHalfAway(value: number, places: number): number {
  const factor = 10 ** places;
  const scaled = value * factor;
  const sign = scaled < 0 ? -1 : 1;
  const rounded = Math.floor(Math.abs(scaled) + 0.5);
  return (sign * rounded) / factor;
}

export function perPeriodValue(amount: number, per: string, to: "week" | "month" | "year"): number | "cannot_convert_period" {
  const from = PERIODS_PER_YEAR[per as Period];
  const dest = PERIODS_PER_YEAR[to];
  if (from == null || dest == null) return "cannot_convert_period";
  return roundHalfAway((amount * from) / dest, 2);
}

function lengthError(path: string, label: string, min: number, max: number, errors: string[]): void {
  errors.push(`${path}: ${label} must be ${min}..${max} characters`);
}

function parseWindow(raw: unknown, path: string, errors: string[]): Window | null {
  if (!isRecord(raw)) {
    errors.push(`${path}: window must be an object`);
    return null;
  }
  pushUnknown(raw, new Set(["before"]), path, errors);
  const before = raw.before;
  if (!isRecord(before)) {
    errors.push(`${path}.before: window needs one of months, days, years, calendarMonths`);
    return null;
  }
  pushUnknown(before, new Set(WINDOW_BEFORE_KEYS), `${path}.before`, errors);
  const present = WINDOW_BEFORE_KEYS.filter((key) => key in before);
  if (present.length !== 1) {
    errors.push(`${path}.before: window needs exactly one of months, days, years, calendarMonths`);
    return null;
  }
  const key = present[0]!;
  const n = before[key];
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 240) {
    errors.push(`${path}.before.${key}: n must be an integer 1..240`);
    return null;
  }
  if (key === "months") return { before: { months: n } };
  if (key === "days") return { before: { days: n } };
  if (key === "years") return { before: { years: n } };
  return { before: { calendarMonths: n } };
}

function parseCompute(raw: unknown, path: string, errors: string[]): Compute | null {
  if (!isRecord(raw)) {
    errors.push(`${path}: compute must be an object`);
    return null;
  }
  const op = raw.op;
  if (op === "per_period") {
    pushUnknown(raw, new Set(["op", "amount", "per", "to"]), path, errors);
    if (typeof raw.amount !== "string" || !KEY_RE.test(raw.amount)) errors.push(`${path}.amount: column key is invalid`);
    if (typeof raw.per !== "string" || !KEY_RE.test(raw.per)) errors.push(`${path}.per: column key is invalid`);
    if (raw.to !== "week" && raw.to !== "month" && raw.to !== "year") errors.push(`${path}.to: must be week, month, or year`);
    if (typeof raw.amount === "string" && typeof raw.per === "string" && (raw.to === "week" || raw.to === "month" || raw.to === "year")) {
      return { op, amount: raw.amount, per: raw.per, to: raw.to };
    }
    return null;
  }
  if (op === "in_window") {
    pushUnknown(raw, new Set(["op", "date", "window"]), path, errors);
    if (typeof raw.date !== "string" || !KEY_RE.test(raw.date)) errors.push(`${path}.date: column key is invalid`);
    const window = parseWindow(raw.window, `${path}.window`, errors);
    if (typeof raw.date === "string" && window) return { op, date: raw.date, window };
    return null;
  }
  if (op === "at_least") {
    pushUnknown(raw, new Set(["op", "column", "value"]), path, errors);
    if (typeof raw.column !== "string" || !KEY_RE.test(raw.column)) errors.push(`${path}.column: column key is invalid`);
    if (typeof raw.value !== "number" || !Number.isFinite(raw.value)) errors.push(`${path}.value: must be a number`);
    if (typeof raw.column === "string" && typeof raw.value === "number" && Number.isFinite(raw.value)) {
      return { op, column: raw.column, value: raw.value };
    }
    return null;
  }
  if (op === "is_one_of") {
    pushUnknown(raw, new Set(["op", "column", "values"]), path, errors);
    if (typeof raw.column !== "string" || !KEY_RE.test(raw.column)) errors.push(`${path}.column: column key is invalid`);
    if (!Array.isArray(raw.values) || raw.values.length < 1 || raw.values.length > 20 || raw.values.some((item) => typeof item !== "string")) {
      errors.push(`${path}.values: must be 1..20 strings`);
    } else if (typeof raw.column === "string") {
      return { op, column: raw.column, values: raw.values };
    }
    return null;
  }
  if (op === "days_between") {
    pushUnknown(raw, new Set(["op", "from", "to"]), path, errors);
    if (typeof raw.from !== "string" || !KEY_RE.test(raw.from)) errors.push(`${path}.from: column key is invalid`);
    if (raw.to !== "caseDate" && (typeof raw.to !== "string" || !KEY_RE.test(raw.to))) errors.push(`${path}.to: column key or caseDate`);
    if (typeof raw.from === "string" && (raw.to === "caseDate" || typeof raw.to === "string")) return { op, from: raw.from, to: raw.to };
    return null;
  }
  if (op === "change_from_previous_version") {
    pushUnknown(raw, new Set(["op"]), path, errors);
    return { op };
  }
  errors.push(`${path}.op: unknown compute`);
  return null;
}

function producedType(compute: Compute): ColumnType {
  switch (compute.op) {
    case "per_period":
      return "number";
    case "in_window":
    case "at_least":
    case "is_one_of":
      return "yesno";
    case "days_between":
      return "integer";
    case "change_from_previous_version":
      return "text";
  }
}

function parseColumn(raw: unknown, index: number, errors: string[]): Column | null {
  const path = `columns[${index}]`;
  if (!isRecord(raw)) {
    errors.push(`${path}: column must be an object`);
    return null;
  }
  pushUnknown(raw, COLUMN_KEYS, path, errors);
  const key = typeof raw.key === "string" && KEY_RE.test(raw.key) ? raw.key : "";
  if (!key) errors.push(`${path}.key: column key is invalid`);
  const named = key ? `columns.${key}` : path;
  if (typeof raw.header !== "string" || raw.header.length < 1 || raw.header.length > 80) lengthError(`${named}.header`, "header", 1, 80, errors);
  if (raw.description !== undefined && (typeof raw.description !== "string" || raw.description.length > 400)) {
    lengthError(`${named}.description`, "description", 0, 400, errors);
  }
  const type = COLUMN_TYPES.includes(raw.type as ColumnType) ? (raw.type as ColumnType) : null;
  if (!type) errors.push(`${named}.type: unknown column type`);
  const source = COLUMN_SOURCES.includes(raw.source as ColumnSource) ? (raw.source as ColumnSource) : null;
  if (!source) errors.push(`${named}.source: unknown column source`);
  if (raw.required !== undefined && typeof raw.required !== "boolean") errors.push(`${named}.required: must be boolean`);
  const required = raw.required === true;
  let options: string[] | undefined;
  if (type === "option") {
    if (!Array.isArray(raw.options) || raw.options.length < 2 || raw.options.length > 20) {
      errors.push(`${named}.options: option columns need 2..20 choices`);
    } else {
      const seen = new Set<string>();
      options = [];
      raw.options.forEach((item, optionIndex) => {
        if (typeof item !== "string" || item.length < 1 || item.length > 60) {
          errors.push(`${named}.options[${optionIndex}]: each option is 1..60 characters`);
        } else if (seen.has(item)) errors.push(`${named}.options: duplicate option ${item}`);
        else {
          seen.add(item);
          options!.push(item);
        }
      });
    }
  } else if ("options" in raw) errors.push(`${named}.options: options are only allowed when type is option`);

  let document: DocumentField | undefined;
  if (source === "document") {
    if (!DOCUMENT_FIELDS.includes(raw.document as DocumentField)) errors.push(`${named}.document: must be fileName, documentDate, or pages`);
    else document = raw.document as DocumentField;
  } else if ("document" in raw) errors.push(`${named}.document: document is only allowed when source is document`);

  let compute: Compute | undefined;
  if (source === "computed") {
    const parsed = parseCompute(raw.compute, `${named}.compute`, errors);
    if (parsed) compute = parsed;
  } else if ("compute" in raw) errors.push(`${named}.compute: compute is only allowed when source is computed`);

  if (source === "classify" && type && type !== "option" && type !== "yesno") {
    errors.push(`${named}.type: classify columns must be option or yesno`);
  }
  if (source === "followup" && type && type !== "text") errors.push(`${named}.type: followup columns must be text`);
  if (document === "fileName" || document === "pages") {
    if (type && type !== "text") errors.push(`${named}.type: ${document} columns must be text`);
  }
  if (document === "documentDate" && type && type !== "date") errors.push(`${named}.type: documentDate columns must be date`);
  if (required && source && source !== "read" && source !== "classify") {
    errors.push(`${named}.required: required is allowed only for read and classify`);
  }
  if (compute && type && producedType(compute) !== type) {
    errors.push(`${named}.type: ${compute.op} produces ${producedType(compute)}`);
  }
  if (!key || !type || !source || typeof raw.header !== "string" || raw.header.length < 1 || raw.header.length > 80) return null;
  if (type === "option" && (!options || options.length < 2)) return null;
  if (source === "document" && !document) return null;
  if (source === "computed" && !compute) return null;
  const column: Column = {
    key,
    header: raw.header,
    description: typeof raw.description === "string" ? raw.description : "",
    type,
    source,
    required,
  };
  if (options) column.options = options;
  if (document) column.document = document;
  if (compute) column.compute = compute;
  return column;
}

function columnByKey(columns: readonly Column[], key: string): Column | undefined {
  return columns.find((column) => column.key === key);
}

function checkRef(columns: readonly Column[], key: string, path: string, errors: string[], allowClassify: boolean): void {
  const column = columnByKey(columns, key);
  if (!column) {
    errors.push(`${path}: column ${key} does not exist`);
    return;
  }
  if (column.source === "computed") errors.push(`${path}: column ${key} is computed`);
  else if (column.source === "classify" && !allowClassify) errors.push(`${path}: column ${key} is classify`);
  else if (column.source === "followup") errors.push(`${path}: column ${key} is followup`);
}

function parsePolicy(raw: unknown, column: Column, path: string, errors: string[], columns: readonly Column[]): MergePolicy | null {
  if (!isRecord(raw)) {
    errors.push(`${path}: policy must be an object`);
    return null;
  }
  const policy = raw.policy;
  if (policy === "conflict") {
    pushUnknown(raw, new Set(["policy"]), path, errors);
    return { policy };
  }
  if (policy === "earliest" || policy === "latest") {
    pushUnknown(raw, new Set(["policy"]), path, errors);
    if (!ORDERED_TYPES.has(column.type)) errors.push(`${path}: ${policy} is only for date, money, number, integer, or percent`);
    return { policy };
  }
  if (policy === "latest_by") {
    pushUnknown(raw, new Set(["policy", "by"]), path, errors);
    if (typeof raw.by !== "string" || !KEY_RE.test(raw.by)) errors.push(`${path}.by: date column key is invalid`);
    else {
      const by = columnByKey(columns, raw.by);
      if (!by) errors.push(`${path}.by: column ${raw.by} does not exist`);
      else if (by.type !== "date") errors.push(`${path}.by: column ${raw.by} must be a date`);
      else return { policy, by: raw.by };
    }
    return null;
  }
  if (policy === "join") {
    pushUnknown(raw, new Set(["policy"]), path, errors);
    if (column.type !== "text") errors.push(`${path}: join is only for text`);
    return { policy };
  }
  if (policy === "prefer_not") {
    pushUnknown(raw, new Set(["policy", "value"]), path, errors);
    if (column.type !== "option") errors.push(`${path}: prefer_not is only for option`);
    if (typeof raw.value !== "string") errors.push(`${path}.value: must be a string`);
    else return { policy, value: raw.value };
    return null;
  }
  errors.push(`${path}.policy: unknown merge policy`);
  return null;
}

export function validateTableSpec(raw: unknown): TableSpecValidation {
  const errors: string[] = [];
  if (!isRecord(raw)) return { ok: false, errors: ["spec: must be an object"] };
  pushUnknown(raw, SPEC_KEYS, "spec", errors);
  if (raw.schema !== TABLE_SPEC_SCHEMA) errors.push("schema: must be hive.table-spec/1");
  if (typeof raw.id !== "string" || !ID_RE.test(raw.id)) errors.push("id: must match ^[a-z0-9][a-z0-9-]{0,63}$");
  if (typeof raw.title !== "string" || raw.title.length < 1 || raw.title.length > 120) lengthError("title", "title", 1, 120, errors);
  if (typeof raw.rowIs !== "string" || raw.rowIs.length < 1 || raw.rowIs.length > 300) lengthError("rowIs", "rowIs", 1, 300, errors);
  if (raw.instructions !== undefined && (typeof raw.instructions !== "string" || raw.instructions.length > 1500)) {
    lengthError("instructions", "instructions", 0, 1500, errors);
  }
  const shape = TABLE_SHAPES.includes(raw.shape as TableShape) ? (raw.shape as TableShape) : null;
  if (!shape) errors.push("shape: unknown shape");

  let caseDate: TableSpec["caseDate"] = null;
  if (raw.caseDate !== undefined && raw.caseDate !== null) {
    if (!isRecord(raw.caseDate)) errors.push("caseDate: must be an object or null");
    else {
      pushUnknown(raw.caseDate, new Set(["label", "required"]), "caseDate", errors);
      if (typeof raw.caseDate.label !== "string" || raw.caseDate.label.length < 1 || raw.caseDate.label.length > 80) {
        lengthError("caseDate.label", "label", 1, 80, errors);
      }
      if (typeof raw.caseDate.required !== "boolean") errors.push("caseDate.required: must be boolean");
      if (typeof raw.caseDate.label === "string" && raw.caseDate.label.length >= 1 && raw.caseDate.label.length <= 80 && typeof raw.caseDate.required === "boolean") {
        caseDate = { label: raw.caseDate.label, required: raw.caseDate.required };
      }
    }
  }

  const columns: Column[] = [];
  if (!Array.isArray(raw.columns) || raw.columns.length < 1 || raw.columns.length > 40) errors.push("columns: need 1..40 columns");
  else {
    const keys = new Set<string>();
    const headers = new Set<string>();
    raw.columns.forEach((item, index) => {
      const column = parseColumn(item, index, errors);
      if (!column) return;
      if (keys.has(column.key)) errors.push(`columns.${column.key}.key: duplicate column key`);
      keys.add(column.key);
      const headerKey = column.header.toLowerCase();
      if (headers.has(headerKey)) errors.push(`columns.${column.key}.header: duplicate header`);
      headers.add(headerKey);
      columns.push(column);
    });
  }

  const usesWindow: string[] = [];
  for (const column of columns) {
    const compute = column.compute;
    if (!compute) continue;
    const path = `columns.${column.key}.compute`;
    if (compute.op === "per_period") {
      checkRef(columns, compute.amount, `${path}.amount`, errors, false);
      checkRef(columns, compute.per, `${path}.per`, errors, false);
      const amount = columnByKey(columns, compute.amount);
      const per = columnByKey(columns, compute.per);
      if (amount && amount.type !== "money" && amount.type !== "number" && amount.type !== "integer") {
        errors.push(`${path}.amount: column ${compute.amount} must be money, number, or integer`);
      }
      if (per && per.type !== "option") errors.push(`${path}.per: column ${compute.per} must be option`);
      if (per?.options && per.options.some((option) => !PERIODS.includes(option as Period))) {
        errors.push(`${path}.per: column ${compute.per} options must all be periods`);
      }
    } else if (compute.op === "in_window") {
      checkRef(columns, compute.date, `${path}.date`, errors, false);
      const date = columnByKey(columns, compute.date);
      if (date && date.type !== "date") errors.push(`${path}.date: column ${compute.date} must be a date`);
      usesWindow.push(path);
    } else if (compute.op === "at_least") {
      checkRef(columns, compute.column, `${path}.column`, errors, true);
      const named = columnByKey(columns, compute.column);
      if (named && !NUMERIC_TYPES.has(named.type)) errors.push(`${path}.column: column ${compute.column} must be numeric`);
    } else if (compute.op === "is_one_of") {
      checkRef(columns, compute.column, `${path}.column`, errors, true);
      const named = columnByKey(columns, compute.column);
      if (named && named.type !== "option" && named.type !== "yesno") errors.push(`${path}.column: column ${compute.column} must be option or yesno`);
    } else if (compute.op === "days_between") {
      checkRef(columns, compute.from, `${path}.from`, errors, false);
      const from = columnByKey(columns, compute.from);
      if (from && from.type !== "date") errors.push(`${path}.from: column ${compute.from} must be a date`);
      if (compute.to !== "caseDate") {
        checkRef(columns, compute.to, `${path}.to`, errors, false);
        const to = columnByKey(columns, compute.to);
        if (to && to.type !== "date") errors.push(`${path}.to: column ${compute.to} must be a date`);
      }
    } else if (shape && shape !== "version_item") {
      errors.push(`${path}: change_from_previous_version is only allowed when shape is version_item`);
    }
  }

  let merge: TableSpec["merge"] = null;
  if (raw.merge !== undefined && raw.merge !== null) {
    if (!isRecord(raw.merge)) errors.push("merge: must be an object or null");
    else {
      pushUnknown(raw.merge, new Set(["by", "policies"]), "merge", errors);
      const by = Array.isArray(raw.merge.by) ? raw.merge.by.filter((item): item is string => typeof item === "string") : [];
      if (!Array.isArray(raw.merge.by) || raw.merge.by.length < 1 || raw.merge.by.length > 4 || by.length !== raw.merge.by.length) {
        errors.push("merge.by: need 1..4 column keys");
      }
      const byKeys: string[] = [];
      for (const key of by) {
        const column = columnByKey(columns, key);
        if (!column) errors.push(`merge.by: column ${key} does not exist`);
        else if (column.source !== "read" && column.source !== "classify" && column.source !== "document") {
          errors.push(`merge.by: column ${key} must be read, classify, or document`);
        } else byKeys.push(key);
      }
      const policies: Record<string, MergePolicy> = {};
      const given = isRecord(raw.merge.policies) ? raw.merge.policies : null;
      if (!given) errors.push("merge.policies: must be an object");
      else {
        for (const key of Object.keys(given)) {
          const column = columnByKey(columns, key);
          if (!column) errors.push(`merge.policies.${key}: column ${key} does not exist`);
          else if (byKeys.includes(key)) errors.push(`merge.policies.${key}: policies may not name a merge key`);
          else {
            const policy = parsePolicy(given[key], column, `merge.policies.${key}`, errors, columns);
            if (policy) policies[key] = policy;
          }
        }
        for (const column of columns) {
          if (byKeys.includes(column.key) || policies[column.key]) continue;
          // fileName and pages stay unset so the merge step can join them. A policy set here is kept.
          if (column.source === "document" && (column.document === "fileName" || column.document === "pages")) continue;
          policies[column.key] = { policy: "conflict" };
        }
      }
      if (byKeys.length === by.length && by.length >= 1 && by.length <= 4 && given) merge = { by: byKeys, policies };
    }
  }

  let version: TableSpec["version"] = null;
  if (raw.version !== undefined && raw.version !== null) {
    if (!isRecord(raw.version)) errors.push("version: must be an object or null");
    else {
      pushUnknown(raw.version, new Set(["column", "compare"]), "version", errors);
      const column = typeof raw.version.column === "string" ? columnByKey(columns, raw.version.column) : undefined;
      if (!column) errors.push("version.column: date column does not exist");
      else if (column.type !== "date") errors.push(`version.column: column ${column.key} must be a date`);
      const compare = Array.isArray(raw.version.compare) ? raw.version.compare : null;
      if (!compare || compare.length < 1 || compare.length > 8) errors.push("version.compare: need 1..8 column keys");
      else {
        compare.forEach((key, index) => {
          if (typeof key !== "string" || !columnByKey(columns, key)) errors.push(`version.compare[${index}]: column does not exist`);
        });
      }
      if (column && column.type === "date" && compare && compare.length >= 1 && compare.length <= 8 && compare.every((key) => typeof key === "string" && columnByKey(columns, key))) {
        version = { column: column.key, compare: compare as string[] };
      }
    }
  }
  if (shape === "version_item") {
    if (!version) errors.push("version: version_item requires version");
    if (!merge) errors.push("merge: version_item requires merge");
    else if (version && !merge.by.includes(version.column)) errors.push("version.column: version_item requires the version column in merge.by");
  } else if (version) errors.push("version: version is only allowed when shape is version_item");

  const filters: Filter[] = [];
  const filterSource = raw.filters === undefined ? [] : raw.filters;
  if (!Array.isArray(filterSource) || filterSource.length > 8) errors.push("filters: need 0..8 filters");
  else {
    filterSource.forEach((item, index) => {
      const path = `filters[${index}]`;
      if (!isRecord(item)) {
        errors.push(`${path}: filter must be an object`);
        return;
      }
      pushUnknown(item, new Set(["column", "op", "value", "window", "keepEmpty"]), path, errors);
      const column = typeof item.column === "string" ? columnByKey(columns, item.column) : undefined;
      if (!column) errors.push(`${path}.column: column does not exist`);
      const op = item.op;
      if (op !== "equals" && op !== "one_of" && op !== "at_least" && op !== "at_most" && op !== "in_window") {
        errors.push(`${path}.op: unknown filter`);
        return;
      }
      if (item.keepEmpty !== undefined && typeof item.keepEmpty !== "boolean") errors.push(`${path}.keepEmpty: must be boolean`);
      const keepEmpty = item.keepEmpty === undefined ? true : item.keepEmpty === true;
      if (op === "in_window") {
        if ("value" in item) errors.push(`${path}.value: in_window does not take a value`);
        const window = parseWindow(item.window, `${path}.window`, errors);
        if (column && column.type !== "date") errors.push(`${path}.column: in_window needs a date column`);
        if (window) usesWindow.push(path);
        if (column && window) filters.push({ column: column.key, op, window, keepEmpty });
        return;
      }
      if ("window" in item) errors.push(`${path}.window: window is only allowed for in_window`);
      if (op === "one_of") {
        if (!Array.isArray(item.value) || item.value.length < 1 || item.value.length > 20 || item.value.some((entry) => typeof entry !== "string")) {
          errors.push(`${path}.value: one_of needs 1..20 strings`);
        } else if (column) filters.push({ column: column.key, op, value: item.value, keepEmpty });
        return;
      }
      if (op === "at_least" || op === "at_most") {
        if (typeof item.value !== "number" || !Number.isFinite(item.value)) errors.push(`${path}.value: must be a number`);
        else if (column && !NUMERIC_TYPES.has(column.type)) errors.push(`${path}.column: ${op} needs a numeric column`);
        else if (column) filters.push({ column: column.key, op, value: item.value, keepEmpty });
        return;
      }
      if (typeof item.value !== "string" && typeof item.value !== "number") errors.push(`${path}.value: equals needs a string or number`);
      else if (column) filters.push({ column: column.key, op, value: item.value, keepEmpty });
    });
  }

  const sort: TableSpec["sort"] = [];
  const sortSource = raw.sort === undefined ? [] : raw.sort;
  if (!Array.isArray(sortSource) || sortSource.length > 3) errors.push("sort: need 0..3 sort keys");
  else {
    sortSource.forEach((item, index) => {
      const path = `sort[${index}]`;
      if (!isRecord(item)) {
        errors.push(`${path}: sort must be an object`);
        return;
      }
      pushUnknown(item, new Set(["column", "direction"]), path, errors);
      const column = typeof item.column === "string" ? columnByKey(columns, item.column) : undefined;
      if (!column) errors.push(`${path}.column: column does not exist`);
      if (item.direction !== "asc" && item.direction !== "desc") errors.push(`${path}.direction: must be asc or desc`);
      if (column && (item.direction === "asc" || item.direction === "desc")) sort.push({ column: column.key, direction: item.direction });
    });
  }

  const totals: Total[] = [];
  const totalSource = raw.totals === undefined ? [] : raw.totals;
  if (!Array.isArray(totalSource) || totalSource.length > 8) errors.push("totals: need 0..8 totals");
  else {
    totalSource.forEach((item, index) => {
      const path = `totals[${index}]`;
      if (!isRecord(item)) {
        errors.push(`${path}: total must be an object`);
        return;
      }
      pushUnknown(item, new Set(["label", "column", "op", "window", "where"]), path, errors);
      if (typeof item.label !== "string" || item.label.length < 1 || item.label.length > 80) lengthError(`${path}.label`, "label", 1, 80, errors);
      const column = typeof item.column === "string" ? columnByKey(columns, item.column) : undefined;
      if (!column) errors.push(`${path}.column: column does not exist`);
      else if (!NUMERIC_TYPES.has(column.type)) errors.push(`${path}.column: column ${column.key} must be money, number, integer, or percent`);
      const op = item.op;
      if (op !== "sum" && op !== "count" && op !== "average" && op !== "monthly_average_over_window") {
        errors.push(`${path}.op: unknown total`);
        return;
      }
      let where: Total["where"] = null;
      if (item.where !== undefined && item.where !== null) {
        if (!isRecord(item.where)) errors.push(`${path}.where: must be an object or null`);
        else {
          pushUnknown(item.where, new Set(["column", "equals"]), `${path}.where`, errors);
          const whereColumn = typeof item.where.column === "string" ? columnByKey(columns, item.where.column) : undefined;
          if (!whereColumn) errors.push(`${path}.where.column: column does not exist`);
          if (typeof item.where.equals !== "string") errors.push(`${path}.where.equals: must be a string`);
          if (whereColumn && typeof item.where.equals === "string") where = { column: whereColumn.key, equals: item.where.equals };
        }
      }
      let window: Window | undefined;
      if (op === "monthly_average_over_window") {
        window = parseWindow(item.window, `${path}.window`, errors) ?? undefined;
        if (window && "days" in window.before) errors.push(`${path}.window: days is not allowed for monthly_average_over_window`);
        const dateFilters = filters.filter((filter) => filter.op === "in_window");
        if (dateFilters.length === 0) errors.push(`${path}.window: monthly_average_over_window needs an in_window filter`);
        else if (window) {
          const same = dateFilters.filter((filter) => canonicalTableJson(filter.window) === canonicalTableJson(window));
          if (dateFilters.length > 1 && same.length !== 1) {
            errors.push(`${path}.window: monthly average needs one matching in_window filter`);
          }
        }
        usesWindow.push(path);
      } else if ("window" in item) errors.push(`${path}.window: window is only allowed for monthly_average_over_window`);
      if (column && NUMERIC_TYPES.has(column.type) && typeof item.label === "string" && item.label.length >= 1 && item.label.length <= 80) {
        const total: Total = { label: item.label, column: column.key, op, where };
        if (window && op === "monthly_average_over_window" && !("days" in window.before)) total.window = window;
        if (op !== "monthly_average_over_window" || total.window) totals.push(total);
      }
    });
  }

  if (usesWindow.length > 0 && !caseDate) errors.push("caseDate: a window needs caseDate");
  if (columns.some((column) => column.compute?.op === "days_between" && column.compute.to === "caseDate") && !caseDate) {
    errors.push("caseDate: days_between to caseDate needs caseDate");
  }

  let pageBatch = shape ? defaultPageBatch(shape) : 8;
  if (raw.pageBatch !== undefined && raw.pageBatch !== null) {
    if (typeof raw.pageBatch !== "number" || !Number.isInteger(raw.pageBatch) || raw.pageBatch < 1 || raw.pageBatch > 20) {
      errors.push("pageBatch: must be an integer 1..20 or null");
    } else pageBatch = raw.pageBatch;
  }

  if (errors.length > 0 || !shape || typeof raw.id !== "string" || typeof raw.title !== "string" || typeof raw.rowIs !== "string") {
    return { ok: false, errors };
  }
  const value: TableSpec = {
    schema: TABLE_SPEC_SCHEMA,
    id: raw.id,
    title: raw.title,
    rowIs: raw.rowIs,
    instructions: typeof raw.instructions === "string" ? raw.instructions : "",
    shape,
    caseDate,
    columns,
    merge,
    version: shape === "version_item" ? version : null,
    filters,
    sort,
    totals,
    pageBatch,
  };
  return { ok: true, value };
}
