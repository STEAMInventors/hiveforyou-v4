/**
 * UI-5 screenshot check. Starts the built app, opens every dev gallery page at
 * 390, 820 and 1440, and fails when a page scrolls sideways or a phone control
 * in the main content is smaller than 44×44.
 *
 * PNGs go in eval/ui-shots/<width>/ (git-ignored).
 * Requires a production build: npm run build
 */
import { spawn, type ChildProcess } from "node:child_process";
import { access, mkdir } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const webDir = path.join(root, "apps/web");
const outRoot = path.join(root, "eval/ui-shots");
const widths = [390, 820, 1440] as const;
const serverPort = Number(process.env.UI_SHOTS_PORT ?? 3000);
const baseUrl = process.env.UI_SHOTS_BASE_URL ?? `http://127.0.0.1:${serverPort}`;

const pages = [
  "front",
  "sign-in-email",
  "hives-firm",
  "hives-own",
  "my-hives",
  "personal-board",
  "home-staff",
  "home-firmless",
  "documents",
  "documents-empty",
  "client-home",
  "report",
  "report-pro",
  "audit",
  "notes",
  "shell",
];

function probe(url: string, timeoutMs = 4000): Promise<boolean> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  return fetch(url, { signal: ac.signal, redirect: "follow" })
    .then((res) => res.status >= 200 && res.status < 500)
    .catch(() => false)
    .finally(() => clearTimeout(timer));
}

function portOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: "127.0.0.1" });
    socket.once("connect", () => {
      socket.end();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

async function ensureServer(): Promise<ChildProcess | null> {
  const health = `${baseUrl}/dev/gallery/front`;
  if (await probe(health, 3000)) return null;
  if (await portOpen(serverPort)) {
    throw new Error(`Port ${serverPort} is open but the gallery did not answer. Set UI_SHOTS_PORT.`);
  }
  await access(path.join(webDir, ".next/BUILD_ID"));
  const child = spawn("npx", ["next", "start", "-p", String(serverPort), "-H", "127.0.0.1"], {
    cwd: webDir,
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
    env: { ...process.env, PORT: String(serverPort), HOSTNAME: "127.0.0.1" },
  });
  child.on("error", (error) => {
    console.error(`next start failed: ${error.message}`);
  });
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (child.exitCode != null) throw new Error(`next start exited ${child.exitCode}`);
    if (await probe(health, 5000)) {
      console.log(`Started ${baseUrl}`);
      return child;
    }
    await new Promise((resolve) => setTimeout(resolve, 750));
  }
  child.kill();
  throw new Error("next start did not serve the gallery within 120s");
}

async function main() {
  const child = await ensureServer();
  const browser = await chromium.launch();
  const failures: string[] = [];
  let shots = 0;
  try {
    for (const width of widths) {
      const dir = path.join(outRoot, String(width));
      await mkdir(dir, { recursive: true });
      const height = width === 390 ? 844 : width === 820 ? 1180 : 900;
      const page = await browser.newPage({ viewport: { width, height } });
      for (const name of pages) {
        const url = `${baseUrl}/dev/gallery/${name}`;
        try {
          const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
          if (!response || response.status() >= 400) {
            failures.push(`${name} @ ${width}: HTTP ${response?.status() ?? "none"}`);
            continue;
          }
          await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: false });
          shots += 1;
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
          if (overflow) failures.push(`${name} @ ${width}: page scrolls sideways`);
          if (width === 390) {
            const small = await page.evaluate(() => {
              const root = document.querySelector("[data-testid='hive-main-frame'], main") ?? document.body;
              const nodes = [...root.querySelectorAll("a, button, input, select, textarea")];
              return nodes
                .filter((node) => {
                  const box = node.getBoundingClientRect();
                  const style = getComputedStyle(node);
                  if (style.visibility === "hidden" || style.display === "none" || box.width === 0 || box.height === 0) return false;
                  return box.width < 44 || box.height < 44;
                })
                .slice(0, 8)
                .map((node) => {
                  const box = node.getBoundingClientRect();
                  const label = (node.getAttribute("aria-label") || node.textContent || node.tagName).trim().slice(0, 40);
                  return `${label} ${Math.round(box.width)}x${Math.round(box.height)}`;
                });
            });
            if (small.length > 0) failures.push(`${name} @ 390: under 44px — ${small.join("; ")}`);
          }
        } catch (error) {
          const message = error instanceof Error ? error.message.split("\n")[0] : String(error);
          failures.push(`${name} @ ${width}: ${message}`);
        }
      }
      await page.close();
    }
  } finally {
    await browser.close();
    child?.kill();
  }
  console.log(`ui:shots ${shots} pages × widths (${pages.length} × ${widths.join(", ")}). Failures: ${failures.length}.`);
  for (const failure of failures) console.log(`  ${failure}`);
  if (failures.length > 0) process.exit(1);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
