// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { TabEmptyState } from "@/components/tab-empty-state";

import { HiveSectionError } from "./HiveSectionError";

const hiveRoot = path.resolve(__dirname, "../../app/hives/[hiveId]");

afterEach(cleanup);

describe("UI-5 section states", () => {
  it("renders each empty state's title and line", () => {
    const cases: { kind: "overview" | "documents" | "findings" | "timeline" | "report" | "tables" | "notes"; audience: "parent" | "pro"; title: string; body: string }[] = [
      { kind: "overview", audience: "parent", title: "Add your first paper", body: "We read every page and tell you what's missing." },
      { kind: "documents", audience: "parent", title: "Add your first paper", body: "We read every page and tell you what's missing." },
      { kind: "documents", audience: "pro", title: "No documents yet", body: "We read every page and tell you what's missing." },
      { kind: "findings", audience: "parent", title: "Nothing to show yet", body: "This fills in once your papers are read." },
      { kind: "timeline", audience: "parent", title: "No dates found yet", body: "Dates from your papers appear here in order." },
      { kind: "report", audience: "parent", title: "No report yet", body: "Your report is written once your papers are read." },
      { kind: "tables", audience: "pro", title: "No tables yet", body: "Build a table from this hive's documents. Every cell shows its page." },
      { kind: "notes", audience: "pro", title: "No notes yet", body: "Notes here are seen only by your team." },
    ];
    for (const item of cases) {
      cleanup();
      render(<TabEmptyState kind={item.kind} audience={item.audience} hiveId="11111111-1111-4111-8111-111111111111" />);
      expect(screen.getByRole("heading", { name: item.title })).toBeTruthy();
      expect(screen.getByText(item.body)).toBeTruthy();
    }
  });

  it("uses one section error with Try again and a reference", () => {
    const reset = () => undefined;
    render(<HiveSectionError reset={reset} correlationId="abc12345" />);
    expect(screen.getByRole("heading", { name: "This page didn't load." })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.getByText("Reference abc12345")).toBeTruthy();
  });

  it("loads every hive section with a skeleton and the shared error", () => {
    const sections = ["board", "documents", "study", "findings", "timeline", "reports", "tables", "audit", "notes", "people"];
    for (const section of sections) {
      const loading = readFileSync(path.join(hiveRoot, section, "loading.tsx"), "utf8");
      const error = readFileSync(path.join(hiveRoot, section, "error.tsx"), "utf8");
      expect(loading).toContain("HiveLoader");
      expect(loading).toContain("Opening your hive");
      expect(error).toContain("HiveSectionError");
    }
  });
});
