// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("white page background", () => {
  it("does not fetch fonts from Google at build time", () => {
    const layout = readFileSync(path.join(__dirname, "../app/layout.tsx"), "utf8");
    expect(layout).not.toContain("next/font/google");
    expect(layout).toContain("next/font/local");
  });

  it("uses paper on the root body and AppShell", () => {
    const layout = readFileSync(path.join(__dirname, "../app/layout.tsx"), "utf8");
    const header = readFileSync(path.join(__dirname, "app-header.tsx"), "utf8");
    const appShell = header.match(/export function AppShell[\s\S]*?^}/m)?.[0] ?? "";
    expect(layout).toContain("bg-paper");
    expect(header).toContain("bg-paper");
    expect(appShell).not.toMatch(/bg-mist/);
  });

  it("keeps the hive frame on paper and the new-client column on mist", () => {
    const workspace = readFileSync(path.join(__dirname, "workspace/WorkspaceShell.tsx"), "utf8");
    const landing = readFileSync(path.join(__dirname, "home/SignedOutHome.tsx"), "utf8");
    const newClient = readFileSync(path.join(__dirname, "hives/NewClientHiveForm.tsx"), "utf8");
    expect(workspace).toContain("bg-paper");
    expect(workspace).not.toContain("border-line-strong");
    expect(workspace).not.toContain("min-[760px]:p-2");
    expect(workspace).toContain('data-testid="hive-work-panel"');
    expect(landing).toContain("bg-paper");
    expect(newClient).toContain("bg-mist");
    expect(newClient).not.toMatch(/flex flex-1 flex-col bg-mist/);
  });
});