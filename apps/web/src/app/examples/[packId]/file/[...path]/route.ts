import { readFile } from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";

import { safeExampleId } from "@/lib/examples/example-landing";
import { resolvePacksRoot } from "@/server/pipeline/pack-loader-core";

type RouteContext = { params: Promise<{ packId: string; path: string[] }> };

const MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".txt": "text/plain; charset=utf-8",
};

/** Serves a file from a synthetic example snapshot. Paths cannot leave that folder. */
export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  const { packId, path: parts } = await context.params;
  const id = safeExampleId(packId);
  const root = resolvePacksRoot();
  if (!id || !root || parts.some((part) => part === ".." || part === "." || part.includes("\\"))) {
    return new NextResponse(null, { status: 404 });
  }
  const base = path.resolve(root, "examples", id);
  const file = path.resolve(base, ...parts);
  if (!file.startsWith(base + path.sep)) return new NextResponse(null, { status: 404 });
  try {
    const bytes = await readFile(file);
    const mime = MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream";
    return new NextResponse(bytes, { headers: { "Content-Type": mime, "Cache-Control": "public, max-age=3600" } });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}
