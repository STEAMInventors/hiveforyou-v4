import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { parsePackMarkdown } from "@hiveforyou/contracts";

import { loadPackById, loadPackEntries } from "../apps/web/src/server/pipeline/pack-loader-core";

const ROOT = resolve(import.meta.dirname, "..");

describe("bankruptcy intake pack versioned loading", () => {
  it("loads version 1 from packs/archive", () => {
    const archivePath = join(ROOT, "packs/archive/HiveForYou-Pack-bankruptcy-intake.v1.md");
    const parsed = parsePackMarkdown(readFileSync(archivePath, "utf8"));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.meta.version).toBe(1);
    const loaded = loadPackById("bankruptcy-intake", 1, ROOT);
    expect(loaded?.meta.pack).toBe("bankruptcy-intake");
    expect(loaded?.meta.version).toBe(1);
    const { entries } = loadPackEntries(ROOT);
    expect(entries.some((row) => row.id === "bankruptcy-intake" && row.pack.meta.version === 1)).toBe(false);
  });

  it("loads version 2 from the active file", () => {
    expect(loadPackById("bankruptcy-intake", 2, ROOT)?.meta.version).toBe(2);
  });

  it("lists bankruptcy-intake once at version 2 and keeps chapter13-confirmation at version 1", () => {
    const { entries } = loadPackEntries(ROOT);
    const bankruptcy = entries.filter((row) => row.id === "bankruptcy-intake");
    expect(bankruptcy.map((row) => row.pack.meta.version)).toEqual([2]);
    const chapter = entries.filter((row) => row.id === "chapter13-confirmation");
    expect(chapter.map((row) => row.pack.meta.version)).toEqual([1]);
  });

  it("does not substitute a different version when the pin is missing", () => {
    expect(loadPackById("bankruptcy-intake", 9999, ROOT)).toBeNull();
  });
});
