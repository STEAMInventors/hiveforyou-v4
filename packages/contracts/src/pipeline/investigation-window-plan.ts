/**
 * Bounded investigation windows for one case.
 * Obligations come from the investigation plan. A missing record stays on the window.
 * This module does not call a model, accept a fact, or publish a Study.
 */
import {
  readStudyResourceAuthorizations,
  readStudyResourceGrants,
  STUDY_AGENT_BUDGET,
  type StudyResourceAuthorizationRecord,
  type StudyResourceGrant,
} from "../analysis/study-agent";
import { packDigest } from "./domain-pack-compiler";
import type { PackPredicate } from "./domain-pack-source";
import {
  type DomainInvestigationPlan,
  type InvestigationObligation,
} from "./domain-investigation-plan";

export const INVESTIGATION_WINDOW_PLAN_SCHEMA = "hive.investigation-window-plan/1" as const;
export const INVESTIGATION_WINDOW_PROGRESS_SCHEMA = "hive.investigation-window-progress/1" as const;

export const WINDOW_OBJECTIVE_DISPOSITIONS = [
  "NOT_APPLICABLE",
  "EVIDENCE_MISSING",
  "REVIEW_REQUIRED",
  "INVESTIGATION_REQUIRED",
] as const;
export type WindowObjectiveDisposition = (typeof WINDOW_OBJECTIVE_DISPOSITIONS)[number];

export const WINDOW_PROGRESS_STATUSES = ["pending", "running", "complete", "paused", "settled", "blocked"] as const;
export type WindowProgressStatus = (typeof WINDOW_PROGRESS_STATUSES)[number];

const QUESTION_CAP = 8;
const DEFINITION_CAP = 24;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$/;

/** Whether the objective's own condition is met. Document absence here is not a missing-evidence demand. */
type Applicability = "APPLICABLE" | "REVIEW" | "NOT_APPLICABLE" | "UNRESOLVED";

export type PlannedWindowObligation = {
  obligationId: string;
  objectiveId: string;
  audience: "customer" | "professional";
  role: InvestigationObligation["role"];
  disposition: WindowObjectiveDisposition;
  missingDocumentIds: readonly string[];
  documentIds: readonly string[];
  /** Clauses the model may see. Empty when the objective is not sent. */
  questionIds: readonly string[];
  definitionIds: readonly string[];
};

export type PlannedInvestigationWindow = {
  windowId: string;
  sourceWindow: string;
  executable: boolean;
  obligations: readonly PlannedWindowObligation[];
  questionIds: readonly string[];
  definitionIds: readonly string[];
  missingDocumentIds: readonly string[];
  dependsOnWindowIds: readonly string[];
  evidenceRecordDigests: readonly string[];
  budget: { rounds: number; toolCalls: number; invalidCalls: number; estimatedUsdCents: number } | null;
};

export type InvestigationWindowPlan = {
  schema: typeof INVESTIGATION_WINDOW_PLAN_SCHEMA;
  planDigest: string;
  intentDigest: string;
  dependencyCycle: boolean;
  windows: readonly PlannedInvestigationWindow[];
};

export type WindowToolReplay = { id: string; name: string; arguments: string };

export type InvestigationWindowState = {
  windowId: string;
  status: WindowProgressStatus;
  executable: boolean;
  roundsUsed: number;
  toolCallsUsed: number;
  invalidCallsUsed: number;
  inputTokens: number;
  outputTokens: number;
  modelTurns: number;
  budgetRounds: number;
  budgetToolCalls: number;
  budgetInvalidCalls: number;
  budgetUsdCents: number;
  noProgressTurns: number;
  retryTurns: number;
  /** Call ids from the latest turn. The checkpoint stores ids, not page text. */
  lastCallIds: readonly string[];
  acceptedFactIds: readonly string[];
  answeredQuestionIds: readonly string[];
  unresolvedObligationIds: readonly string[];
  missingDocumentIds: readonly string[];
  replay: readonly WindowToolReplay[];
};

export type InvestigationLedgerMark = {
  evidenceKeys: readonly string[];
  factIds: readonly string[];
  relationshipIds: readonly string[];
  conflictCount: number;
  /** Evidence-backed answers. Obligation completion is `resolvedObligationIds`. */
  resolvedQuestionIds: readonly string[];
  resolvedObligationIds: readonly string[];
};

export type InvestigationWindowProgress = {
  schema: typeof INVESTIGATION_WINDOW_PROGRESS_SCHEMA;
  planDigest: string;
  intentDigest: string;
  /** Resource pauses already handed back for this Study. Older checkpoints omit it. */
  resourcePauses?: number;
  /** Consecutive resource pauses that recorded no model round. */
  zeroTurnPauses?: number;
  /** Explicit finite continuations. Automatic handoff does not add one. */
  resourceGrants?: readonly StudyResourceGrant[];
  /** Server-recorded grants. A repeated request id is the same grant, not a second one. */
  resourceAuthorizations?: readonly StudyResourceAuthorizationRecord[];
  /** The authorized cumulative allowance is exhausted. The windows stay on this checkpoint. */
  awaitingResourceAuthorization?: boolean;
  windows: readonly InvestigationWindowState[];
};

export type VerifiedWindowEvidence = { recordDigest: string; documentKindId: string };

type Classified = {
  obligation: InvestigationObligation;
  disposition: WindowObjectiveDisposition;
  missingDocumentIds: string[];
  questionIds: string[];
  definitionIds: string[];
};

function classifyApplicability(predicate: PackPredicate, present: ReadonlySet<string>): Applicability {
  switch (predicate.op) {
    case "REVIEW_REQUIRED":
      return "REVIEW";
    case "DOCUMENT_PRESENT":
      return present.has(predicate.documentKindId) ? "APPLICABLE" : "NOT_APPLICABLE";
    case "FIELD_PRESENT":
    case "COMPARE":
      return "UNRESOLVED";
    case "NOT": {
      const inner = classifyApplicability(predicate.condition, present);
      if (inner === "APPLICABLE") return "NOT_APPLICABLE";
      if (inner === "NOT_APPLICABLE") return "APPLICABLE";
      return "UNRESOLVED";
    }
    case "ANY":
      return combineAny(predicate.conditions.map((condition) => classifyApplicability(condition, present)));
    case "ALL":
      return combineAll(predicate.conditions.map((condition) => classifyApplicability(condition, present)));
    default:
      return "UNRESOLVED";
  }
}

function combineAny(results: readonly Applicability[]): Applicability {
  if (results.includes("APPLICABLE")) return "APPLICABLE";
  if (results.includes("REVIEW")) return "REVIEW";
  if (results.includes("UNRESOLVED")) return "UNRESOLVED";
  if (results.length > 0 && results.every((result) => result === "NOT_APPLICABLE")) return "NOT_APPLICABLE";
  return "UNRESOLVED";
}

function combineAll(results: readonly Applicability[]): Applicability {
  if (results.includes("NOT_APPLICABLE")) return "NOT_APPLICABLE";
  if (results.includes("UNRESOLVED")) return "UNRESOLVED";
  if (results.includes("REVIEW")) return "REVIEW";
  if (results.length > 0 && results.every((result) => result === "APPLICABLE")) return "APPLICABLE";
  return "UNRESOLVED";
}

function documentKindIds(predicate: PackPredicate): string[] {
  const ids: string[] = [];
  const walk = (node: PackPredicate) => {
    if (node.op === "DOCUMENT_PRESENT") {
      ids.push(node.documentKindId);
      return;
    }
    if (node.op === "NOT") {
      walk(node.condition);
      return;
    }
    if (node.op === "ANY" || node.op === "ALL") {
      for (const condition of node.conditions) walk(condition);
    }
  };
  walk(predicate);
  return ids;
}

function classify(obligation: InvestigationObligation, present: ReadonlySet<string>): Classified {
  const applicability = classifyApplicability(obligation.appliesWhen, present);
  if (applicability === "NOT_APPLICABLE") {
    return { obligation, disposition: "NOT_APPLICABLE", missingDocumentIds: [], questionIds: [], definitionIds: [] };
  }
  const excluded = new Set<string>();
  const kept = new Set<string>();
  const gated = new Set<string>();
  for (const branch of obligation.branches) {
    const branchApplicability = classifyApplicability(branch.appliesWhen, present);
    const closed = branchApplicability === "NOT_APPLICABLE";
    const target = closed ? excluded : kept;
    for (const id of branch.definitionIds) target.add(id);
    if (closed) for (const id of documentKindIds(branch.appliesWhen)) gated.add(id);
  }
  const definitionIds = obligation.definitionIds.filter((id) => !excluded.has(id) || kept.has(id));
  const missingDocumentIds = [...new Set(obligation.documentIds.filter((id) => !present.has(id) && !gated.has(id)))].sort();
  const presentEvidence = obligation.documentIds.filter((id) => present.has(id) && !gated.has(id));
  const blocked = obligation.documentIds.length > 0 && presentEvidence.length === 0 && missingDocumentIds.length > 0;
  if (blocked) {
    return { obligation, disposition: "EVIDENCE_MISSING", missingDocumentIds, questionIds: [], definitionIds: [] };
  }
  return {
    obligation,
    disposition: applicability === "REVIEW" ? "REVIEW_REQUIRED" : "INVESTIGATION_REQUIRED",
    missingDocumentIds,
    questionIds: [...obligation.questionIds],
    definitionIds,
  };
}

function executableDisposition(disposition: WindowObjectiveDisposition): boolean {
  return disposition === "INVESTIGATION_REQUIRED" || disposition === "REVIEW_REQUIRED";
}

/** @deprecated Study-wide completion shares are not applied. Kept so older imports still resolve. */
export function allocateWindowBudgets(count: number): { rounds: number; toolCalls: number; invalidCalls: number; estimatedUsdCents: number } {
  const windows = Math.max(1, Math.floor(count));
  return { rounds: 0, toolCalls: 0, invalidCalls: 0, estimatedUsdCents: Math.max(1, Math.floor((STUDY_AGENT_BUDGET.maxEstimatedUsd * 100) / windows)) };
}

function sliceObligations(items: readonly Classified[]): Classified[][] {
  const slices: Classified[][] = [];
  let current: Classified[] = [];
  let questions = 0;
  let definitions = 0;
  for (const item of items) {
    const nextQuestions = questions + item.questionIds.length;
    const nextDefinitions = definitions + item.definitionIds.length;
    const overflow = current.length > 0 && (nextQuestions > QUESTION_CAP || nextDefinitions > DEFINITION_CAP);
    if (overflow) {
      slices.push(current);
      current = [];
      questions = 0;
      definitions = 0;
    }
    current.push(item);
    questions += item.questionIds.length;
    definitions += item.definitionIds.length;
  }
  if (current.length > 0) slices.push(current);
  return slices;
}

function evidenceFor(items: readonly Classified[], evidence: readonly VerifiedWindowEvidence[]): string[] {
  const kinds = new Set(items.flatMap((item) => [...item.obligation.documentIds]));
  return evidence
    .filter((record) => kinds.size === 0 || kinds.has(record.documentKindId))
    .map((record) => record.recordDigest)
    .filter((digest, index, all) => /^[a-f0-9]{64}$/.test(digest) && all.indexOf(digest) === index)
    .sort();
}

function reaches(
  edges: ReadonlyMap<string, readonly string[]>,
  from: string,
  target: string,
): boolean {
  const seen = new Set<string>();
  const visit = (id: string): boolean => {
    if (id === target) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return (edges.get(id) ?? []).some((next) => visit(next));
  };
  return (edges.get(from) ?? []).some((next) => visit(next));
}

/**
 * A summary objective can name a later window that also names the summary.
 * Drop only those cycle edges whose window id sorts before its dependency.
 * Every cycle has one such edge, so the remaining order is a DAG.
 */
function breakSchedulingCycles<T extends { windowId: string; dependsOnWindowIds: readonly string[] }>(
  windows: readonly T[],
): T[] {
  const edges = new Map(windows.map((window) => [window.windowId, window.dependsOnWindowIds]));
  return windows.map((window) => ({
    ...window,
    dependsOnWindowIds: window.dependsOnWindowIds.filter((dependency) => {
      const cyclic = reaches(edges, dependency, window.windowId);
      return !cyclic || window.windowId > dependency;
    }),
  }));
}

function hasCycle(windows: readonly { windowId: string; dependsOnWindowIds: readonly string[] }[]): boolean {
  const pending = new Set(windows.map((window) => window.windowId));
  const edges = new Map(windows.map((window) => [window.windowId, window.dependsOnWindowIds]));
  const visiting = new Set<string>();
  const visit = (id: string): boolean => {
    if (!pending.has(id)) return false;
    if (visiting.has(id)) return true;
    visiting.add(id);
    for (const next of edges.get(id) ?? []) {
      if (visit(next)) return true;
    }
    visiting.delete(id);
    pending.delete(id);
    return false;
  };
  return [...windows.map((window) => window.windowId)].some((id) => visit(id));
}

export function planInvestigationWindows(input: {
  intent: string;
  plan: DomainInvestigationPlan;
  presentDocumentIds: readonly string[];
  verifiedEvidence?: readonly VerifiedWindowEvidence[];
}): InvestigationWindowPlan {
  const present = new Set(input.presentDocumentIds.filter((id) => id.trim() !== ""));
  const evidence = input.verifiedEvidence ?? [];
  const classified = input.plan.obligations.map((obligation) => classify(obligation, present));
  const byWindow = new Map<string, Classified[]>();
  for (const item of classified) {
    const rows = byWindow.get(item.obligation.window) ?? [];
    rows.push(item);
    byWindow.set(item.obligation.window, rows);
  }
  const groups = [...byWindow.entries()].sort((left, right) => left[0].localeCompare(right[0]));
  const drafted: Array<Omit<PlannedInvestigationWindow, "dependsOnWindowIds" | "budget"> & { objectiveIds: string[] }> = [];
  for (const [sourceWindow, items] of groups) {
    const ordered = [...items].sort((left, right) => left.obligation.objectiveId.localeCompare(right.obligation.objectiveId));
    const slices = sliceObligations(ordered);
    slices.forEach((slice, index) => {
      const windowId = index === 0 ? sourceWindow : `${sourceWindow}~${index + 1}`;
      const obligations: PlannedWindowObligation[] = slice.map((item) => ({
        obligationId: item.obligation.obligationId,
        objectiveId: item.obligation.objectiveId,
        audience: item.obligation.audience,
        role: item.obligation.role,
        disposition: item.disposition,
        missingDocumentIds: item.missingDocumentIds,
        documentIds: [...item.obligation.documentIds],
        questionIds: item.questionIds,
        definitionIds: item.definitionIds,
      }));
      drafted.push({
        windowId,
        sourceWindow,
        executable: obligations.some((item) => executableDisposition(item.disposition)),
        obligations,
        questionIds: [...new Set(slice.flatMap((item) => item.questionIds))].sort(),
        definitionIds: [...new Set(slice.flatMap((item) => item.definitionIds))].sort(),
        missingDocumentIds: [...new Set(slice.flatMap((item) => item.missingDocumentIds))].sort(),
        evidenceRecordDigests: evidenceFor(slice, evidence),
        objectiveIds: slice.map((item) => item.obligation.objectiveId),
      });
    });
  }
  const objectiveWindow = new Map<string, string>();
  for (const window of drafted) {
    for (const objectiveId of window.objectiveIds) objectiveWindow.set(objectiveId, window.windowId);
  }
  const windows: PlannedInvestigationWindow[] = drafted.map((window) => {
    const depends = new Set<string>();
    const sameSource = drafted.filter((item) => item.sourceWindow === window.sourceWindow);
    const sliceIndex = sameSource.findIndex((item) => item.windowId === window.windowId);
    for (const earlier of sameSource.slice(0, Math.max(0, sliceIndex))) depends.add(earlier.windowId);
    for (const item of classified) {
      if (!window.objectiveIds.includes(item.obligation.objectiveId)) continue;
      for (const dependency of item.obligation.dependsOn) {
        const target = objectiveWindow.get(dependency);
        if (target && target !== window.windowId) depends.add(target);
      }
    }
    return {
      windowId: window.windowId,
      sourceWindow: window.sourceWindow,
      executable: window.executable,
      obligations: window.obligations,
      questionIds: window.questionIds,
      definitionIds: window.definitionIds,
      missingDocumentIds: window.missingDocumentIds,
      dependsOnWindowIds: [...depends].sort(),
      evidenceRecordDigests: window.evidenceRecordDigests,
      budget: null,
    };
  });
  const opened = breakSchedulingCycles(windows);
  const budgeted = opened.map((window) => ({ ...window, budget: null }));
  return {
    schema: INVESTIGATION_WINDOW_PLAN_SCHEMA,
    planDigest: input.plan.digest,
    intentDigest: packDigest(input.intent),
    dependencyCycle: hasCycle(budgeted),
    windows: budgeted,
  };
}

function normalizeLabel(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Matches pack document labels and aliases against caller-supplied document labels. */
export function presentDocumentKindIds(
  definitions: readonly { id: string; kind: string; label: string; aliases?: readonly string[] }[],
  labels: readonly string[],
): string[] {
  const haystack = labels.map(normalizeLabel).filter((label) => label !== "").join(" ");
  const found: string[] = [];
  for (const definition of definitions) {
    if (definition.kind !== "document") continue;
    const names = [definition.label, ...(definition.aliases ?? [])];
    if (names.some((name) => {
      const needle = normalizeLabel(name);
      return needle.length >= 3 && haystack.includes(needle);
    })) found.push(definition.id);
  }
  return found.sort();
}

export function intentQuestionIds(intent: string): string[] {
  const count = intent.split("?").map((part) => part.trim()).filter((part) => part.length >= 8).length;
  return Array.from({ length: count }, (_, index) => `intent:${index + 1}`);
}

function stateFor(window: PlannedInvestigationWindow, status: WindowProgressStatus): InvestigationWindowState {
  const unresolved = window.obligations
    .filter((item) => item.disposition === "EVIDENCE_MISSING" || item.disposition === "REVIEW_REQUIRED")
    .map((item) => item.obligationId);
  return {
    windowId: window.windowId,
    status,
    executable: window.executable,
    roundsUsed: 0,
    toolCallsUsed: 0,
    invalidCallsUsed: 0,
    inputTokens: 0,
    outputTokens: 0,
    modelTurns: 0,
    budgetRounds: window.budget?.rounds ?? 0,
    budgetToolCalls: window.budget?.toolCalls ?? 0,
    budgetInvalidCalls: window.budget?.invalidCalls ?? 0,
    budgetUsdCents: window.budget?.estimatedUsdCents ?? 0,
    noProgressTurns: 0,
    retryTurns: 0,
    lastCallIds: [],
    acceptedFactIds: [],
    answeredQuestionIds: [],
    unresolvedObligationIds: unresolved,
    missingDocumentIds: window.missingDocumentIds,
    replay: [],
  };
}

export function startWindowProgress(plan: InvestigationWindowPlan): InvestigationWindowProgress {
  return {
    schema: INVESTIGATION_WINDOW_PROGRESS_SCHEMA,
    planDigest: plan.planDigest,
    intentDigest: plan.intentDigest,
    windows: plan.windows.map((window) => stateFor(window, window.executable ? "pending" : "settled")),
  };
}

function storedGrants(value: unknown): StudyResourceGrant[] {
  return readStudyResourceGrants(value);
}

function storedAuthorizations(value: unknown): StudyResourceAuthorizationRecord[] {
  return readStudyResourceAuthorizations(value);
}

function cloneProgress(progress: InvestigationWindowProgress): InvestigationWindowProgress {
  const resourceGrants = storedGrants(progress.resourceGrants);
  const resourceAuthorizations = storedAuthorizations(progress.resourceAuthorizations);
  return {
    schema: progress.schema,
    planDigest: progress.planDigest,
    intentDigest: progress.intentDigest,
    resourcePauses: numberField(progress.resourcePauses),
    zeroTurnPauses: numberField(progress.zeroTurnPauses),
    ...(resourceGrants.length > 0 ? { resourceGrants } : {}),
    ...(resourceAuthorizations.length > 0 ? { resourceAuthorizations } : {}),
    ...(progress.awaitingResourceAuthorization === true ? { awaitingResourceAuthorization: true } : {}),
    windows: progress.windows.map((window) => ({
      ...window,
      acceptedFactIds: [...window.acceptedFactIds],
      answeredQuestionIds: [...window.answeredQuestionIds],
      unresolvedObligationIds: [...window.unresolvedObligationIds],
      missingDocumentIds: [...window.missingDocumentIds],
      replay: window.replay.map((call) => ({ ...call })),
      lastCallIds: [...window.lastCallIds],
    })),
  };
}

/** A paused window from an earlier invocation is ready again. Completion ceilings are not reapplied. */
export function reopenInvestigationWindows(progress: InvestigationWindowProgress): InvestigationWindowProgress {
  const next = cloneProgress(progress);
  for (const window of next.windows) {
    if (!window.executable) continue;
    if (window.status === "paused" || window.status === "running") window.status = "pending";
  }
  return next;
}

function numberField(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : 0;
}

function callIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((id): id is string => typeof id === "string" && ID_PATTERN.test(id));
}

export function resumeWindowProgress(
  plan: InvestigationWindowPlan,
  saved: InvestigationWindowProgress | null | undefined,
): InvestigationWindowProgress {
  if (!saved || saved.schema !== INVESTIGATION_WINDOW_PROGRESS_SCHEMA || saved.planDigest !== plan.planDigest || saved.intentDigest !== plan.intentDigest) {
    return startWindowProgress(plan);
  }
  const fresh = startWindowProgress(plan);
  const previous = new Map(saved.windows.map((window) => [window.windowId, window]));
  const merged = fresh.windows.map((window) => {
    const prior = previous.get(window.windowId);
    if (!prior || prior.executable !== window.executable) return window;
    return {
      ...window,
      status: prior.status === "running" ? "pending" as const : prior.status,
      roundsUsed: prior.roundsUsed,
      toolCallsUsed: prior.toolCallsUsed,
      invalidCallsUsed: prior.invalidCallsUsed,
      inputTokens: prior.inputTokens,
      outputTokens: prior.outputTokens,
      modelTurns: prior.modelTurns,
      noProgressTurns: numberField(prior.noProgressTurns),
      retryTurns: numberField(prior.retryTurns),
      lastCallIds: callIds(prior.lastCallIds),
      acceptedFactIds: [...prior.acceptedFactIds],
      answeredQuestionIds: [...prior.answeredQuestionIds],
      unresolvedObligationIds: [...new Set([...window.unresolvedObligationIds, ...prior.unresolvedObligationIds])].sort(),
      replay: prior.replay.filter((call) => ID_PATTERN.test(call.id) && call.name.trim() !== "").map((call) => ({ ...call })),
    };
  });
  const resourceGrants = storedGrants(saved.resourceGrants);
  const resourceAuthorizations = storedAuthorizations(saved.resourceAuthorizations);
  return reopenInvestigationWindows({
    ...fresh,
    resourcePauses: numberField(saved.resourcePauses),
    zeroTurnPauses: numberField(saved.zeroTurnPauses),
    ...(resourceGrants.length > 0 ? { resourceGrants } : {}),
    ...(resourceAuthorizations.length > 0 ? { resourceAuthorizations } : {}),
    ...(saved.awaitingResourceAuthorization === true ? { awaitingResourceAuthorization: true } : {}),
    windows: merged,
  });
}

function replaceWindow(
  progress: InvestigationWindowProgress,
  windowId: string,
  update: (window: InvestigationWindowState) => InvestigationWindowState,
): InvestigationWindowProgress {
  return {
    ...progress,
    windows: progress.windows.map((window) => window.windowId === windowId ? update(window) : window),
  };
}

export function recordWindowTurn(
  progress: InvestigationWindowProgress,
  windowId: string,
  usage: {
    inputTokens: number;
    outputTokens: number;
    toolCalls: number;
    invalidCalls: number;
    calls: readonly WindowToolReplay[];
    turnCallIds?: readonly string[];
  },
): InvestigationWindowProgress {
  return replaceWindow(progress, windowId, (window) => {
    const replay = [...window.replay];
    for (const call of usage.calls) {
      if (!replay.some((item) => item.id === call.id)) replay.push({ id: call.id, name: call.name, arguments: call.arguments });
    }
    const turnCallIds = (usage.turnCallIds ?? usage.calls.map((call) => call.id)).filter((id) => ID_PATTERN.test(id));
    return {
      ...window,
      status: window.status === "complete" || window.status === "settled" ? window.status : "running",
      roundsUsed: window.roundsUsed + 1,
      toolCallsUsed: window.toolCallsUsed + usage.toolCalls,
      invalidCallsUsed: window.invalidCallsUsed + usage.invalidCalls,
      inputTokens: window.inputTokens + usage.inputTokens,
      outputTokens: window.outputTokens + usage.outputTokens,
      modelTurns: window.modelTurns + 1,
      lastCallIds: turnCallIds.length > 0 ? turnCallIds : window.lastCallIds,
      replay,
    };
  });
}

/**
 * A turn counts when the verified ledger gains evidence, an obligation, an evidence-backed
 * question, a fact, a relationship, or a conflict. Question ids are compared as a set, so a
 * repeated answer does not count again. Obligation completion stays a separate change.
 */
export function investigationMarkAdvanced(before: InvestigationLedgerMark, after: InvestigationLedgerMark): boolean {
  const grew = (left: readonly string[], right: readonly string[]) => {
    const seen = new Set(left);
    return right.some((id) => !seen.has(id));
  };
  return grew(before.evidenceKeys, after.evidenceKeys)
    || grew(before.factIds, after.factIds)
    || grew(before.relationshipIds, after.relationshipIds)
    || after.conflictCount > before.conflictCount
    || grew(before.resolvedQuestionIds, after.resolvedQuestionIds)
    || grew(before.resolvedObligationIds, after.resolvedObligationIds);
}

export function resolvedObligationIds(window: PlannedInvestigationWindow, answered: ReadonlySet<string>): string[] {
  return window.obligations.filter((item) => {
    if (item.disposition !== "INVESTIGATION_REQUIRED" && item.disposition !== "REVIEW_REQUIRED") return false;
    if (item.questionIds.length === 0) return false;
    return item.questionIds.every((id) => answered.has(id));
  }).map((item) => item.obligationId).sort();
}

export function applyWindowTurnOutcome(
  progress: InvestigationWindowProgress,
  windowId: string,
  outcome: { advanced: boolean; retry: boolean },
): InvestigationWindowProgress {
  return replaceWindow(progress, windowId, (window) => {
    if (window.status === "complete" || window.status === "settled") return window;
    const noProgressTurns = outcome.advanced ? 0 : window.noProgressTurns + 1;
    const retryTurns = outcome.advanced || !outcome.retry ? 0 : window.retryTurns + 1;
    const stop = noProgressTurns >= STUDY_AGENT_BUDGET.maxNoProgressTurns || retryTurns >= STUDY_AGENT_BUDGET.maxRetries;
    return {
      ...window,
      noProgressTurns,
      retryTurns,
      status: stop ? "blocked" : window.status,
    };
  });
}

export function completeInvestigationWindow(
  progress: InvestigationWindowProgress,
  windowId: string,
  accepted: { factIds: readonly string[]; questionIds: readonly string[] },
): InvestigationWindowProgress {
  return replaceWindow(progress, windowId, (window) => ({
    ...window,
    status: "complete",
    acceptedFactIds: [...new Set([...window.acceptedFactIds, ...accepted.factIds])].sort(),
    answeredQuestionIds: [...new Set([...window.answeredQuestionIds, ...accepted.questionIds])].sort(),
  }));
}

export function blockInvestigationWindow(progress: InvestigationWindowProgress, windowId: string): InvestigationWindowProgress {
  return replaceWindow(progress, windowId, (window) => ({ ...window, status: "blocked" }));
}

export function pauseInvestigationWindow(progress: InvestigationWindowProgress, windowId: string): InvestigationWindowProgress {
  return replaceWindow(progress, windowId, (window) => (
    window.status === "complete" || window.status === "settled" ? window : { ...window, status: "paused" }
  ));
}

function settledDependency(progress: InvestigationWindowProgress, windowId: string): boolean {
  const window = progress.windows.find((item) => item.windowId === windowId);
  return !!window && (window.status === "complete" || window.status === "settled");
}

/** The ready window with the least model time. Completed windows are not selected. */
export function selectNextInvestigationWindow(
  plan: InvestigationWindowPlan,
  progress: InvestigationWindowProgress,
): PlannedInvestigationWindow | null {
  if (plan.dependencyCycle || plan.planDigest !== progress.planDigest) return null;
  const ready = plan.windows.filter((window) => {
    const state = progress.windows.find((item) => item.windowId === window.windowId);
    if (!state || !window.executable) return false;
    if (state.status === "complete" || state.status === "settled" || state.status === "blocked" || state.status === "paused") return false;
    return window.dependsOnWindowIds.every((dependency) => settledDependency(progress, dependency));
  });
  ready.sort((left, right) => {
    const leftState = progress.windows.find((item) => item.windowId === left.windowId);
    const rightState = progress.windows.find((item) => item.windowId === right.windowId);
    const rounds = (leftState?.roundsUsed ?? 0) - (rightState?.roundsUsed ?? 0);
    if (rounds !== 0) return rounds;
    return left.windowId.localeCompare(right.windowId);
  });
  return ready[0] ?? null;
}

export function investigationWindowsRemain(plan: InvestigationWindowPlan, progress: InvestigationWindowProgress): boolean {
  return plan.windows.some((window) => {
    const state = progress.windows.find((item) => item.windowId === window.windowId);
    return window.executable && state && state.status !== "complete" && state.status !== "blocked" && state.status !== "settled";
  });
}

/** Log and bookmark shape. Tool arguments are omitted. */
export function investigationWindowProgressForLog(progress: InvestigationWindowProgress): InvestigationWindowProgress {
  return {
    ...progress,
    windows: progress.windows.map((window) => ({ ...window, replay: [] })),
  };
}

export function priorAcceptedFactIds(progress: InvestigationWindowProgress, windowId: string): string[] {
  return [...new Set(progress.windows.filter((window) => window.windowId !== windowId).flatMap((window) => window.acceptedFactIds))].sort();
}

function childWindowId(windowId: string, taken: ReadonlySet<string>): string {
  let n = 2;
  let id = `${windowId}~c${n}`;
  while (taken.has(id) || id.length > 128) {
    n += 1;
    id = `${windowId}~c${n}`;
    if (n > 50) return `${windowId}~c${taken.size + 2}`.slice(0, 128);
  }
  return id;
}

function windowFromSlice(
  window: PlannedInvestigationWindow,
  windowId: string,
  obligations: readonly PlannedWindowObligation[],
  dependsOnWindowIds: readonly string[],
): PlannedInvestigationWindow {
  return {
    windowId,
    sourceWindow: window.sourceWindow,
    executable: obligations.some((item) => executableDisposition(item.disposition)),
    obligations,
    questionIds: [...new Set(obligations.flatMap((item) => item.questionIds))].sort(),
    definitionIds: [...new Set(obligations.flatMap((item) => item.definitionIds))].sort(),
    missingDocumentIds: [...new Set(obligations.flatMap((item) => item.missingDocumentIds))].sort(),
    dependsOnWindowIds: [...dependsOnWindowIds].sort(),
    evidenceRecordDigests: window.evidenceRecordDigests,
    budget: null,
  };
}

/**
 * Splits one window that does not fit a model request.
 * The original id keeps the first half so a checkpoint still matches.
 * Returns null when the window is already a single clause.
 */
export function subdivideInvestigationWindow(
  window: PlannedInvestigationWindow,
  taken: ReadonlySet<string>,
): readonly [PlannedInvestigationWindow, PlannedInvestigationWindow] | null {
  if (!window.executable) return null;
  const obligations = window.obligations.map((item) => ({
    ...item,
    questionIds: [...item.questionIds],
    definitionIds: [...item.definitionIds],
    missingDocumentIds: [...item.missingDocumentIds],
    documentIds: [...item.documentIds],
  }));
  let left: PlannedWindowObligation[];
  let right: PlannedWindowObligation[];
  if (obligations.length > 1) {
    const mid = Math.ceil(obligations.length / 2);
    left = obligations.slice(0, mid);
    right = obligations.slice(mid);
  } else if (obligations.length === 1) {
    const only = obligations[0]!;
    const questions = [...only.questionIds];
    const definitions = [...only.definitionIds];
    if (questions.length < 2 && definitions.length < 2) return null;
    const questionMid = questions.length > 1 ? Math.ceil(questions.length / 2) : questions.length;
    const definitionMid = definitions.length > 1 ? Math.ceil(definitions.length / 2) : definitions.length;
    const leftQuestions = questions.slice(0, questionMid);
    const rightQuestions = questions.slice(leftQuestions.length);
    const leftDefinitions = definitions.slice(0, definitionMid);
    const rightDefinitions = definitions.slice(leftDefinitions.length);
    if (rightQuestions.length + rightDefinitions.length === 0) return null;
    left = [{ ...only, questionIds: leftQuestions, definitionIds: leftDefinitions }];
    right = [{ ...only, questionIds: rightQuestions, definitionIds: rightDefinitions }];
  } else {
    return null;
  }
  const secondId = childWindowId(window.windowId, taken);
  const first = windowFromSlice(window, window.windowId, left, window.dependsOnWindowIds);
  const second = windowFromSlice(window, secondId, right, [...window.dependsOnWindowIds, window.windowId]);
  return [first, second];
}

export function retargetWindowDependents(
  windows: readonly PlannedInvestigationWindow[],
  originalId: string,
  secondId: string,
): PlannedInvestigationWindow[] {
  return windows.map((window) => {
    if (window.windowId === originalId || window.windowId === secondId) return window;
    if (!window.dependsOnWindowIds.includes(originalId) || window.dependsOnWindowIds.includes(secondId)) return window;
    return { ...window, dependsOnWindowIds: [...window.dependsOnWindowIds, secondId].sort() };
  });
}

const CONTEXT_LIST = 24;

function listIds(ids: readonly string[]): string {
  const shown = ids.slice(0, CONTEXT_LIST);
  const extra = ids.length > shown.length ? ` +${ids.length - shown.length}` : "";
  return `${shown.join(" ")}${extra}`;
}

/** One user message. Ledger state is always present. Only the latest tool results are attached. */
export function buildInvestigationWindowContext(input: {
  windowId: string;
  questions: readonly string[];
  missingDocumentIds: readonly string[];
  unresolvedObligationIds: readonly string[];
  evidenceDigests: readonly string[];
  factIds: readonly string[];
  relationshipIds: readonly string[];
  conflictCount: number;
  evidenceKeys: readonly string[];
  previousResults: readonly { content: string }[];
  discovered?: readonly {
    documentId: string;
    extractionFactId: string;
    page: number;
    subject?: string;
    attribute?: string;
    category?: string;
  }[];
  promptText: string;
  lastOpen: boolean;
  retryNote: string;
}): string {
  const previous = input.previousResults.slice(-STUDY_AGENT_BUDGET.maxCallsPerTurn).map((result) => result.content);
  const discovered = (input.discovered ?? []).slice(0, CONTEXT_LIST).map((row) => JSON.stringify(row));
  return [
    "WINDOW " + input.windowId,
    "QUESTIONS " + input.questions.join(" "),
    "UNRESOLVED " + listIds(input.unresolvedObligationIds),
    "MISSING " + listIds(input.missingDocumentIds),
    "EVIDENCE " + listIds(input.evidenceDigests),
    "FACTS " + listIds(input.factIds),
    "RELATIONSHIPS " + listIds(input.relationshipIds),
    "CONFLICTS " + String(Math.max(0, Math.trunc(input.conflictCount))),
    "EXAMINED " + listIds(input.evidenceKeys),
    discovered.length > 0 ? "DISCOVERED\n" + discovered.join("\n") : "",
    previous.length > 0 ? "PREVIOUS\n" + previous.join("\n") : "PREVIOUS",
    input.retryNote,
    "Investigate only this window. A missing record on an applicable objective stays missing. Do not treat it as inapplicable and do not invent it.",
    "An objective that does not apply is not a request to obtain a document.",
    "Search and page reads return extraction ids and semantic labels. Propose a field by those ids without copying the written value. Cite an accepted fact id, or state uncertainty.",
    "Do not create an accepted fact, a calculation result, a legal conclusion, or a Canonical Study.",
    input.lastOpen ? "This is the last open window. After its questions are answered, call finish_investigation with ready true. If that call is refused, do the remaining checks it names. Do not invent a role, a finding, or an answer." : "",
    input.promptText,
  ].filter((line) => line !== "").join("\n");
}
