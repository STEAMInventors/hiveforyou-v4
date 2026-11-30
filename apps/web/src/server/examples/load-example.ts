import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { safeExampleId } from "@/lib/examples/example-landing";
import { resolvePacksRoot } from "@/server/pipeline/pack-loader-core";

export type ExamplePageRecord = {
  key: string;
  text: string | null;
  src: string | null;
  mimeType: string | null;
};

export type LoadedExample =
  | { status: "ready"; packId: string; title: string; pages: ExamplePageRecord[] }
  | { status: "refused" }
  | { status: "invalid" };

const PAGE_FILE = /\.(txt|pdf|png|jpe?g|webp)$/i;

function walk(dir: string, files: string[] = []): string[] {
  if (!existsSync(dir)) return files;
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, files);
    else if (PAGE_FILE.test(name)) files.push(full);
  }
  return files;
}

function mimeFor(file: string): string {
  const lower = file.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  return "text/plain";
}

/** Frozen snapshot when one exists; otherwise the route uses the gallery fixtures. */
export function loadExampleSnapshot(packId: string, cwd?: string): LoadedExample {
  const id = safeExampleId(packId);
  if (!id) return { status: "invalid" };
  const root = resolvePacksRoot(cwd);
  const dir = root ? path.join(root, "examples", id) : "";
  const manifestPath = dir ? path.join(dir, "manifest.json") : "";
  if (!dir || !existsSync(manifestPath)) {
    return { status: "ready", packId: id, title: "Example", pages: [] };
  }
  let manifest: { title?: unknown; synthetic?: unknown };
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { title?: unknown; synthetic?: unknown };
  } catch {
    return { status: "refused" };
  }
  if (manifest.synthetic !== true) return { status: "refused" };
  const title = typeof manifest.title === "string" && manifest.title.trim() ? manifest.title.trim() : "Example";
  const pages: ExamplePageRecord[] = [];
  for (const file of walk(path.join(dir, "documents"))) {
    const relative = path.relative(dir, file).split(path.sep).join("/");
    const pageMatch = relative.match(/^documents\/([^/]+)\/page-(\d+)\.[^.]+$/i);
    const key = pageMatch ? `${pageMatch[1].toLowerCase()}:${pageMatch[2]}` : relative.toLowerCase();
    const isText = file.toLowerCase().endsWith(".txt");
    pages.push({
      key,
      text: isText ? readFileSync(file, "utf8") : null,
      src: isText ? null : `/examples/${id}/file/${relative.split("/").map(encodeURIComponent).join("/")}`,
      mimeType: mimeFor(file),
    });
  }
  return { status: "ready", packId: id, title, pages };
}
