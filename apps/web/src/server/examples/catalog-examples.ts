import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  exampleIdForPracticeAreas,
  professionalLandingPath,
  type ExampleEdition,
} from "@/lib/examples/example-landing";
import { resolvePacksRoot } from "@/server/pipeline/pack-loader-core";

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Example ids named on the published catalog. Extra fields are ignored by the pack loader. */
export function readCatalogExamples(cwd?: string): ExampleEdition[] {
  const root = resolvePacksRoot(cwd);
  if (!root) return [];
  const file = path.join(root, "published", "domain-pack-catalog.json");
  if (!existsSync(file)) return [];
  const parsed = JSON.parse(readFileSync(file, "utf8")) as { editions?: unknown };
  if (!Array.isArray(parsed.editions)) return [];
  return parsed.editions.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const record = entry as Record<string, unknown>;
    const packId = text(record.packId);
    if (!packId) return [];
    const example = text(record.example);
    const practiceAreas = Array.isArray(record.practiceAreas)
      ? record.practiceAreas.filter((item): item is string => typeof item === "string" && item.trim() !== "").map((item) => item.trim())
      : [];
    return [{ packId, ...(example ? { example } : {}), ...(practiceAreas.length > 0 ? { practiceAreas } : {}) }];
  });
}

export function landingPathForPracticeAreas(selected: readonly string[], cwd?: string): string {
  return professionalLandingPath(exampleIdForPracticeAreas(selected, readCatalogExamples(cwd)));
}
