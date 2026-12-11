import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const webRoot = join(import.meta.dirname, "..", "..", "..");
const globalsPath = join(webRoot, "src", "app", "globals.css");
const tailwindPath = join(webRoot, "tailwind.config.ts");

function rootVars(css: string): Map<string, string> {
  const vars = new Map<string, string>();
  for (const block of css.matchAll(/:root\s*\{([^}]*)\}/g)) {
    for (const line of block[1].split(";")) {
      const match = line.match(/--([A-Za-z0-9-]+)\s*:\s*([^/]+)/);
      if (!match) continue;
      vars.set(`--${match[1]}`, match[2].trim());
    }
  }
  return vars;
}

function resolveColor(name: string, vars: Map<string, string>, seen = new Set<string>()): string {
  const raw = vars.get(name);
  if (!raw) throw new Error(`missing ${name}`);
  const ref = raw.match(/^var\((--[A-Za-z0-9-]+)\)$/);
  if (!ref) return raw;
  if (seen.has(name)) throw new Error(`cycle ${name}`);
  seen.add(name);
  return resolveColor(ref[1], vars, seen);
}

function channel(hex: string, start: number): number {
  const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const normalized = hex.trim().toLowerCase();
  return 0.2126 * channel(normalized, 1) + 0.7152 * channel(normalized, 3) + 0.0722 * channel(normalized, 5);
}

function contrast(foreground: string, background: string): number {
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

const PAIRS: readonly [string, string, string][] = [
  ["ink-3 on white", "--ink-3", "--paper"],
  ["ink-3 on mist", "--ink-3", "--mist"],
  ["review text", "--review-fg", "--review-bg"],
  ["to review (needs)", "--needs-fg", "--needs-bg"],
  ["changed", "--changed-fg", "--changed-bg"],
  ["missing", "--missing-fg", "--missing-bg"],
  ["parent to-do", "--todo-fg", "--todo-bg"],
  ["error", "--error-fg", "--error-bg"],
  ["checked", "--checked-fg", "--paper"],
  ["white on blue-deep", "--paper", "--blue-deep"],
  ["blue-deep-muted on blue-deep", "--blue-deep-muted", "--blue-deep"],
];

/** Components this colour pass edits. Tokens live in CSS and may use hex. */
const TOUCHED = [
  "src/components/ui/StatusDot.tsx",
  "src/components/ui/status-marks.tsx",
  "src/components/ui/ProgressMeter.tsx",
  "src/components/ui/source-ref-look.tsx",
  "src/components/ui/SourceRef.tsx",
  "src/components/hives/PersonalHiveBoard.tsx",
  "src/components/study/StatusBadge.tsx",
  "src/components/study/StateBar.tsx",
  "src/components/study/status-state.ts",
  "src/components/study/ReadProblemNotice.tsx",
  "src/components/home/BoardStateBar.tsx",
  "src/components/home/SignedOutHome.tsx",
  "src/components/home/ProfessionalSavingsLine.tsx",
  "src/components/home/HeroPreview.tsx",
  "src/components/hives/HivesListRow.tsx",
  "src/components/hives/MyHivesPanel.tsx",
  "src/components/hives/HiveCard.tsx",
  "src/components/hives/HiveStillToCome.tsx",
  "src/components/hives/reading-progress.tsx",
  "src/components/hives/DocumentsSourceLibrary.tsx",
  "src/components/hives/DocumentsPanel.tsx",
  "src/components/hives/AnalyzeModal.tsx",
  "src/components/hives/HoneycombActivity.tsx",
  "src/components/hives/SourceFilePicker.tsx",
  "src/components/tables/TableGrid.tsx",
  "src/components/a2ui/a2ui-parts.tsx",
  "src/components/a2ui/A2uiView.tsx",
  "src/components/findings/FindingsCompareTable.tsx",
  "src/components/findings/FindingsPageView.tsx",
  "src/components/workspace/HiveSectionError.tsx",
  "src/components/workspace/WorkspaceError.tsx",
  "src/components/workspace/use-density.ts",
  "src/components/reports/ReportsPanel.tsx",
  "src/components/HiveComposer.tsx",
  "src/lib/hives/state-line.tsx",
];

describe("colour tokens", () => {
  const css = readFileSync(globalsPath, "utf8");
  const vars = rootVars(css);

  it("keeps each text pair at 4.5:1", () => {
    const lines = PAIRS.map(([label, foreground, background]) => {
      const ratio = contrast(resolveColor(foreground, vars), resolveColor(background, vars));
      return `${label}: ${ratio.toFixed(2)}:1`;
    });
    expect(lines.join("\n")).toMatch(/ink-3 on white: [4-9]/);
    for (const line of lines) {
      const ratio = Number(line.match(/([\d.]+):1$/)?.[1]);
      expect(ratio, line).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("resolves bg-canvas to white paper and keeps field", () => {
    expect(vars.get("--canvas")).toBe("var(--paper)");
    expect(vars.get("--color-canvas")).toBe("var(--canvas)");
    expect(resolveColor("--color-canvas", vars)).toBe("#ffffff");
    expect(vars.get("--field")).toBe("#f6f7f9");
    expect(vars.get("--color-field")).toBe("var(--field)");
    expect(resolveColor("--color-field", vars)).toBe("#f6f7f9");
    const tailwind = readFileSync(tailwindPath, "utf8");
    expect(tailwind).toContain('canvas: tone("--color-canvas")');
    expect(tailwind).toContain('field: tone("--color-field")');
    const selection = readFileSync(join(webRoot, "src/components/ui/selection.ts"), "utf8");
    expect(selection).toContain("aria-[current=page]:bg-blue-deep");
    expect(selection).toContain("hover:bg-mist");
    expect(selection).not.toContain("bg-ink");
    expect(selection).not.toContain("bg-blue-wash");
    expect(resolveColor("--blue-deep-muted", vars)).toBe("#dce6fa");
  });

  it("has no hex literal in the components this pass touched", () => {
    const hex = /#[0-9A-Fa-f]{3,8}\b/g;
    const hits: string[] = [];
    for (const file of TOUCHED) {
      const text = readFileSync(join(webRoot, file), "utf8");
      // source-ref-look.tsx is the brand mark.
      if (file.endsWith("source-ref-look.tsx")) continue;
      const found = text.match(hex);
      if (found) hits.push(`${file}: ${found.join(", ")}`);
    }
    expect(hits).toEqual([]);
  });
});

describe("touched tree still exists", () => {
  it("lists only files that are present", () => {
    const missing = TOUCHED.filter((file) => {
      try {
        return !statSync(join(webRoot, file)).isFile();
      } catch {
        return true;
      }
    });
    expect(missing).toEqual([]);
    expect(readdirSync(join(webRoot, "src", "components", "ui")).length).toBeGreaterThan(0);
    expect(relative(webRoot, globalsPath).replaceAll("\\", "/")).toBe("src/app/globals.css");
  });
});
