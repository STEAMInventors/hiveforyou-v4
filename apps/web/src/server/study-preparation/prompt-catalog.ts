import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  DOMAIN_INVESTIGATION_PROMPT_ID,
  DOMAIN_INVESTIGATION_PROMPT_V2_ID,
  FIELD_MAPPING_PROMPT_ID,
  PLANNER_TASK_PROMPT_IDS,
  READ_STUDY_CASE_PROMPT_ID,
  READ_STUDY_CASE_PROMPT_ID_V2,
  READ_STUDY_READER_PROMPT_ID,
  READ_STUDY_READER_PROMPT_ID_V2,
  TABLE_EXTRACT_PROMPT_ID,
  TABLE_SPEC_PROMPT_ID,
  WRITER_SEMANTIC_REVIEW_PROMPT_ID,
  type PlannerCompletionTask,
  type PreparationPlannerTask,
} from "@hiveforyou/contracts";

/**
 * Loads the versioned preparation prompts from the repository `prompts/` folder (bundled with the
 * route through `outputFileTracingIncludes`). Each file is digested at load time over its LF-normalized
 * text, so the digest does not depend on the checkout's line endings.
 */

export const STUDY_PREVIEW_PROMPT_ID = "hive-study-preview/1";
export const STUDY_PREVIEW_PROMPT_VERSION = "1";

const PROMPT_FILES: Record<PreparationPlannerTask, string> = {
  intent: "hive-intent/HiveForYou-Intent-v1.md",
  domain: "hive-domain/HiveForYou-Domain-v1.md",
  intelligence: "hive-intent-intelligence/HiveForYou-Intent-Intelligence-v1.md",
};
const STUDY_TEMPLATE_FILE = "hive-study/HiveForYou-Study-Preview-v1.md";
const OUTPUT_SCHEMA_FILE = "hive-study/hive.study-investigation-1.schema.json";
const WRITER_PROMPT_FILE = "hive-writer/HiveForYou-Writer-v1.md";
const WRITER_SEMANTIC_REVIEW_PROMPT_FILE = "hive-writer/HiveForYou-Writer-Semantic-Review-v1.md";
const WRITER_SCHEMA_FILE = "hive-writer/hive.writer-report-1.schema.json";
const EXTRACT_PROMPT_FILE = "hive-extract/HiveForYou-Extract-v1.md";
const TABLE_EXTRACT_PROMPT_FILE = "hive-table-extract/HiveForYou-TableExtract-v1.md";
const TABLE_SPEC_PROMPT_FILE = "hive-table-spec/HiveForYou-TableSpec-v1.md";
const CANONICALIZE_PROMPT_FILE = "hive-canonicalize/HiveForYou-Canonicalize-v1.md";
const CANONICALIZE_PROMPT_V2_FILE = "hive-canonicalize/HiveForYou-Canonicalize-v2.md";
const CANONICALIZE_PROMPT_V3_FILE = "hive-canonicalize/HiveForYou-Canonicalize-v3.md";
const READ_STUDY_CASE_PROMPT_V1_FILE = "hive-read-study/HiveForYou-ReadStudy-Case-v1.md";
const READ_STUDY_READER_PROMPT_V1_FILE = "hive-read-study/HiveForYou-ReadStudy-Reader-v1.md";
const READ_STUDY_CASE_PROMPT_FILE = "hive-read-study/HiveForYou-ReadStudy-Case-v2.md";
const READ_STUDY_READER_PROMPT_FILE = "hive-read-study/HiveForYou-ReadStudy-Reader-v2.md";
const FIELD_MAPPING_PROMPT_FILE = "hive-field-mapping/HiveForYou-Field-Mapping-v1.md";
const DOMAIN_INVESTIGATION_PROMPT_FILE = "hive-domain-investigation/HiveForYou-Domain-Investigation-v1.md";
const DOMAIN_INVESTIGATION_PROMPT_V2_FILE = "hive-domain-investigation/HiveForYou-Domain-Investigation-v2.md";
const WRITE_PROMPT_FILE = "hive-write/HiveForYou-Write-v1.md";
const WRITE_PROMPT_V2_FILE = "hive-write/HiveForYou-Write-v2.md";
const WRITE_PROMPT_V3_FILE = "hive-write/HiveForYou-Write-v3.md";
const WRITE_PROMPT_V4_FILE = "hive-write/HiveForYou-Write-v4.md";
const WRITE_PROMPT_V5_FILE = "hive-write/HiveForYou-Write-v5.md";
const WRITE_PROMPT_V6_FILE = "hive-write/HiveForYou-Write-v6.md";
const WRITE_PROMPT_V7_FILE = "hive-write/HiveForYou-Write-v7.md";
const JUDGMENT_CHECK_PROMPT_FILE = "hive-judgment-check/HiveForYou-JudgmentCheck-v2.md";

export type PlannerPrompt = {
  readonly task: PlannerCompletionTask;
  readonly id: string;
  readonly digest: string;
  readonly systemPrompt: string;
};

export type WriterPrompt = {
  readonly task: "writer";
  readonly id: string;
  readonly digest: string;
  readonly systemPrompt: string;
  readonly schemaDigest: string;
};

export type WriterSemanticReviewPrompt = {
  readonly task: "writer";
  readonly id: typeof WRITER_SEMANTIC_REVIEW_PROMPT_ID;
  readonly digest: string;
  readonly systemPrompt: string;
};

/** `hive-extract/1`: System section as the system prompt, User (template) section rendered per call. */
export type ExtractPrompt = PlannerPrompt & { readonly task: "extract"; readonly userTemplate: string };

/** `hive-table-extract/1`: System section as the system prompt, User (template) section rendered per part. */
export type TableExtractPrompt = PlannerPrompt & { readonly task: "table_extract"; readonly userTemplate: string };

/** `hive-table-spec/1`: System section as the system prompt, User (template) section rendered per draft. */
export type TableSpecPrompt = PlannerPrompt & { readonly task: "table_spec"; readonly userTemplate: string };

/** `hive-canonicalize/1`: System and Output sections joined as the system prompt; the case goes in the user payload. */
export type CanonicalizePrompt = PlannerPrompt & { readonly task: "canonicalize" };

/** `hive-write/1`: System and Output sections joined as the system prompt; the case goes in the user payload. */
export type WritePrompt = PlannerPrompt & { readonly task: "write" };

/** `hive-judgment-check/2`: one call per report after the writer returns. `/1` stays accepted on the planner. */
export type JudgmentCheckPrompt = PlannerPrompt & { readonly task: "judgment_check" };

export type PromptCatalog = {
  readonly planner: Record<PreparationPlannerTask, PlannerPrompt>;
  readonly extract: ExtractPrompt;
  readonly tableExtract: TableExtractPrompt;
  readonly tableSpec: TableSpecPrompt;
  readonly canonicalize: CanonicalizePrompt;
  readonly canonicalizeV2: CanonicalizePrompt;
  readonly canonicalizeV3: CanonicalizePrompt;
  readonly readStudyCase: CanonicalizePrompt;
  readonly readStudyReader: CanonicalizePrompt;
  readonly fieldMapping: CanonicalizePrompt;
  readonly investigation: CanonicalizePrompt;
  /** Pinned 0.5.0 investigation. `investigation` stays `hive.domain-investigation/1`. */
  readonly investigationV2: CanonicalizePrompt;
  readonly write: WritePrompt;
  readonly writeV2: WritePrompt;
  readonly writeV3: WritePrompt;
  readonly writeV4: WritePrompt;
  readonly writeV5: WritePrompt;
  readonly writeV6: WritePrompt;
  readonly writeV7: WritePrompt;
  readonly judgmentCheck: JudgmentCheckPrompt;
  readonly studyTemplate: { readonly id: string; readonly version: string; readonly digest: string; readonly text: string };
  readonly outputSchema: { readonly digest: string; readonly text: string };
  readonly writer: WriterPrompt;
  readonly writerSemanticReview: WriterSemanticReviewPrompt;
};

export function sha256Digest(text: string): string {
  return `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`;
}

function normalize(text: string): string {
  return text.replace(/\r\n/g, "\n");
}

/** Text between `## <heading>` and the next `---` rule or `## ` heading (or end of file). */
export function extractSection(markdown: string, heading: string, untilEnd = false): string {
  const lines = normalize(markdown).split("\n");
  const start = lines.findIndex((line) => line.trim() === `## ${heading}`);
  if (start < 0) {
    throw new Error(`prompt_section_missing:${heading}`);
  }
  const body = lines.slice(start + 1);
  const end = untilEnd ? -1 : body.findIndex((line) => line.trim() === "---" || line.startsWith("## "));
  const section = (end < 0 ? body : body.slice(0, end)).join("\n").trim();
  if (!section) {
    throw new Error(`prompt_section_empty:${heading}`);
  }
  return section;
}

const PROMPTS_ROOT_CANDIDATES = (cwd: string): readonly string[] =>
  [path.join(cwd, "../../prompts"), path.join(cwd, "prompts")] as const;

/** Resolves the repo `prompts/` root for `cwd`, requiring `relativePath` to exist under a candidate. */
export function resolvePromptsRoot(relativePath: string, cwd: string = process.cwd()): string {
  for (const candidate of PROMPTS_ROOT_CANDIDATES(cwd)) {
    if (existsSync(path.join(candidate, relativePath))) {
      return candidate;
    }
  }
  throw new Error(`prompt_file_missing:${relativePath}`);
}

function promptsRoot(cwd: string): string {
  return resolvePromptsRoot(STUDY_TEMPLATE_FILE, cwd);
}

function readPromptId(markdown: string, expectedId: string): void {
  const escaped = expectedId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`Prompt id:\\s*\`${escaped}\``, "i"),
    new RegExp(`\\*\\*Prompt ID:\\*\\*\\s*\`${escaped}\``, "i"),
  ];
  if (!patterns.some((pattern) => pattern.test(markdown))) {
    throw new Error(`prompt_id_mismatch:${expectedId}`);
  }
}

/** Intent analysis prompt uses numbered sections instead of `## System`. */
export function extractIntentAnalysisSystemPrompt(markdown: string): string {
  const normalized = normalize(markdown);
  const start = normalized.indexOf("## 1. Your job");
  if (start < 0) {
    throw new Error("prompt_section_missing:intent");
  }
  const exampleStart = normalized.indexOf("## 7. Example");
  const finalStart = normalized.indexOf("## 8. Final self-check");
  const beforeExample = exampleStart >= 0 ? normalized.slice(start, exampleStart).trim() : normalized.slice(start).trim();
  const finalCheck = finalStart >= 0 ? normalized.slice(finalStart).trim() : "";
  const combined = finalCheck ? `${beforeExample}\n\n${finalCheck}` : beforeExample;
  if (!combined) {
    throw new Error("prompt_section_empty:intent");
  }
  return combined;
}

export function buildPromptCatalog(readText: (relativePath: string) => string): PromptCatalog {
  const planner = {} as Record<PreparationPlannerTask, PlannerPrompt>;
  for (const task of Object.keys(PROMPT_FILES) as PreparationPlannerTask[]) {
    const file = normalize(readText(PROMPT_FILES[task]));
    const expectedId = PLANNER_TASK_PROMPT_IDS[task];
    readPromptId(file, expectedId);
    planner[task] = {
      task,
      id: expectedId,
      digest: sha256Digest(file),
      systemPrompt: task === "intent" ? extractIntentAnalysisSystemPrompt(file) : extractSection(file, "System"),
    };
  }
  const template = normalize(readText(STUDY_TEMPLATE_FILE));
  if (!template.includes(`Prompt id: \`${STUDY_PREVIEW_PROMPT_ID}\``)) {
    throw new Error("prompt_id_mismatch:study");
  }
  const schema = normalize(readText(OUTPUT_SCHEMA_FILE));
  const writerFile = normalize(readText(WRITER_PROMPT_FILE));
  readPromptId(writerFile, PLANNER_TASK_PROMPT_IDS.writer);
  const writerSemanticReviewFile = normalize(readText(WRITER_SEMANTIC_REVIEW_PROMPT_FILE));
  readPromptId(writerSemanticReviewFile, WRITER_SEMANTIC_REVIEW_PROMPT_ID);
  const writerSchema = normalize(readText(WRITER_SCHEMA_FILE));
  const extractFile = normalize(readText(EXTRACT_PROMPT_FILE));
  readPromptId(extractFile, PLANNER_TASK_PROMPT_IDS.extract);
  const tableExtractFile = normalize(readText(TABLE_EXTRACT_PROMPT_FILE));
  readPromptId(tableExtractFile, TABLE_EXTRACT_PROMPT_ID);
  const tableSpecFile = normalize(readText(TABLE_SPEC_PROMPT_FILE));
  readPromptId(tableSpecFile, TABLE_SPEC_PROMPT_ID);
  const canonicalizeFile = normalize(readText(CANONICALIZE_PROMPT_FILE));
  readPromptId(canonicalizeFile, PLANNER_TASK_PROMPT_IDS.canonicalize);
  const canonicalizeV2File = normalize(readText(CANONICALIZE_PROMPT_V2_FILE));
  readPromptId(canonicalizeV2File, "hive-canonicalize/2");
  const canonicalizeV3File = normalize(readText(CANONICALIZE_PROMPT_V3_FILE));
  readPromptId(canonicalizeV3File, "hive-canonicalize/3");
  readPromptId(normalize(readText(READ_STUDY_CASE_PROMPT_V1_FILE)), READ_STUDY_CASE_PROMPT_ID);
  readPromptId(normalize(readText(READ_STUDY_READER_PROMPT_V1_FILE)), READ_STUDY_READER_PROMPT_ID);
  const readStudyCaseFile = normalize(readText(READ_STUDY_CASE_PROMPT_FILE));
  readPromptId(readStudyCaseFile, READ_STUDY_CASE_PROMPT_ID_V2);
  const readStudyReaderFile = normalize(readText(READ_STUDY_READER_PROMPT_FILE));
  readPromptId(readStudyReaderFile, READ_STUDY_READER_PROMPT_ID_V2);
  const fieldMappingFile = normalize(readText(FIELD_MAPPING_PROMPT_FILE));
  readPromptId(fieldMappingFile, FIELD_MAPPING_PROMPT_ID);
  const investigationFile = normalize(readText(DOMAIN_INVESTIGATION_PROMPT_FILE));
  readPromptId(investigationFile, DOMAIN_INVESTIGATION_PROMPT_ID);
  const investigationV2File = normalize(readText(DOMAIN_INVESTIGATION_PROMPT_V2_FILE));
  readPromptId(investigationV2File, DOMAIN_INVESTIGATION_PROMPT_V2_ID);
  const writeFile = normalize(readText(WRITE_PROMPT_FILE));
  readPromptId(writeFile, PLANNER_TASK_PROMPT_IDS.write);
  const writeV2File = normalize(readText(WRITE_PROMPT_V2_FILE));
  readPromptId(writeV2File, "hive-write/2");
  const writeV3File = normalize(readText(WRITE_PROMPT_V3_FILE));
  readPromptId(writeV3File, "hive-write/3");
  const writeV4File = normalize(readText(WRITE_PROMPT_V4_FILE));
  readPromptId(writeV4File, "hive-write/4");
  const writeV5File = normalize(readText(WRITE_PROMPT_V5_FILE));
  readPromptId(writeV5File, "hive-write/5");
  const writeV6File = normalize(readText(WRITE_PROMPT_V6_FILE));
  readPromptId(writeV6File, "hive-write/6");
  const writeV7File = normalize(readText(WRITE_PROMPT_V7_FILE));
  readPromptId(writeV7File, "hive-write/7");
  const judgmentCheckFile = normalize(readText(JUDGMENT_CHECK_PROMPT_FILE));
  readPromptId(judgmentCheckFile, "hive-judgment-check/2");
  return {
    planner,
    extract: {
      task: "extract",
      id: PLANNER_TASK_PROMPT_IDS.extract,
      digest: sha256Digest(extractFile),
      systemPrompt: extractSection(extractFile, "System"),
      userTemplate: extractSection(extractFile, "User (template)", true),
    },
    tableExtract: {
      task: "table_extract",
      id: TABLE_EXTRACT_PROMPT_ID,
      digest: sha256Digest(tableExtractFile),
      systemPrompt: extractSection(tableExtractFile, "System"),
      userTemplate: extractSection(tableExtractFile, "User (template)", true),
    },
    tableSpec: {
      task: "table_spec",
      id: TABLE_SPEC_PROMPT_ID,
      digest: sha256Digest(tableSpecFile),
      systemPrompt: extractSection(tableSpecFile, "System"),
      userTemplate: extractSection(tableSpecFile, "User (template)", true),
    },
    canonicalize: {
      task: "canonicalize",
      id: PLANNER_TASK_PROMPT_IDS.canonicalize,
      digest: sha256Digest(canonicalizeFile),
      systemPrompt: `${extractSection(canonicalizeFile, "System")}\n\n${extractSection(canonicalizeFile, "Output", true)}`,
    },
    canonicalizeV2: {
      task: "canonicalize",
      id: "hive-canonicalize/2",
      digest: sha256Digest(canonicalizeV2File),
      systemPrompt: `${extractSection(canonicalizeV2File, "System")}\n\n${extractSection(canonicalizeV2File, "Output", true)}`,
    },
    canonicalizeV3: {
      task: "canonicalize",
      id: "hive-canonicalize/3",
      digest: sha256Digest(canonicalizeV3File),
      systemPrompt: `${extractSection(canonicalizeV3File, "System")}\n\n${extractSection(canonicalizeV3File, "Output", true)}`,
    },
    readStudyCase: {
      task: "canonicalize",
      id: READ_STUDY_CASE_PROMPT_ID_V2,
      digest: sha256Digest(readStudyCaseFile),
      systemPrompt: `${extractSection(readStudyCaseFile, "System")}\n\n${extractSection(readStudyCaseFile, "Output", true)}`,
    },
    readStudyReader: {
      task: "canonicalize",
      id: READ_STUDY_READER_PROMPT_ID_V2,
      digest: sha256Digest(readStudyReaderFile),
      systemPrompt: `${extractSection(readStudyReaderFile, "System")}\n\n${extractSection(readStudyReaderFile, "Output", true)}`,
    },
    fieldMapping: {
      task: "canonicalize",
      id: FIELD_MAPPING_PROMPT_ID,
      digest: sha256Digest(fieldMappingFile),
      systemPrompt: `${extractSection(fieldMappingFile, "System")}\n\n${extractSection(fieldMappingFile, "Output", true)}`,
    },
    investigation: {
      task: "canonicalize",
      id: DOMAIN_INVESTIGATION_PROMPT_ID,
      digest: sha256Digest(investigationFile),
      systemPrompt: `${extractSection(investigationFile, "System")}\n\n${extractSection(investigationFile, "Output", true)}`,
    },
    investigationV2: {
      task: "canonicalize",
      id: DOMAIN_INVESTIGATION_PROMPT_V2_ID,
      digest: sha256Digest(investigationV2File),
      systemPrompt: `${extractSection(investigationV2File, "System")}\n\n${extractSection(investigationV2File, "Output", true)}`,
    },
    write: {
      task: "write",
      id: PLANNER_TASK_PROMPT_IDS.write,
      digest: sha256Digest(writeFile),
      systemPrompt: `${extractSection(writeFile, "System")}\n\n${extractSection(writeFile, "Output", true)}`,
    },
    writeV2: {
      task: "write",
      id: "hive-write/2",
      digest: sha256Digest(writeV2File),
      systemPrompt: `${extractSection(writeV2File, "System")}\n\n${extractSection(writeV2File, "Output", true)}`,
    },
    writeV3: {
      task: "write",
      id: "hive-write/3",
      digest: sha256Digest(writeV3File),
      systemPrompt: `${extractSection(writeV3File, "System")}\n\n${extractSection(writeV3File, "Output", true)}`,
    },
    writeV4: {
      task: "write",
      id: "hive-write/4",
      digest: sha256Digest(writeV4File),
      systemPrompt: `${extractSection(writeV4File, "System")}\n\n${extractSection(writeV4File, "Output", true)}`,
    },
    writeV5: {
      task: "write",
      id: "hive-write/5",
      digest: sha256Digest(writeV5File),
      systemPrompt: `${extractSection(writeV5File, "System")}\n\n${extractSection(writeV5File, "Output", true)}`,
    },
    writeV6: {
      task: "write",
      id: "hive-write/6",
      digest: sha256Digest(writeV6File),
      systemPrompt: `${extractSection(writeV6File, "System")}\n\n${extractSection(writeV6File, "Output", true)}`,
    },
    writeV7: {
      task: "write",
      id: "hive-write/7",
      digest: sha256Digest(writeV7File),
      systemPrompt: `${extractSection(writeV7File, "System")}\n\n${extractSection(writeV7File, "Output", true)}`,
    },
    judgmentCheck: {
      task: "judgment_check",
      id: "hive-judgment-check/2",
      digest: sha256Digest(judgmentCheckFile),
      systemPrompt: `${extractSection(judgmentCheckFile, "System")}\n\n${extractSection(judgmentCheckFile, "Output", true)}`,
    },
    writer: {
      task: "writer",
      id: PLANNER_TASK_PROMPT_IDS.writer,
      digest: sha256Digest(writerFile),
      systemPrompt: extractSection(writerFile, "System"),
      schemaDigest: sha256Digest(writerSchema),
    },
    writerSemanticReview: {
      task: "writer",
      id: WRITER_SEMANTIC_REVIEW_PROMPT_ID,
      digest: sha256Digest(writerSemanticReviewFile),
      systemPrompt: extractSection(writerSemanticReviewFile, "System"),
    },
    studyTemplate: {
      id: STUDY_PREVIEW_PROMPT_ID,
      version: STUDY_PREVIEW_PROMPT_VERSION,
      digest: sha256Digest(template),
      text: extractSection(template, "Template", true),
    },
    outputSchema: { digest: sha256Digest(schema), text: schema },
  };
}

let cached: PromptCatalog | null = null;

export function resetPromptCatalogCache(): void {
  cached = null;
}

export function loadPromptCatalog(cwd: string = process.cwd()): PromptCatalog {
  if (!cached) {
    const root = promptsRoot(cwd);
    cached = buildPromptCatalog((relativePath) => readFileSync(path.join(root, relativePath), "utf8"));
  }
  return cached;
}
