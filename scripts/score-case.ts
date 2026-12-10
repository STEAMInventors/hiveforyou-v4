// Scores a hive's newest study against one eval case, or summarizes scores already written.
// Usage:
//   npm run score-case -- <hiveId> <caseId>
//   npm run score-case -- --summary
// Loads SUPABASE_URL and SUPABASE_SECRET_KEY (or legacy service-role keys) from apps/web/.env.local when unset.
// Read only. Writes nothing to the database.
//
// get_v5_run_export is not used. It takes a processing run id, requires that run to have succeeded,
// and returns only reports created when the study was accepted. A customer report opened later is a
// separate report row. This script reads:
//   hive.study_revisions — newest revision_number; investigation is the Canonical Study
//   hive.doc_extractions — fact id to source document, newest row per document
//   hive.source_documents — original_filename, filled from hive.processing_runs.source_snapshot when needed
//   hive.reports — newest audience CUSTOMER row; prose is taken from view (hive.study-view/1)

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { createClient } from "@supabase/supabase-js";

import { scoreCase, type EvalCaseKey, type ScoreCaseResult } from "../eval/tools/score-case.mts";

const ROOT = resolve(import.meta.dirname, "..");
const CASES_ROOT = join(ROOT, "eval", "runs", "cases");
const PROSE_KEYS = new Set(["text", "heading", "statement", "title", "label", "nameLine", "why", "meaning", "plainLabel"]);

function fail(message: string): never {
  console.error(message);
  console.error("Usage: npm run score-case -- <hiveId> <caseId>");
  console.error("       npm run score-case -- --summary");
  process.exit(2);
}

function loadEnvLocal() {
  const path = join(ROOT, "apps/web/.env.local");
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function timestamp(): string {
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}${two(d.getMinutes())}`;
}

function cell(value: string): string {
  return value.replace(/\|/g, "/").replace(/\s+/g, " ").trim();
}

function percent(ok: number, total: number): string {
  if (total === 0) return "100%";
  return `${Math.round((1000 * ok) / total) / 10}%`;
}

function oneLine(score: ScoreCaseResult): string {
  const checkOk = score.checks.items.filter((item) => item.ok).length;
  const missingOk = score.missing.expected.filter((item) => item.found).length;
  const conflictOk = score.conflicts.filter((item) => item.ok).length;
  const dates = score.timeline.filter((item) => item.dateFound).length;
  const calcs = score.calculations.filter((item) => item.ok).length;
  const violations = score.report?.violations.length ?? 0;
  return [
    `checks ${checkOk}/${score.checks.items.length}`,
    `missing recall ${missingOk}/${score.missing.expected.length}`,
    `false missing ${score.missing.falseMissing.length}`,
    `conflicts ${conflictOk}/${score.conflicts.length}`,
    `timeline dates ${dates}/${score.timeline.length}`,
    `calculations ${calcs}/${score.calculations.length}`,
    `report violations ${violations}`,
  ].join(" · ");
}

function scoreMarkdown(caseId: string, score: ScoreCaseResult): string {
  const lines: string[] = [`# ${caseId}`, ""];
  if (score.errors.length > 0) {
    lines.push(score.errors.join("; "), "");
  }

  lines.push("## Checks", "", "| Check | Expected | Actual | Result |", "|---|---|---|---|");
  for (const item of score.checks.items) {
    lines.push(`| ${cell(item.id)} | ${cell(item.expected.join(" or "))} | ${cell(item.actual)} | ${item.ok ? "ok" : "miss"} |`);
  }
  lines.push("", `Accuracy ${score.checks.items.filter((item) => item.ok).length}/${score.checks.items.length}.`, "");

  lines.push("## Missing documents", "", "| Expected | Result |", "|---|---|");
  for (const item of score.missing.expected) lines.push(`| ${cell(item.label)} | ${item.found ? "ok" : "miss"} |`);
  lines.push("", `Recall ${score.missing.expected.filter((item) => item.found).length}/${score.missing.expected.length}.`, "");
  lines.push("### False missing", "", "| Document | Gap | Title |", "|---|---|---|");
  for (const item of score.missing.falseMissing) {
    lines.push(`| ${cell(item.documentId)} | ${cell(item.gapId)} | ${cell(item.title)} |`);
  }
  if (score.missing.falseMissing.length === 0) lines.push("| | | none |");
  lines.push("", "### Unmapped gaps (not counted)", "", "| Gap | Title |", "|---|---|");
  for (const item of score.missing.unmapped) lines.push(`| ${cell(item.gapId)} | ${cell(item.title)} |`);
  if (score.missing.unmapped.length === 0) lines.push("| | none |");
  lines.push("");

  lines.push("## Timeline", "", "| Date | File | Date found | Source found |", "|---|---|---|---|");
  for (const item of score.timeline) {
    lines.push(`| ${cell(item.date)} | ${cell(item.file)} | ${item.dateFound ? "ok" : "miss"} | ${item.sourceFound ? "ok" : "miss"} |`);
  }
  lines.push("");

  lines.push("## Calculations", "", "| Id | Expected | Actual | Result |", "|---|---|---|---|");
  for (const item of score.calculations) {
    lines.push(`| ${cell(item.id)} | ${cell(item.expected)} | ${cell(item.actual)} | ${item.ok ? "ok" : "miss"} |`);
  }
  lines.push("");

  lines.push("## Conflicts", "", "| About | Files | Result |", "|---|---|---|");
  for (const item of score.conflicts) {
    lines.push(`| ${cell(item.about)} | ${cell(item.files.join(", "))} | ${item.ok ? "ok" : "miss"} |`);
  }
  lines.push("");

  lines.push("## Duplicates", "", "Listed for review. Not scored.", "");
  if (score.duplicates.length === 0) lines.push("None.", "");
  else for (const pair of score.duplicates) lines.push(`- ${pair.join(" and ")}`);
  if (score.duplicates.length > 0) lines.push("");

  lines.push("## Report", "");
  if (score.report === null) lines.push("No customer report text.", "");
  else if (score.report.violations.length === 0) lines.push("No violations.", "");
  else for (const phrase of score.report.violations) lines.push(`- ${phrase}`);
  if (score.report && score.report.violations.length > 0) lines.push("");

  lines.push("## Summary", "", oneLine(score), "");
  return lines.join("\n");
}

type Counts = {
  checksOk: number;
  checks: number;
  missingOk: number;
  missing: number;
  falseMissing: number;
  conflictsOk: number;
  conflicts: number;
  datesOk: number;
  dates: number;
  calculationsOk: number;
  calculations: number;
  violations: number;
};

function countsOf(score: ScoreCaseResult): Counts {
  return {
    checksOk: score.checks.items.filter((item) => item.ok).length,
    checks: score.checks.items.length,
    missingOk: score.missing.expected.filter((item) => item.found).length,
    missing: score.missing.expected.length,
    falseMissing: score.missing.falseMissing.length,
    conflictsOk: score.conflicts.filter((item) => item.ok).length,
    conflicts: score.conflicts.length,
    datesOk: score.timeline.filter((item) => item.dateFound).length,
    dates: score.timeline.length,
    calculationsOk: score.calculations.filter((item) => item.ok).length,
    calculations: score.calculations.length,
    violations: score.report?.violations.length ?? 0,
  };
}

function add(total: Counts, row: Counts): void {
  for (const key of Object.keys(total) as (keyof Counts)[]) total[key] += row[key];
}

function pair(ok: number, total: number): string {
  return `${ok}/${total} (${percent(ok, total)})`;
}

function summaryMarkdown(rows: { caseId: string; counts: Counts }[]): string {
  const lines = [
    "# Case scores",
    "",
    "Targets (information only): check verdicts 95% · missing recall 90% · false missing at most 1 per case on average · conflicts found 80% · timeline dates 95% · calculations 100% · report violations 0.",
    "",
    "| Case | Checks | Missing recall | False missing | Conflicts | Timeline dates | Calculations | Report violations |",
    "|---|---|---|---|---|---|---|---|",
  ];
  const total: Counts = {
    checksOk: 0,
    checks: 0,
    missingOk: 0,
    missing: 0,
    falseMissing: 0,
    conflictsOk: 0,
    conflicts: 0,
    datesOk: 0,
    dates: 0,
    calculationsOk: 0,
    calculations: 0,
    violations: 0,
  };
  for (const row of rows) {
    add(total, row.counts);
    const item = row.counts;
    lines.push(
      `| ${row.caseId} | ${pair(item.checksOk, item.checks)} | ${pair(item.missingOk, item.missing)} | ${item.falseMissing} | ${pair(item.conflictsOk, item.conflicts)} | ${pair(item.datesOk, item.dates)} | ${pair(item.calculationsOk, item.calculations)} | ${item.violations} |`,
    );
  }
  const averageFalse = rows.length === 0 ? 0 : Math.round((100 * total.falseMissing) / rows.length) / 100;
  lines.push(
    `| Total | ${pair(total.checksOk, total.checks)} | ${pair(total.missingOk, total.missing)} | ${total.falseMissing} (${averageFalse} per case) | ${pair(total.conflictsOk, total.conflicts)} | ${pair(total.datesOk, total.dates)} | ${pair(total.calculationsOk, total.calculations)} | ${total.violations} |`,
    "",
  );
  return lines.join("\n");
}

function newestScore(caseDir: string): ScoreCaseResult | null {
  const stamps = readdirSync(caseDir)
    .filter((name) => {
      const full = join(caseDir, name);
      return statSync(full).isDirectory() && existsSync(join(full, "score.json"));
    })
    .sort();
  const stamp = stamps.at(-1);
  if (!stamp) return null;
  return JSON.parse(readFileSync(join(caseDir, stamp, "score.json"), "utf8")) as ScoreCaseResult;
}

function writeSummary(): void {
  mkdirSync(CASES_ROOT, { recursive: true });
  if (!existsSync(CASES_ROOT)) {
    console.log("No scored cases.");
    return;
  }
  const rows: { caseId: string; counts: Counts }[] = [];
  for (const name of readdirSync(CASES_ROOT).sort()) {
    const full = join(CASES_ROOT, name);
    if (!statSync(full).isDirectory()) continue;
    const score = newestScore(full);
    if (!score?.checks?.items) continue;
    rows.push({ caseId: name, counts: countsOf(score) });
  }
  if (rows.length === 0) {
    const text = "# Case scores\n\nNo scored cases.\n";
    writeFileSync(join(CASES_ROOT, "SUMMARY.md"), text);
    console.log("No scored cases.");
    return;
  }
  const text = summaryMarkdown(rows);
  writeFileSync(join(CASES_ROOT, "SUMMARY.md"), text);
  console.log(text);
}

function safeCaseId(value: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(value)) fail("The case id must be a folder name under eval/corpora.");
  return value;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8")) as unknown;
}

function loadCase(caseId: string): EvalCaseKey {
  const path = join(ROOT, "eval", "corpora", caseId, "case.json");
  if (!existsSync(path)) fail(`No case file at eval/corpora/${caseId}/case.json.`);
  const value = readJson(path);
  if (!value || typeof value !== "object" || Array.isArray(value)) fail("The case file is not an object.");
  const key = value as EvalCaseKey;
  if (key.schema !== "hive.eval-case/1") fail("The case file schema is not hive.eval-case/1.");
  return key;
}

function loadPackSource(packId: string, version: string): { definitions: { kind: string; id: string; label?: string; aliases?: string[]; plainLabel?: string; settlesCheckIds?: string[] }[] } {
  const catalog = readJson(join(ROOT, "packs/published/domain-pack-catalog.json")) as {
    editions?: { packId?: string; version?: string; directory?: string }[];
  };
  const entry = (catalog.editions ?? []).find((item) => item.packId === packId && item.version === version);
  if (!entry?.directory || entry.directory.includes("..")) fail(`No catalog edition ${packId} ${version}.`);
  const directory = join(ROOT, "packs", entry.directory);
  for (const name of readdirSync(directory)) {
    if (!name.endsWith(".json")) continue;
    const value = readJson(join(directory, name));
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      typeof (value as { schema?: unknown }).schema === "string" &&
      (value as { schema: string }).schema.startsWith("hive.domain-pack-source/1")
    ) {
      return value as { definitions: { kind: string; id: string; label?: string; aliases?: string[]; plainLabel?: string; settlesCheckIds?: string[] }[] };
    }
  }
  fail(`No pack source in ${entry.directory}.`);
}

function asStudy(value: unknown): ScoreCaseInputStudy {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.schema === "hive.canonical-study/1") return value as ScoreCaseInputStudy;
  for (const key of ["study", "canonical", "investigation"]) {
    const nested = record[key];
    if (nested && typeof nested === "object" && !Array.isArray(nested) && (nested as { schema?: unknown }).schema === "hive.canonical-study/1") {
      return nested as ScoreCaseInputStudy;
    }
  }
  if (typeof record.schema === "string") return null;
  return value as ScoreCaseInputStudy;
}

type ScoreCaseInputStudy = Parameters<typeof scoreCase>[0]["study"];

function prose(value: unknown): string {
  const parts: string[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (!node || typeof node !== "object") return;
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
      if (typeof child === "string" && PROSE_KEYS.has(key) && child.trim() !== "") parts.push(child);
      else if (child && typeof child === "object") walk(child);
    }
  };
  walk(value);
  return parts.join("\n").trim();
}

function factIds(extraction: unknown): string[] {
  if (!extraction || typeof extraction !== "object") return [];
  const facts = (extraction as { facts?: unknown }).facts;
  if (!Array.isArray(facts)) return [];
  const ids: string[] = [];
  for (const fact of facts) {
    if (!fact || typeof fact !== "object") continue;
    const id = (fact as { id?: unknown }).id;
    if (typeof id === "string" && id.trim() !== "") ids.push(id.trim());
  }
  return ids;
}

function snapshotNames(snapshot: unknown): Map<string, string> {
  const out = new Map<string, string>();
  if (!snapshot || typeof snapshot !== "object") return out;
  const documents = (snapshot as { documents?: unknown }).documents;
  if (!Array.isArray(documents)) return out;
  for (const document of documents) {
    if (!document || typeof document !== "object") continue;
    const id = (document as { sourceDocumentId?: unknown }).sourceDocumentId;
    const name = (document as { fileName?: unknown }).fileName;
    if (typeof id === "string" && typeof name === "string" && id.trim() !== "" && name.trim() !== "") {
      out.set(id.trim().toLowerCase(), name.trim());
    }
  }
  return out;
}

type Row = Record<string, unknown>;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args[0] === "--summary") {
    writeSummary();
    return;
  }
  const [hiveId, caseIdArg] = args;
  if (!hiveId || !caseIdArg) fail("Missing arguments.");
  const caseId = safeCaseId(caseIdArg);
  const caseKey = loadCase(caseId);
  const packId = typeof caseKey.packId === "string" ? caseKey.packId : "";
  const packVersion = typeof caseKey.packVersion === "string" ? caseKey.packVersion : "";
  if (!packId || !packVersion) fail("The case file needs packId and packVersion.");
  const packSource = loadPackSource(packId, packVersion);

  loadEnvLocal();
  const url = process.env.SUPABASE_URL?.trim() || process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
  const key =
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_KEY?.trim() ||
    "";
  if (!url || !key) fail("Set SUPABASE_URL and SUPABASE_SECRET_KEY in apps/web/.env.local or the environment.");

  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const db = client.schema("hive");

  const revisionResult = await db
    .from("study_revisions")
    .select("id,revision_number,processing_run_id,investigation")
    .eq("hive_id", hiveId)
    .order("revision_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (revisionResult.error) fail(`study_revisions: ${revisionResult.error.message}`);
  const revision = revisionResult.data as Row | null;

  const fileNameBySourceDocumentId = new Map<string, string>();
  const sourceDocumentIdByFactId = new Map<string, string>();
  let reportText: string | null = null;
  let reportId: string | null = null;

  if (revision) {
    const documentsResult = await db.from("source_documents").select("id,original_filename").eq("case_id", hiveId).limit(1000);
    if (documentsResult.error) fail(`source_documents: ${documentsResult.error.message}`);
    for (const row of (documentsResult.data ?? []) as Row[]) {
      const id = typeof row.id === "string" ? row.id : "";
      const name = typeof row.original_filename === "string" ? row.original_filename : "";
      if (id && name) fileNameBySourceDocumentId.set(id.toLowerCase(), name);
    }

    const runId = typeof revision.processing_run_id === "string" ? revision.processing_run_id : "";
    if (runId) {
      const runResult = await db.from("processing_runs").select("source_snapshot").eq("id", runId).maybeSingle();
      if (runResult.error) fail(`processing_runs: ${runResult.error.message}`);
      const snapshot = snapshotNames((runResult.data as Row | null)?.source_snapshot);
      for (const [id, name] of snapshot) if (!fileNameBySourceDocumentId.has(id)) fileNameBySourceDocumentId.set(id, name);
    }

    const extractionResult = await db
      .from("doc_extractions")
      .select("source_document_id,extraction,created_at")
      .eq("hive_id", hiveId)
      .order("created_at", { ascending: false })
      .limit(1000);
    if (extractionResult.error) fail(`doc_extractions: ${extractionResult.error.message}`);
    const seenDocuments = new Set<string>();
    for (const row of (extractionResult.data ?? []) as Row[]) {
      const documentId = typeof row.source_document_id === "string" ? row.source_document_id.trim() : "";
      if (!documentId || seenDocuments.has(documentId.toLowerCase())) continue;
      seenDocuments.add(documentId.toLowerCase());
      const extraction = row.extraction;
      const named =
        extraction && typeof extraction === "object" && typeof (extraction as { fileName?: unknown }).fileName === "string"
          ? (extraction as { fileName: string }).fileName.trim()
          : "";
      if (named && !fileNameBySourceDocumentId.has(documentId.toLowerCase())) {
        fileNameBySourceDocumentId.set(documentId.toLowerCase(), named);
      }
      for (const factId of factIds(extraction)) sourceDocumentIdByFactId.set(factId.toLowerCase(), documentId);
    }

    const reportResult = await db
      .from("reports")
      .select("id,title,view,created_at")
      .eq("hive_id", hiveId)
      .eq("audience", "CUSTOMER")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (reportResult.error) fail(`reports: ${reportResult.error.message}`);
    const report = reportResult.data as Row | null;
    if (report) {
      reportId = typeof report.id === "string" ? report.id : null;
      const title = typeof report.title === "string" ? report.title : "";
      const body = prose(report.view);
      const text = [title, body].filter((part) => part.trim() !== "").join("\n").trim();
      reportText = text === "" ? null : text;
    }
  }

  const study = asStudy(revision?.investigation);
  const scored = scoreCase({
    caseKey,
    packSource,
    study,
    fileNameBySourceDocumentId,
    sourceDocumentIdByFactId,
    customerReportText: reportText,
  });
  const runDir = join(CASES_ROOT, caseId, timestamp());
  mkdirSync(runDir, { recursive: true });
  const saved = {
    meta: {
      hiveId,
      caseId,
      studyRevisionId: typeof revision?.id === "string" ? revision.id : null,
      revisionNumber: typeof revision?.revision_number === "number" ? revision.revision_number : null,
      reportId,
      scoredAt: new Date().toISOString(),
    },
    ...scored,
  };
  writeFileSync(join(runDir, "study.json"), `${JSON.stringify(study, null, 2)}\n`);
  writeFileSync(join(runDir, "score.json"), `${JSON.stringify(saved, null, 2)}\n`);
  writeFileSync(join(runDir, "SCORE.md"), scoreMarkdown(caseId, scored));
  console.log(oneLine(scored));
  console.log(runDir);
}

await main();
