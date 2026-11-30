// Exports one synthetic hive into packs/examples/<packId>/.
// Usage: npm run export-example-hive -- <hiveId> <packId>
// Refuses unless hive.content_class is synthetic, and writes nothing until that check passes.
// Loads SUPABASE_URL and SUPABASE_SECRET_KEY from apps/web/.env.local when unset.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { createClient } from "@supabase/supabase-js";

import { refuseUnlessSynthetic } from "../apps/web/src/server/examples/synthetic-guard";
import { safeExampleId } from "../apps/web/src/lib/examples/example-landing";

const ROOT = path.resolve(import.meta.dirname, "..");

function fail(message: string): never {
  console.error(message);
  process.exit(2);
}

function loadEnvLocal() {
  const file = path.join(ROOT, "apps/web/.env.local");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function serviceKey(): string {
  return process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
}

export async function exportExampleHive(hiveId: string, packId: string): Promise<void> {
  const exampleId = safeExampleId(packId);
  if (!exampleId) fail("The pack id must be a lowercase slug.");
  loadEnvLocal();
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key = serviceKey();
  if (!url || !key) fail("Set SUPABASE_URL and SUPABASE_SECRET_KEY.");

  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const hive = await supabase.schema("hive").from("hives").select("id,name,content_class").eq("id", hiveId).maybeSingle();
  if (hive.error) fail(hive.error.message);
  if (!hive.data) fail("Hive not found.");
  refuseUnlessSynthetic(hive.data.content_class);

  const out = path.join(ROOT, "packs", "examples", exampleId);
  mkdirSync(path.join(out, "documents"), { recursive: true });

  const [study, reports, pages] = await Promise.all([
    supabase.schema("hive").from("study_revisions").select("id,revision_number,status,investigation,created_at").eq("hive_id", hiveId),
    supabase.schema("hive").from("reports").select("id,audience,body,created_at").eq("hive_id", hiveId),
    supabase.schema("hive").from("document_pages").select("source_document_id,page_number,page_text").eq("hive_id", hiveId),
  ]);
  if (study.error) fail(study.error.message);
  if (reports.error) fail(reports.error.message);
  if (pages.error) fail(pages.error.message);

  const accepted = (study.data ?? []).find((row) => row.status === "ACCEPTED") ?? null;
  writeFileSync(
    path.join(out, "manifest.json"),
    JSON.stringify(
      {
        packId: exampleId,
        packVersion: "0.5.3",
        title: typeof hive.data.name === "string" ? hive.data.name : "Example",
        createdFrom: hiveId,
        synthetic: true,
      },
      null,
      2,
    ),
  );
  writeFileSync(path.join(out, "study.json"), JSON.stringify(accepted, null, 2));
  writeFileSync(path.join(out, "reports.json"), JSON.stringify(reports.data ?? [], null, 2));
  for (const page of pages.data ?? []) {
    const doc = String(page.source_document_id ?? "document");
    const number = String(page.page_number ?? 1);
    const dir = path.join(out, "documents", doc);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, `page-${number}.txt`), typeof page.page_text === "string" ? page.page_text : "");
  }
  console.log(`Wrote packs/examples/${exampleId}`);
}

const entry = process.argv[1];
const isDirectRun = Boolean(entry) && import.meta.url === pathToFileURL(path.resolve(entry)).href;
if (isDirectRun) {
  const [hiveId, packId] = process.argv.slice(2);
  if (!hiveId || !packId) fail("Usage: npm run export-example-hive -- <hiveId> <packId>");
  void exportExampleHive(hiveId, packId);
}
