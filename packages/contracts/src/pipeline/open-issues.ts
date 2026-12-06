/**
 * Ranked open issues and request signals declared by a pack.
 * The writer receives the result. It does not decide the order.
 */
import type { CanonicalStudy } from "./canonical-study-contracts";
import type { Pack, PackRanking, PackSignal } from "./pack-contracts";

export type OpenIssueCheck = {
  readonly id: string;
  readonly label: string;
  readonly verdict: string;
  readonly finding: string;
};

export type OpenIssue = {
  readonly id: string;
  readonly label: string;
  readonly rank: number;
  readonly checks: readonly OpenIssueCheck[];
  readonly missingDocuments: readonly string[];
};

export type RequestSignal = {
  readonly id: string;
  readonly label: string;
};

function straight(text: string): string {
  return text.replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
}

function containsWhole(text: string, phrase: string): boolean {
  const needle = straight(phrase).trim();
  if (needle === "") return false;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, "iu").test(straight(text));
}

function ungroupedId(checkId: string): string {
  const bare = checkId.startsWith("check:") ? checkId.slice("check:".length) : checkId;
  return `rankGroup:check-${bare}`;
}

/** Check ids a missing requestable document would settle, in gap order. */
export function requestableSettledCheckIds(study: CanonicalStudy): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const gap of study.gaps) {
    if (gap.kind !== "REQUESTABLE_DOCUMENT") continue;
    for (const id of gap.settlesCheckIds ?? []) {
      if (seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

/**
 * Signals whose words appear in the trimmed request, and whose check, when declared,
 * is not one of the excluded verdicts. A missing check means the signal is absent.
 */
export function presentRequestSignals(
  intent: string,
  checklist: readonly { readonly checkId: string; readonly verdict: string }[],
  signals: readonly PackSignal[],
): RequestSignal[] {
  const text = straight(intent).trim();
  const verdicts = new Map(checklist.map((row) => [row.checkId, row.verdict]));
  const present: RequestSignal[] = [];
  for (const signal of signals) {
    if (!signal.words.some((word) => containsWhole(text, word))) continue;
    if (signal.when) {
      const verdict = verdicts.get(signal.when.check);
      if (verdict == null) continue;
      if (signal.when.verdictNot.includes(verdict)) continue;
    }
    present.push({ id: signal.id, label: signal.label });
  }
  return present;
}

type Candidate = {
  readonly rank: number;
  readonly ungrouped: boolean;
  readonly position: number;
  readonly item: OpenIssue;
};

function checklistById(study: CanonicalStudy): Map<string, { verdict: string; finding: string }> {
  const map = new Map<string, { verdict: string; finding: string }>();
  for (const row of study.checklist ?? []) {
    if (!map.has(row.checkId)) map.set(row.checkId, { verdict: row.verdict, finding: row.note ?? "" });
  }
  return map;
}

function missingTitles(study: CanonicalStudy, checkIds: readonly string[]): string[] {
  const wanted = new Set(checkIds);
  const titles: string[] = [];
  const seen = new Set<string>();
  for (const gap of study.gaps) {
    if (gap.kind !== "REQUESTABLE_DOCUMENT") continue;
    if (!(gap.settlesCheckIds ?? []).some((id) => wanted.has(id))) continue;
    const title = gap.title.trim();
    if (title === "" || seen.has(title)) continue;
    seen.add(title);
    titles.push(title);
  }
  return titles;
}

/**
 * Open issues in rank order, then pack order. An open check outside every group
 * becomes its own item at the ranking's default rank, after groups of that rank.
 */
export function buildOpenIssues(study: CanonicalStudy, pack: Pack): OpenIssue[] {
  const rankings = pack.rankings ?? [];
  const ranking = rankings[0];
  if (!ranking) return [];
  const checklist = checklistById(study);
  const labels = new Map(pack.checks.map((check) => [check.id, check.check]));
  const grouped = new Set<string>();
  const groups: { ranking: PackRanking; group: PackRanking["groups"][number]; position: number }[] = [];
  let position = 0;
  for (const item of rankings) {
    for (const group of item.groups) {
      for (const checkId of group.checks) grouped.add(checkId);
      groups.push({ ranking: item, group, position });
      position += 1;
    }
  }
  const openChecks = (rankingFor: PackRanking, checkIds: readonly string[]): OpenIssueCheck[] => {
    const open = new Set(rankingFor.openVerdicts);
    const checks: OpenIssueCheck[] = [];
    for (const id of checkIds) {
      const row = checklist.get(id);
      if (!row || !open.has(row.verdict)) continue;
      checks.push({ id, label: labels.get(id) ?? id, verdict: row.verdict, finding: row.finding });
    }
    return checks;
  };
  const candidates: Candidate[] = [];
  for (const entry of groups) {
    const checks = openChecks(entry.ranking, entry.group.checks);
    if (checks.length === 0) continue;
    candidates.push({
      rank: entry.group.rank,
      ungrouped: false,
      position: entry.position,
      item: {
        id: entry.group.id,
        label: entry.group.label,
        rank: entry.group.rank,
        checks,
        missingDocuments: missingTitles(study, checks.map((check) => check.id)),
      },
    });
  }
  const open = new Set(ranking.openVerdicts);
  pack.checks.forEach((check, index) => {
    if (grouped.has(check.id)) return;
    const row = checklist.get(check.id);
    if (!row || !open.has(row.verdict)) return;
    const checks = [{ id: check.id, label: check.check, verdict: row.verdict, finding: row.finding }];
    candidates.push({
      rank: ranking.defaultRank,
      ungrouped: true,
      position: index,
      item: {
        id: ungroupedId(check.id),
        label: check.check,
        rank: ranking.defaultRank,
        checks,
        missingDocuments: missingTitles(study, [check.id]),
      },
    });
  });
  candidates.sort((left, right) => {
    if (left.rank !== right.rank) return left.rank - right.rank;
    if (left.ungrouped !== right.ungrouped) return left.ungrouped ? 1 : -1;
    return left.position - right.position;
  });
  return candidates.map((candidate) => candidate.item);
}

/**
 * Tagged paragraphs move into menu order, into the positions the tagged paragraphs
 * already occupied. Untagged paragraphs stay where they are.
 */
export function reorderIssueParagraphs<T extends { readonly issueId?: string }>(
  paragraphs: readonly T[],
  menu: readonly { readonly id: string }[],
): { paragraphs: T[]; changed: boolean } {
  const order = new Map(menu.map((item, index) => [item.id, index]));
  const taggedIndexes: number[] = [];
  const tagged: { paragraph: T; index: number }[] = [];
  paragraphs.forEach((paragraph, index) => {
    if (!paragraph.issueId || !order.has(paragraph.issueId)) return;
    taggedIndexes.push(index);
    tagged.push({ paragraph, index });
  });
  const sorted = [...tagged].sort((left, right) => {
    const rank = (order.get(left.paragraph.issueId!) ?? 0) - (order.get(right.paragraph.issueId!) ?? 0);
    return rank !== 0 ? rank : left.index - right.index;
  });
  const next = paragraphs.slice();
  taggedIndexes.forEach((index, place) => {
    next[index] = sorted[place]!.paragraph;
  });
  const changed = taggedIndexes.some((index, place) => next[index] !== paragraphs[index]);
  return { paragraphs: next, changed };
}

/** Sections with a menu are reordered. The count is how many of those sections changed order. */
export function reorderIssueSections<
  T extends { readonly paragraphs: readonly { readonly issueId?: string }[] },
>(
  sections: readonly T[],
  menus: readonly (readonly { readonly id: string }[] | null | undefined)[],
): { sections: T[]; reordered: number } {
  let reordered = 0;
  const next = sections.map((section, index) => {
    const menu = menus[index];
    if (!menu) return section;
    const result = reorderIssueParagraphs(section.paragraphs, menu);
    if (result.changed) reordered += 1;
    return { ...section, paragraphs: result.paragraphs };
  });
  return { sections: next, reordered };
}
