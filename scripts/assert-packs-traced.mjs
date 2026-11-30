#!/usr/bin/env node
/**
 * Fails when Next output file tracing did not bundle repo-root packs/*.md,
 * assistant prompt files, and every JSON file of each published catalog edition
 * into serverless routes that call the pack loader or assistant prompt loader.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverDir = path.join(root, "apps/web/.next/server");
const catalogFile = path.join(root, "packs", "published", "domain-pack-catalog.json");
const packsRoot = path.join(root, "packs");

/** Route path segments (under `app/`) that must trace packs and assistant prompt — keep in sync with pack/prompt loaders */
const ROUTE_PATH_MARKERS = [
  "hives/[hiveId]/study/page",
  "hives/[hiveId]/reports/page",
  "hives/[hiveId]/documents/page",
  "hives/[hiveId]/findings/page",
  "hives/[hiveId]/audit/page",
  "hives/[hiveId]/board/page",
  "hives/new-client/page",
  "hives/page",
  "api/internal/workflow/route",
  "api/internal/workflow-recovery/route",
  "api/v1/hives/[hiveId]/messages/route",
  "api/v1/hives/[hiveId]/reports/route",
  "api/v1/hives/[hiveId]/study-preparation/rebuild/route",
  "api/v1/hives/[hiveId]/study-preparation/route",
  "examples/[packId]/page",
];

const packPattern = /(^|[\\/])packs([\\/]archive)?[\\/].+\.md$/i;
const examplePattern = /(^|[\\/])packs[\\/]examples[\\/]/i;
const assistantPromptPattern = /(^|[\\/])prompts[\\/]hive-assistant-reply[\\/]v[23]\.md$/i;

/**
 * Catalog `directory` values are relative to `packs/` and use forward slashes.
 * @param {unknown} edition
 * @returns {string}
 */
export function catalogDirectory(edition) {
  const raw = edition && typeof edition === "object" && "directory" in edition ? edition.directory : "";
  const directory = typeof raw === "string" ? raw.replace(/\\/g, "/").replace(/\/+$/, "") : "";
  const parts = directory.split("/");
  if (
    !directory ||
    parts.some((part) => part === "" || part === "." || part === "..") ||
    path.win32.isAbsolute(directory) ||
    path.posix.isAbsolute(directory)
  ) {
    throw new Error(`invalid catalog directory: ${String(raw)}`);
  }
  return directory;
}

/**
 * Compare catalog edition JSON with a Next trace file list.
 * A directory omitted from `jsonNamesByDirectory` is reported as `packs/<directory>`.
 * @param {{ editions?: unknown[] }} catalog
 * @param {Readonly<Record<string, readonly string[]>>} jsonNamesByDirectory
 * @param {readonly string[]} tracedFiles
 * @returns {string[]} repo-relative paths absent from the trace
 */
export function missingCatalogJsonInTrace(catalog, jsonNamesByDirectory, tracedFiles) {
  if (!catalog || !Array.isArray(catalog.editions)) {
    throw new Error("domain-pack-catalog editions must be an array");
  }
  /** @type {string[]} */
  const required = [];
  const seen = new Set();
  for (const edition of catalog.editions) {
    const directory = catalogDirectory(edition);
    const names = Object.prototype.hasOwnProperty.call(jsonNamesByDirectory, directory)
      ? jsonNamesByDirectory[directory]
      : null;
    const paths = names
      ? names.map((name) => `packs/${directory}/${name}`)
      : [`packs/${directory}`];
    for (const catalogPath of paths) {
      if (seen.has(catalogPath)) continue;
      seen.add(catalogPath);
      required.push(catalogPath);
    }
  }
  const normalizedTraced = tracedFiles.map((file) => String(file).replace(/\\/g, "/"));
  return required.filter(
    (catalogPath) =>
      !normalizedTraced.some((traced) => traced === catalogPath || traced.endsWith(`/${catalogPath}`)),
  );
}

/** @param {string} dir @param {string[]} acc */
function collectNftJson(dir, acc) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      collectNftJson(full, acc);
      continue;
    }
    if (name.endsWith(".nft.json")) acc.push(full);
  }
}

/** @param {string} nftPath */
function routeMarkerForNft(nftPath) {
  const normalized = nftPath.split(path.sep).join("/");
  const appIdx = normalized.indexOf("/app/");
  if (appIdx < 0) return null;
  const afterApp = normalized.slice(appIdx + "/app/".length);
  return ROUTE_PATH_MARKERS.find((marker) => afterApp.startsWith(`${marker}.`)) ?? null;
}

/** @param {string[]} files */
function traceHasPack(files) {
  return files.some((traced) => packPattern.test(traced));
}

export function traceHasExamples(files) {
  return files.some((traced) => examplePattern.test(traced));
}

/** @param {string[]} files */
function traceHasAssistantPrompt(files) {
  return files.some((traced) => assistantPromptPattern.test(traced));
}

/**
 * @param {{ editions: unknown[] }} catalog
 * @returns {Record<string, string[]>}
 */
function editionJsonNames(catalog) {
  /** @type {Record<string, string[]>} */
  const jsonNamesByDirectory = {};
  for (const edition of catalog.editions) {
    const directory = catalogDirectory(edition);
    if (Object.prototype.hasOwnProperty.call(jsonNamesByDirectory, directory)) continue;
    const abs = path.join(packsRoot, ...directory.split("/"));
    if (!existsSync(abs) || !statSync(abs).isDirectory()) continue;
    jsonNamesByDirectory[directory] = readdirSync(abs)
      .filter((name) => name.endsWith(".json") && statSync(path.join(abs, name)).isFile())
      .sort();
  }
  return jsonNamesByDirectory;
}

/**
 * @param {string} marker
 * @param {string[]} nftPaths
 * @param {{ editions: unknown[] }} catalog
 * @param {Readonly<Record<string, readonly string[]>>} jsonNamesByDirectory
 */
function assertRouteTraced(marker, nftPaths, catalog, jsonNamesByDirectory) {
  if (nftPaths.length === 0) {
    console.error(`assert-packs-traced: no .nft.json found for app/${marker}`);
    return false;
  }

  let packFound = false;
  let promptFound = false;
  let sampleNft = nftPaths[0];
  /** @type {string[]} */
  const traced = [];

  for (const nftPath of nftPaths) {
    /** @type {{ files?: string[] }} */
    const manifest = JSON.parse(readFileSync(nftPath, "utf8"));
    const files = manifest.files ?? [];
    if (!packFound && traceHasPack(files)) {
      packFound = true;
      sampleNft = nftPath;
    }
    if (!promptFound && traceHasAssistantPrompt(files)) {
      promptFound = true;
    }
    for (const file of files) traced.push(file);
  }

  if (!packFound) {
    console.error(
      `assert-packs-traced: no packs/*.md in trace for app/${marker}; add outputFileTracingIncludes in next.config.ts`,
    );
    return false;
  }
  if (!promptFound) {
    console.error(
      `assert-packs-traced: prompts/hive-assistant-reply/v3.md (or v2.md) missing in trace for app/${marker}`,
    );
    return false;
  }
  if (marker.startsWith("examples/") && !traceHasExamples(traced)) {
    console.error(`assert-packs-traced: packs/examples missing from trace for app/${marker}`);
    return false;
  }

  const missing = missingCatalogJsonInTrace(catalog, jsonNamesByDirectory, traced);
  if (missing.length > 0) {
    console.error(
      `assert-packs-traced: catalog edition JSON missing from trace for app/${marker}:\n${missing
        .map((catalogPath) => `  ${catalogPath}`)
        .join("\n")}`,
    );
    return false;
  }

  const editions = [...new Set(catalog.editions.map((edition) => catalogDirectory(edition).split("/").at(-1)))].join(
    ", ",
  );
  console.log(
    `assert-packs-traced: ok app/${marker} (pack + assistant prompt + editions ${editions} in ${path.relative(root, sampleNft)})`,
  );
  return true;
}

function main() {
  if (!existsSync(serverDir)) {
    console.error("assert-packs-traced: run `npm run build` first (missing apps/web/.next/server)");
    process.exit(1);
  }
  if (!existsSync(catalogFile)) {
    console.error("assert-packs-traced: missing packs/published/domain-pack-catalog.json");
    process.exit(1);
  }

  /** @type {{ editions?: unknown[] }} */
  let catalog;
  try {
    catalog = JSON.parse(readFileSync(catalogFile, "utf8"));
    if (!catalog || !Array.isArray(catalog.editions)) {
      throw new Error("domain-pack-catalog editions must be an array");
    }
    for (const edition of catalog.editions) catalogDirectory(edition);
  } catch (error) {
    const message = error instanceof Error ? error.message : "catalog unreadable";
    console.error(`assert-packs-traced: ${message}`);
    process.exit(1);
  }

  const jsonNamesByDirectory = editionJsonNames(catalog);

  /** @type {string[]} */
  const nftFiles = [];
  collectNftJson(serverDir, nftFiles);

  /** @type {Map<string, string[]>} */
  const byRoute = new Map();
  for (const marker of ROUTE_PATH_MARKERS) byRoute.set(marker, []);

  for (const nftPath of nftFiles) {
    const marker = routeMarkerForNft(nftPath);
    if (!marker) continue;
    byRoute.get(marker)?.push(nftPath);
  }

  let failed = false;
  for (const marker of ROUTE_PATH_MARKERS) {
    const candidates = byRoute.get(marker) ?? [];
    if (!assertRouteTraced(marker, candidates, catalog, jsonNamesByDirectory)) failed = true;
  }

  if (failed) process.exit(1);
}

const entry = process.argv[1];
const isDirectRun = Boolean(entry) && import.meta.url === pathToFileURL(path.resolve(entry)).href;
if (isDirectRun) main();
