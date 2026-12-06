// Runs hive-table-extract/1 over one corpus and one table template.
// Usage: npm run table-extract -- <corpus-id> <template-id> [--case-date YYYY-MM-DD] [run-timestamp]
// Needs PLANNER_BASE_URL and PLANNER_SERVICE_TOKEN. Page text is the committed unpdf text under pages/.

import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import {
  assembleTable,
  planTableParts,
  renderPageRange,
  validateTableAnswer,
  validateTableSpec,
  verifyTableAnswer,
  type TablePart,
  type TableSpec,
} from "@hiveforyou/contracts";

import { renderTableExtractUserMessage } from "../apps/web/src/server/tables/render-table-extract";
import { callPlanner, loadPlannerServiceConfig } from "../apps/web/src/server/study-preparation/planner-client";
import { loadPromptCatalog } from "../apps/web/src/server/study-preparation/prompt-catalog";
import { scoreTable } from "../eval/tables/score-table";

const ROOT = resolve(import.meta.dirname, "..");
const RETRY_NOTE = "\n\nYour previous answer could not be used (${reason}). Return only the JSON object described in the instructions, with no text before or after it.";
const CONCURRENCY = 2;

type Page = { pageNumber: number; text: string };
type Doc = { id: string; fileName: string; pages: Page[] };
type CallRecord = {
  documentId: string;
  pageRange: string;
  attempt: number;
  outcome: string;
  inputTokens: number | null;
  outputTokens: number | null;
  latencyMs: number;
  finishReason: string | null;
  droppedByReason: Record<string, number>;
};

function fail(message: string): never {
  console.error(message);
  console.error("Usage: npm run table-extract -- <corpus-id> <template-id> [--case-date YYYY-MM-DD] [run-timestamp]");
  process.exit(2);
}

function timestamp(): string {
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}${two(d.getMinutes())}`;
}

function loadDocs(corpusId: string): Doc[] {
  const dir = join(ROOT, "eval", "corpora", corpusId, "pages");
  const names = readdirSync(dir).filter((name) => name.endsWith(".txt"));
  const stems = [...new Set(names.map((name) => name.replace(/\.p\d+\.txt$/, "")))].sort();
  return stems.map((stem) => ({
    id: stem,
    fileName: `${stem}.pdf`,
    pages: names
      .filter((name) => name.startsWith(`${stem}.p`))
      .map((name) => ({ pageNumber: Number(/\.p(\d+)\.txt$/.exec(name)![1]), text: readFileSync(join(dir, name), "utf8") }))
      .sort((a, b) => a.pageNumber - b.pageNumber),
  }));
}

function codeOf(error: unknown): string {
  if (typeof error === "object" && error !== null && "errorCode" in error && typeof error.errorCode === "string") return error.errorCode;
  return "error";
}

const args = process.argv.slice(2);
let caseDate: string | null = null;
const positional: string[] = [];
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index]!;
  if (arg === "--case-date") {
    caseDate = args[index + 1] ?? null;
    index += 1;
    continue;
  }
  positional.push(arg);
}
const [corpusId, templateId, runStamp] = positional;
if (!corpusId || !templateId) fail("Missing corpus id or template id.");
if (caseDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(caseDate)) fail("case date must be YYYY-MM-DD.");

const specResult = validateTableSpec(JSON.parse(readFileSync(join(ROOT, "eval", "tables", "templates", `${templateId}.json`), "utf8")));
if (!specResult.ok) fail(specResult.errors.join("\n"));
const spec: TableSpec = specResult.value;
const docs = loadDocs(corpusId);
const catalog = loadPromptCatalog(ROOT);
const correlationId = randomUUID();
const processingRunId = randomUUID();
let plannerConfig: ReturnType<typeof loadPlannerServiceConfig>;
try {
  plannerConfig = loadPlannerServiceConfig(process.env, correlationId);
} catch {
  fail("PLANNER_BASE_URL and PLANNER_SERVICE_TOKEN must be set.");
}
const planner = { getConfig: () => plannerConfig };

type Job = { doc: Doc; pages: Page[]; pageRange: string };
const jobs: Job[] = [];
for (const doc of docs) {
  for (const part of planTableParts(doc.pages, spec.pageBatch)) jobs.push({ doc, pages: [...part.pages], pageRange: part.pageRange });
}

const calls: CallRecord[] = [];
const parts: TablePart[] = [];
let cursor = 0;
async function worker(): Promise<void> {
  while (cursor < jobs.length) {
    const job = jobs[cursor]!;
    cursor += 1;
    const shown = renderPageRange({ pageRange: job.pageRange, pages: job.pages }, job.doc.pages.length);
    const message = renderTableExtractUserMessage(catalog.tableExtract.userTemplate, spec, {
      fileName: job.doc.fileName,
      documentId: job.doc.id,
      pageRange: shown,
      pageCount: job.doc.pages.length,
      pages: job.pages,
    });
    let note = "";
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const result = await callPlanner(planner, {
          prompt: catalog.tableExtract,
          userPayload: { message: message + note },
          correlationId,
          processingRunId,
          forceAsyncJob: true,
        });
        const validated = validateTableAnswer(result.contentJson, spec, job.pages.map((page) => page.pageNumber));
        if (!validated.ok) {
          calls.push({
            documentId: job.doc.id,
            pageRange: job.pageRange,
            attempt,
            outcome: validated.reason,
            inputTokens: result.usage.promptTokens,
            outputTokens: result.usage.completionTokens,
            latencyMs: result.latencyMs,
            finishReason: result.finishReason,
            droppedByReason: {},
          });
          note = RETRY_NOTE.replace("${reason}", validated.reason);
          continue;
        }
        const verified = verifyTableAnswer(validated.value, spec, job.pages, { id: job.doc.id, fileName: job.doc.fileName }, job.pageRange, validated.malformed);
        parts.push(verified.part);
        calls.push({
          documentId: job.doc.id,
          pageRange: job.pageRange,
          attempt,
          outcome: "ok",
          inputTokens: result.usage.promptTokens,
          outputTokens: result.usage.completionTokens,
          latencyMs: result.latencyMs,
          finishReason: result.finishReason,
          droppedByReason: verified.stats.droppedByReason,
        });
        break;
      } catch (error) {
        calls.push({
          documentId: job.doc.id,
          pageRange: job.pageRange,
          attempt,
          outcome: codeOf(error),
          inputTokens: null,
          outputTokens: null,
          latencyMs: 0,
          finishReason: null,
          droppedByReason: {},
        });
        note = RETRY_NOTE.replace("${reason}", codeOf(error));
      }
    }
  }
}
await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, () => worker()));

const table = assembleTable(spec, caseDate, docs.map((doc) => ({ documentId: doc.id, fileName: doc.fileName, totalPages: doc.pages.length })), parts);
const goldenPath = join(ROOT, "eval", "corpora", corpusId, "tables", `${templateId}.golden.json`);
const golden = JSON.parse(readFileSync(goldenPath, "utf8"));
const cellsProposed = parts.reduce((sum, part) => sum + part.stats.cellsProposed, 0);
const cellsKept = parts.reduce((sum, part) => sum + part.stats.cellsKept, 0);
const score = scoreTable(table, golden, { cellsProposed, cellsKept });
const runDir = join(ROOT, "eval", "runs", runStamp ?? timestamp(), corpusId, "tables");
mkdirSync(runDir, { recursive: true });
writeFileSync(join(runDir, `${templateId}.json`), JSON.stringify(table, null, 2) + "\n");
writeFileSync(join(runDir, `${templateId}.calls.json`), JSON.stringify(calls, null, 2) + "\n");
writeFileSync(join(runDir, `${templateId}.score.json`), JSON.stringify(score, null, 2) + "\n");
const keep = score.quoteKeepRate === null ? "n/a" : score.quoteKeepRate.toFixed(3);
console.log(
  `${templateId}  rows ${score.rowsFound}/${score.rowsExpected} extra ${score.rowsExtra}  cells ${score.cellsCorrect}/${score.cellsAsserted}  conflicts ${score.conflictsFound}/${score.conflictsExpected}  totals ${score.totalsEqual ? "equal" : "differ"}  quote keep ${keep}`,
);
console.log(`wrote ${runDir}`);
process.exit(0);
