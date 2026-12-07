import { validateTableSpec, type Column, type Compute, type TableSpec } from "./table-spec";

const KEY_MAX = 40;

/** A stable column key from a header. A trailing number keeps it unique. The key does not change when the header is renamed. */
export function columnKeyFromHeader(header: string, takenKeys: readonly string[]): string {
  const taken = new Set(takenKeys);
  const words = header.match(/[A-Za-z0-9]+/g) ?? [];
  let base = words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (index === 0) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join("");
  if (!/^[a-z]/.test(base)) base = `column${base}`;
  base = base.replace(/[^A-Za-z0-9]/g, "").slice(0, KEY_MAX);
  if (!/^[a-z]/.test(base)) base = "column";
  if (!taken.has(base)) return base;
  for (let n = 2; n < 10000; n += 1) {
    const suffix = String(n);
    const candidate = `${base.slice(0, KEY_MAX - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
  return "column";
}

function computeRefs(compute: Compute): string[] {
  if (compute.op === "per_period") return [compute.amount, compute.per];
  if (compute.op === "in_window") return [compute.date];
  if (compute.op === "at_least" || compute.op === "is_one_of") return [compute.column];
  if (compute.op === "days_between") return compute.to === "caseDate" ? [compute.from] : [compute.from, compute.to];
  return [];
}

/**
 * Drop a column and every rule that names it. The returned spec passes `validateTableSpec`.
 * `removedRules` counts filters, totals, sort keys, join keys, policies, version rules, and worked-out columns.
 */
export function removeColumn(spec: TableSpec, key: string): { spec: TableSpec; removedRules: number } {
  const drop = new Set<string>([key]);
  let guard = 0;
  while (guard++ < spec.columns.length + 2) {
    const size = drop.size;
    for (const column of spec.columns) {
      if (drop.has(column.key) || !column.compute) continue;
      if (computeRefs(column.compute).some((ref) => drop.has(ref))) drop.add(column.key);
    }
    if (spec.version && drop.has(spec.version.column)) {
      for (const column of spec.columns) {
        if (column.compute?.op === "change_from_previous_version") drop.add(column.key);
      }
    }
    if (drop.size === size) break;
  }

  let removedRules = 0;
  const count = () => {
    removedRules += 1;
  };

  const columns: Column[] = [];
  for (const column of spec.columns) {
    if (column.key === key) continue;
    if (drop.has(column.key)) {
      count();
      continue;
    }
    columns.push(column);
  }

  let merge = spec.merge;
  if (merge) {
    const removedBy = merge.by.filter((item) => drop.has(item));
    removedRules += removedBy.length;
    const by = merge.by.filter((item) => !drop.has(item));
    if (by.length === 0) merge = null;
    else {
      const policies: NonNullable<TableSpec["merge"]>["policies"] = {};
      for (const [policyKey, policy] of Object.entries(merge.policies)) {
        if (drop.has(policyKey) || ("by" in policy && drop.has(policy.by))) {
          if (policy.policy !== "conflict") count();
          continue;
        }
        policies[policyKey] = policy;
      }
      merge = { by, policies };
    }
  }

  let version = spec.version;
  if (version && drop.has(version.column)) {
    count();
    version = null;
  } else if (version) {
    const removedCompare = version.compare.filter((item) => drop.has(item));
    removedRules += removedCompare.length;
    const compare = version.compare.filter((item) => !drop.has(item));
    version = compare.length > 0 ? { column: version.column, compare } : null;
  }

  const filters = spec.filters.filter((filter) => {
    if (!drop.has(filter.column)) return true;
    count();
    return false;
  });
  const totals = spec.totals.filter((total) => {
    if (!drop.has(total.column) && !(total.where && drop.has(total.where.column))) return true;
    count();
    return false;
  });
  const sort = spec.sort.filter((item) => {
    if (!drop.has(item.column)) return true;
    count();
    return false;
  });

  let shape = spec.shape;
  if (shape === "version_item" && (!version || !merge || !merge.by.includes(version.column))) {
    shape = "party";
    version = null;
  }

  const raw: TableSpec = {
    ...spec,
    shape,
    columns,
    merge,
    version: shape === "version_item" ? version : null,
    filters,
    totals,
    sort,
  };
  const validated = validateTableSpec(raw);
  if (!validated.ok) {
    throw new Error(`removeColumn produced an invalid spec: ${validated.errors.join("; ")}`);
  }
  return { spec: validated.value, removedRules };
}
