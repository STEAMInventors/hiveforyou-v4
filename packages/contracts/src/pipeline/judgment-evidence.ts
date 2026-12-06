/**
 * Evidence attached to one judgment basis before the checker runs.
 * The checker sees the product's reference material, not only its label.
 */
import { formatMeasuredValue } from "./canonical-study-contracts";

export type JudgmentCalculationInput = {
  readonly role: string;
  readonly value: string;
  readonly factId?: string;
};

export type JudgmentEvidenceFact = {
  readonly id: string;
  readonly quote: string;
  readonly value: string;
};

export type JudgmentChainLink = { readonly factIds: readonly string[] } | { readonly missing: string } | { readonly unresolved: true };

export type JudgmentBasisEvidence =
  | {
      readonly id: string;
      readonly kind: "calculation";
      readonly label: string;
      readonly description: string;
      readonly op: string;
      readonly formula: string;
      readonly value: string;
      readonly unit: string;
      readonly inputs: readonly { readonly role: string; readonly value: string; readonly quote: string }[];
    }
  | {
      readonly id: string;
      readonly kind: "referenceTable";
      readonly label: string;
      readonly source: string;
      readonly rows: readonly (readonly string[])[];
    }
  | {
      readonly id: string;
      readonly kind: "check";
      readonly label: string;
      readonly verdict: string;
      readonly finding: string;
      readonly question?: string;
      readonly facts: readonly JudgmentEvidenceFact[];
    }
  | {
      readonly id: string;
      readonly kind: "chain";
      readonly label: string;
      readonly rows: readonly { readonly label: string; readonly links: readonly JudgmentChainLink[] }[];
    }
  | {
      readonly id: string;
      readonly kind: "note";
      readonly label: string;
      readonly text: string;
    }
  | {
      readonly id: string;
      readonly kind: "rankGroup";
      readonly label: string;
      readonly rank: number;
      readonly rankRule: string;
      readonly position: number;
      readonly checks: readonly { readonly id: string; readonly label: string; readonly verdict: string; readonly finding: string }[];
      readonly missingDocuments: readonly string[];
    };

const TABLE_ROW_CAP = 12;

export type JudgmentEvidenceInput = {
  readonly basisIds: readonly string[];
  readonly labels: readonly { readonly id: string; readonly kind: string; readonly label: string; readonly description: string }[];
  readonly calculations: readonly { readonly id: string; readonly value: string; readonly unit?: string; readonly inputs?: readonly JudgmentCalculationInput[] }[];
  readonly computed: readonly { readonly id: string; readonly op: string }[];
  readonly rules: readonly { readonly basis: readonly string[]; readonly compute: string }[];
  readonly tables: readonly { readonly id?: string; readonly name: string; readonly source?: string; readonly rows: readonly (readonly string[])[] }[];
  readonly checks: readonly { readonly id: string; readonly verdict: string; readonly factIds: readonly string[]; readonly note?: string; readonly question?: string }[];
  readonly chains: readonly { readonly id: string; readonly label: string; readonly links?: readonly string[] }[];
  readonly chainRows: readonly {
    readonly chainId: string;
    readonly rows: readonly { readonly label: string; readonly links: readonly ({ readonly factIds: readonly string[] } | { readonly missing: true } | { readonly unresolved: true })[] }[];
  }[];
  readonly notes: readonly { readonly id: string; readonly text: string }[];
  readonly facts: readonly { readonly id: string; readonly quote: string; readonly valueAsWritten: string }[];
  /** Ranked open issues. A rank-group basis is this row, including its checks. */
  readonly issues?: readonly {
    readonly id: string;
    readonly label: string;
    readonly rank: number;
    readonly checks: readonly { readonly id: string; readonly label: string; readonly verdict: string; readonly finding: string }[];
    readonly missingDocuments: readonly string[];
  }[];
  /** Text of the ranking note. The same rule applies to every issue in the menu. */
  readonly rankRule?: string;
};

function factOf(facts: ReadonlyMap<string, { quote: string; value: string }>, id: string): JudgmentEvidenceFact {
  const fact = facts.get(id);
  return { id, quote: fact?.quote ?? "", value: fact?.value ?? "" };
}

function chainLink(
  link: { readonly factIds: readonly string[] } | { readonly missing: true } | { readonly unresolved: true },
  label: string,
): JudgmentChainLink {
  if ("missing" in link && link.missing) return { missing: label };
  if ("unresolved" in link && link.unresolved) return { unresolved: true };
  return { factIds: "factIds" in link ? [...link.factIds] : [] };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The study date the checker should see. The canonical study date wins.
 * Otherwise a stored case-scope day count whose end is the study date, when that stored value is a date.
 */
export function judgmentStudyDate(input: {
  readonly studyDate?: string;
  readonly calculations: readonly { readonly id: string; readonly value: string; readonly inputs?: readonly { readonly role: string; readonly value: string }[] }[];
  readonly caseDayCounts: readonly { readonly id: string; readonly inputs: string }[];
}): string | undefined {
  const written = input.studyDate?.trim() ?? "";
  if (ISO_DATE.test(written)) return written;
  const defined = input.caseDayCounts.find((row) => /end\s*=\s*study date/i.test(row.inputs));
  if (!defined) return undefined;
  const stored = input.calculations.find((row) => row.id === defined.id);
  if (!stored) return undefined;
  const value = stored.value.trim();
  if (ISO_DATE.test(value)) return value;
  const end = stored.inputs?.find((item) => item.role === "end")?.value.trim() ?? "";
  return ISO_DATE.test(end) ? end : undefined;
}

/** Rows whose first cell is an input value of a calculation in this judgment. Otherwise the first 12. */
function tableRows(
  table: { readonly rows: readonly (readonly string[])[] },
  basisIds: readonly string[],
  calculations: ReadonlyMap<string, { readonly inputs?: readonly JudgmentCalculationInput[] }>,
): (readonly string[])[] {
  const keys = new Set<string>();
  for (const id of basisIds) {
    if (!id.startsWith("calculation:")) continue;
    for (const input of calculations.get(id)?.inputs ?? []) {
      if (input.role !== "row" && input.role !== "table") continue;
      if (table.rows.some((row) => row[0] === input.value)) keys.add(input.value);
    }
  }
  if (keys.size === 0) return table.rows.slice(0, TABLE_ROW_CAP);
  return table.rows.filter((row) => keys.has(row[0] ?? ""));
}

export function judgmentBasisEvidence(input: JudgmentEvidenceInput): JudgmentBasisEvidence[] {
  const labels = new Map(input.labels.map((row) => [row.id, row]));
  const calculations = new Map(input.calculations.map((row) => [row.id, row]));
  const computed = new Map(input.computed.map((row) => [row.id, row.op]));
  const tables = new Map(input.tables.flatMap((table) => (table.id ? [[table.id, table] as const] : [])));
  const tablesByName = new Map(input.tables.map((table) => [table.name.trim().toLowerCase(), table]));
  const checks = new Map(input.checks.map((row) => [row.id, row]));
  const chains = new Map(input.chains.map((row) => [row.id, row]));
  const chainRows = new Map(input.chainRows.map((row) => [row.chainId, row.rows]));
  const notes = new Map(input.notes.map((row) => [row.id, row.text]));
  const facts = new Map(input.facts.map((fact) => [fact.id, { quote: fact.quote, value: fact.valueAsWritten }]));
  const issues = input.issues ?? [];
  const issueById = new Map(issues.map((issue, index) => [issue.id, { issue, position: index + 1 }] as const));

  return input.basisIds.map((id): JudgmentBasisEvidence => {
    const defined = labels.get(id);
    const kind = defined?.kind ?? (id.startsWith("rankGroup:") ? "rankGroup" : id.startsWith("note:") ? "note" : id.startsWith("referenceTable:") ? "referenceTable" : id.startsWith("calculation:") ? "calculation" : id.startsWith("check:") ? "check" : id.startsWith("chain:") ? "chain" : "");
    if (kind === "rankGroup") {
      const found = issueById.get(id);
      return {
        id,
        kind: "rankGroup",
        label: found?.issue.label ?? defined?.label ?? id,
        rank: found?.issue.rank ?? 0,
        rankRule: input.rankRule ?? "",
        position: found?.position ?? 0,
        checks: found?.issue.checks ?? [],
        missingDocuments: found?.issue.missingDocuments ?? [],
      };
    }
    const label = defined?.label ?? id;
    const description = defined?.description ?? "";
    if (kind === "calculation") {
      const calculation = calculations.get(id);
      const op = computed.get(id) ?? "";
      const formula = input.rules.find((rule) => rule.basis.includes(id))?.compute ?? op;
      return {
        id,
        kind: "calculation",
        label,
        description,
        op,
        formula,
        value: formatMeasuredValue(calculation?.value ?? "", calculation?.unit),
        unit: calculation?.unit ?? "",
        inputs: (calculation?.inputs ?? []).map((item) => ({
          role: item.role,
          value: item.value,
          quote: item.factId ? facts.get(item.factId)?.quote ?? "" : "",
        })),
      };
    }
    if (kind === "referenceTable") {
      const table = tables.get(id) ?? tablesByName.get(label.trim().toLowerCase());
      return {
        id,
        kind: "referenceTable",
        label,
        source: table?.source ?? "",
        rows: table ? tableRows(table, input.basisIds, calculations) : [],
      };
    }
    if (kind === "check") {
      const check = checks.get(id);
      const question = check?.question?.trim() ?? "";
      return {
        id,
        kind: "check",
        label,
        verdict: check?.verdict ?? "",
        finding: check?.note ?? "",
        ...(question !== "" ? { question } : {}),
        facts: (check?.factIds ?? []).map((factId) => factOf(facts, factId)),
      };
    }
    if (kind === "chain") {
      const defined = chains.get(id);
      const linkLabels = defined?.links ?? [];
      return {
        id,
        kind: "chain",
        label: defined?.label ?? label,
        rows: (chainRows.get(id) ?? []).map((row) => ({
          label: row.label,
          links: row.links.map((link, index) => chainLink(link, linkLabels[index] ?? "")),
        })),
      };
    }
    return {
      id,
      kind: "note",
      label,
      text: notes.get(id) ?? description,
    };
  });
}
