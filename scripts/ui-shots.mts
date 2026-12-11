/**
 * UI screenshot check. Starts the built app, opens every dev gallery page at
 * 390, 820 and 1440, plus hive pages at 1920. Fails when a page scrolls sideways,
 * a phone control a finger can tap is smaller than 44×44, hive page titles do not
 * share one left edge, or the 1920 column is off-centre in the panel.
 * The home page, the who step, sign-in, and the Create, Delete and Share dialogs
 * are also shot at phone 390×844 scale 3 and tablet 820×1180 and 1180×820 scale 2.
 * Those device shots emulate a coarse pointer. Popup controls must be 44×44.
 * Non-touch desktop shots at 1440 and 1920 keep a 36px floor.
 *
 * PNGs go in eval/ui-shots/<width>/ (git-ignored).
 * Requires a production build: npm run build
 */
import { spawn, type ChildProcess } from "node:child_process";
import { access, mkdir, writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";

import { chromium, type Page } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const webDir = path.join(root, "apps/web");
const outRoot = path.join(root, "eval/ui-shots");
const widths = [390, 820, 1440] as const;
const hiveWide = 1920;
const serverPort = Number(process.env.UI_SHOTS_PORT ?? 3000);
const baseUrl = process.env.UI_SHOTS_BASE_URL ?? `http://127.0.0.1:${serverPort}`;

const pages = [
  "front",
  "front-who-family",
  "front-who-clients",
  "front-panel",
  "sign-in-email",
  "hives-firm",
  "hives-own",
  "hives-mixed",
  "my-hives",
  "personal-board",
  "first-hive",
  "home-staff",
  "home-firmless",
  "documents",
  "documents-empty",
  "client-home",
  "report",
  "report-parent",
  "report-pro",
  "audit",
  "notes",
  "shell",
  "overview-parent",
  "overview-parent-with-pro",
  "people",
  "people-pro-view",
  "overview-pro",
  "timeline",
  "ask-timeline",
  "table-run",
  "loader",
  "share-hive",
  "banner-family",
  "banner-pro",
  "banner-joined",
];

/**
 * Menu tab (`data-tab`) that should carry aria-current="page" on each hive gallery page.
 * Phone sections that live under More mark the More control with that tab.
 */
const pageTab: Record<string, string> = {
  "personal-board": "home",
  "first-hive": "home",
  "home-staff": "home",
  "home-firmless": "home",
  documents: "documents",
  "documents-empty": "documents",
  report: "report",
  "report-parent": "report",
  "report-pro": "report",
  audit: "audit",
  notes: "notes",
  "overview-parent": "home",
  "overview-parent-with-pro": "home",
  people: "people",
  "people-pro-view": "people",
  "overview-pro": "home",
  timeline: "timeline",
  "ask-timeline": "home",
  "table-run": "tables",
  loader: "home",
};

/** Your hives gallery pages. Firm pages include the left-menu current item. */
const yourHivesPages = new Set(["hives-firm", "hives-own", "hives-mixed", "my-hives"]);

/** Gallery pages that render the staff/parent hive frame, including the phone bars. */
const homeWide = new Set(["front", "front-who-family", "front-who-clients", "front-panel"]);

const homeDialogs = new Set(["front-who-family", "front-who-clients", "front-panel"]);

const hivePhonePages = new Set([
  "personal-board",
  "first-hive",
  "home-staff",
  "home-firmless",
  "documents",
  "documents-empty",
  "report",
  "report-parent",
  "report-pro",
  "audit",
  "notes",
  "overview-parent",
  "overview-parent-with-pro",
  "people",
  "people-pro-view",
  "overview-pro",
  "timeline",
  "ask-timeline",
  "table-run",
  "loader",
]);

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

type ShotResult = {
  overflow: boolean;
  offenders: string[];
};

async function measure(page: Page, width: number): Promise<ShotResult> {
  return page.evaluate((phone) => {
    const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
    if (!phone) return { overflow, offenders: [] as string[] };

    function hiddenAncestor(el: Element): boolean {
      let node: Element | null = el;
      while (node) {
        if (node.hasAttribute("inert") || node.hasAttribute("hidden")) return true;
        const style = getComputedStyle(node);
        if (style.display === "none" || style.visibility === "hidden") return true;
        node = node.parentElement;
      }
      return false;
    }

    function nearestBlock(el: Element): Element | null {
      let node = el.parentElement;
      while (node) {
        const display = getComputedStyle(node).display;
        if (
          display === "block" ||
          display === "flex" ||
          display === "grid" ||
          display === "list-item" ||
          display === "table" ||
          display === "table-cell" ||
          display === "table-row" ||
          display === "flow-root"
        ) {
          return node;
        }
        node = node.parentElement;
      }
      return null;
    }

    function otherText(block: Element, link: Element): boolean {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      let text = walker.nextNode();
      while (text) {
        const value = text.textContent?.replace(/\s+/g, "") ?? "";
        if (value && !link.contains(text)) return true;
        text = walker.nextNode();
      }
      return false;
    }

    function hitSize(el: Element): { width: number; height: number } {
      const box = el.getBoundingClientRect();
      if (el.getAttribute("data-hit") !== "44") return { width: box.width, height: box.height };
      const before = getComputedStyle(el, "::before");
      const width = Number.parseFloat(before.width);
      const height = Number.parseFloat(before.height);
      if (before.content === "none" || before.content === "normal" || !Number.isFinite(width) || !Number.isFinite(height)) {
        return { width: box.width, height: box.height };
      }
      return { width: Math.max(box.width, width), height: Math.max(box.height, height) };
    }

    function skipControl(el: Element): boolean {
      if (hiddenAncestor(el)) return true;
      const box = el.getBoundingClientRect();
      if (box.width < 1 || box.height < 1) return true;
      if (box.width <= 2 && box.height <= 2) return true;
      const style = getComputedStyle(el);
      if (el instanceof HTMLInputElement && el.type === "file") {
        const clipped = style.clip !== "auto" && style.clip !== "rect(auto, auto, auto, auto)";
        if (box.width <= 2 || box.height <= 2 || clipped || el.classList.contains("sr-only")) return true;
      }
      if (el.tagName === "A" && el.getAttribute("data-hit") !== "44") {
        const block = nearestBlock(el);
        if (block && otherText(block, el)) return true;
      }
      return false;
    }

    function targetOf(el: Element): Element {
      if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
        const labelled = el.closest("label");
        if (labelled) return labelled;
        if (el.id) {
          const match = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
          if (match) return match;
        }
      }
      return el;
    }

    const seen = new Set<Element>();
    const offenders: string[] = [];
    const nodes = document.querySelectorAll("a, button, input, select, textarea");
    for (const node of nodes) {
      const target = targetOf(node);
      if (seen.has(target)) continue;
      seen.add(target);
      if (node !== target && skipControl(node) && target === node) continue;
      if (skipControl(target)) continue;
      const size = hitSize(target);
      if (size.width >= 44 && size.height >= 44) continue;
      const label = (target.getAttribute("aria-label") || target.textContent || target.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
      offenders.push(`${label} ${Math.round(size.width)}x${Math.round(size.height)}`);
    }
    return { overflow, offenders };
  }, width === 390);
}

async function visibleCurrentTabs(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    function hidden(el: Element): boolean {
      let node: Element | null = el;
      while (node) {
        if (node.hasAttribute("hidden")) return true;
        const style = getComputedStyle(node);
        if (style.display === "none" || style.visibility === "hidden") return true;
        node = node.parentElement;
      }
      return false;
    }
    const tabs = new Set<string>();
    for (const el of document.querySelectorAll('[aria-current="page"][data-tab]')) {
      if (hidden(el)) continue;
      const box = el.getBoundingClientRect();
      if (box.width < 1 || box.height < 1) continue;
      const tab = el.getAttribute("data-tab");
      if (tab) tabs.add(tab);
    }
    return [...tabs];
  });
}

async function phoneBarsInView(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const height = window.innerHeight;
    const problems: string[] = [];
    for (const id of ["hive-phone-tabs", "hive-phone-action"]) {
      const el = document.querySelector(`[data-testid="${id}"]`);
      if (!el) {
        problems.push(`${id} missing`);
        continue;
      }
      const box = el.getBoundingClientRect();
      if (box.width < 1 || box.height < 1) problems.push(`${id} not visible`);
      else if (box.bottom > height + 1) problems.push(`${id} bottom ${Math.round(box.bottom)} outside ${height}`);
    }
    return problems.length > 0 ? problems.join("; ") : null;
  });
}

function shotHeight(width: number): number {
  if (width === 390) return 844;
  if (width === 820) return 1180;
  if (width === hiveWide) return 1080;
  return 900;
}

type ColumnMeasure = { h1: number | null; left: number | null; right: number | null };

async function measureColumn(page: Page): Promise<ColumnMeasure> {
  return page.evaluate(() => {
    const column = document.querySelector("[data-testid='hive-page-column']");
    const panel = document.querySelector("[data-testid='hive-work-panel']");
    const h1 = column?.querySelector("h1");
    if (!column || !panel) return { h1: h1 ? h1.getBoundingClientRect().left : null, left: null, right: null };
    const panelBox = panel.getBoundingClientRect();
    const colBox = column.getBoundingClientRect();
    const style = getComputedStyle(panel);
    const borderLeft = Number.parseFloat(style.borderLeftWidth) || 0;
    const borderRight = Number.parseFloat(style.borderRightWidth) || 0;
    const padLeft = Number.parseFloat(style.paddingLeft) || 0;
    const padRight = Number.parseFloat(style.paddingRight) || 0;
    const scrollbar = Math.max(0, panel.offsetWidth - panel.clientWidth - borderLeft - borderRight);
    const left = colBox.left - (panelBox.left + borderLeft + padLeft);
    const right = panelBox.right - borderRight - padRight - scrollbar - colBox.right;
    return { h1: h1 ? h1.getBoundingClientRect().left : null, left, right };
  });
}

/** Title wraps onto one or two lines, and the reading column is a page wide, not a word. */
async function parentReportPrintLayout(page: Page, name: string): Promise<string | null> {
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  return page.evaluate((reportName) => {
    const title = document.querySelector("[data-testid='report-header'] h2");
    if (!title) return `${reportName} print title is missing`;
    const titleBox = title.getBoundingClientRect();
    const style = getComputedStyle(title);
    const fontSize = Number.parseFloat(style.fontSize) || 16;
    const parsedLine = Number.parseFloat(style.lineHeight);
    const lineHeight = Number.isFinite(parsedLine) ? parsedLine : fontSize * 1.2;
    if (titleBox.height >= lineHeight * 3) {
      return `${reportName} title is ${Math.round(titleBox.height)}px tall, line height ${Math.round(lineHeight)}px`;
    }
    let widest = 0;
    for (const el of document.querySelectorAll("[data-print='report'] p, [data-print='report'] [data-testid='report-paragraph']")) {
      const box = el.getBoundingClientRect();
      if (box.width > widest) widest = box.width;
    }
    if (widest < 450) return `${reportName} widest paragraph is ${Math.round(widest)}px`;
    return null;
  }, name);
}

/**
 * Gallery print check for the parent report. Counts pages and reads the text with pdf.js.
 * The PDF is taken while print media is already on. Restoring screen media first makes
 * Chromium print the clipped hive shell instead of the report.
 */
function pageTextLength(text: string): number {
  return text.replace(/\s+/g, " ").trim().length;
}

/**
 * Gallery print check. Counts pages and reads the text with pdf.js.
 * The PDF is taken while print media is already on. Restoring screen media first makes
 * Chromium print the clipped hive shell instead of the report.
 * Every page needs at least 100 characters, and the last page needs report text
 * besides the footer (more than 200 characters).
 */
async function reportPdf(page: Page, name: string): Promise<string | null> {
  await page.emulateMedia({ media: "print" });
  let layoutProblem: string | null = null;
  let textProblem: string | null = null;
  try {
    layoutProblem = await parentReportPrintLayout(page, name);
    const buffer = Buffer.from(await page.pdf({ format: "Letter", printBackground: false }));
    const { createRequire } = await import("node:module");
    const { pathToFileURL } = await import("node:url");
    const require = createRequire(path.join(webDir, "package.json"));
    const pdfRoot = path.dirname(require.resolve("pdfjs-dist/package.json", { paths: [path.dirname(require.resolve("react-pdf"))] }));
    const pdfjs = await import(pathToFileURL(path.join(pdfRoot, "legacy/build/pdf.mjs")).href);
    pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(pdfRoot, "legacy/build/pdf.worker.mjs")).href;
    const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false }).promise;
    const parts: string[] = [];
    for (let index = 1; index <= doc.numPages; index += 1) {
      const content = await (await doc.getPage(index)).getTextContent();
      parts.push(content.items.map((item: { str?: string }) => item.str ?? "").join(" "));
    }
    const text = parts.join("\n");
    const lengths = parts.map(pageTextLength);
    const shortPage = lengths.findIndex((length) => length < 100);
    const lastLength = lengths.at(-1) ?? 0;
    console.log(`${name} pdf pages: ${doc.numPages}; last page characters: ${lastLength}`);
    if (layoutProblem) textProblem = layoutProblem;
    else if (name === "report-parent" && doc.numPages < 2) textProblem = `${name} pdf has ${doc.numPages} page`;
    else if (name === "report-parent" && doc.numPages > 25) textProblem = `${name} pdf has ${doc.numPages} pages`;
    else if (text.includes("Page 0")) textProblem = `${name} pdf contains Page 0`;
    else if (name === "report-parent" && !text.includes("What happens next")) textProblem = `${name} pdf is missing the last section`;
    else if (name === "report-parent" && !text.includes("legal advice")) textProblem = `${name} pdf is missing the footer`;
    else if (shortPage >= 0) textProblem = `${name} pdf page ${shortPage + 1} has ${lengths[shortPage]} characters`;
    else if (lastLength <= 200) textProblem = `${name} pdf last page has ${lastLength} characters`;
  } finally {
    await page.emulateMedia({ media: "screen" });
  }
  return textProblem;
}

async function pdfButtonCount(page: Page, width: number): Promise<number> {
  if (width === 390) {
    const more = page.getByTestId("hive-phone-more");
    if (await more.isVisible()) await more.click();
  }
  const count = await page.getByRole("button", { name: "Print or save as PDF", exact: true }).count();
  if (width === 390) await page.keyboard.press("Escape");
  return count;
}

const deviceShots = ["front", "front-who-family", "front-panel", "create-hive", "delete-hive", "share-hive"] as const;

const deviceGallery: Record<string, string> = {
  front: "front",
  "front-who-family": "front-who-family",
  "front-panel": "front-panel",
  "create-hive": "my-hives",
  "delete-hive": "my-hives",
  "share-hive": "share-hive",
};

type Rgba = { r: number; g: number; b: number; a: number };

function paeth(left: number, up: number, upLeft: number): number {
  const estimate = left + up - upLeft;
  const leftDistance = Math.abs(estimate - left);
  const upDistance = Math.abs(estimate - up);
  const upLeftDistance = Math.abs(estimate - upLeft);
  if (leftDistance <= upDistance && leftDistance <= upLeftDistance) return left;
  if (upDistance <= upLeftDistance) return up;
  return upLeft;
}

function decodePng(buffer: Buffer): { width: number; height: number; pixel: (x: number, y: number) => Rgba } {
  if (buffer.length < 8 || buffer.readUInt32BE(0) !== 0x89504e47) throw new Error("screenshot is not a png");
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = 6;
  let interlace = 0;
  const idat: Buffer[] = [];
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9] ?? 6;
      interlace = data[12] ?? 0;
    } else if (type === "IDAT") {
      idat.push(Buffer.from(data));
    } else if (type === "IEND") {
      break;
    }
    offset += 12 + length;
  }
  if (interlace !== 0) throw new Error("interlaced screenshot");
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
  if (!channels || width < 1 || height < 1) throw new Error(`png colour type ${colorType}`);
  const inflated = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const rows: Buffer[] = [];
  let src = 0;
  let previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = inflated[src] ?? 0;
    src += 1;
    const row = Buffer.alloc(stride);
    for (let index = 0; index < stride; index += 1) {
      const raw = inflated[src] ?? 0;
      src += 1;
      const left = index >= channels ? (row[index - channels] ?? 0) : 0;
      const up = previous[index] ?? 0;
      const upLeft = index >= channels ? (previous[index - channels] ?? 0) : 0;
      let value = raw;
      if (filter === 1) value = raw + left;
      else if (filter === 2) value = raw + up;
      else if (filter === 3) value = raw + Math.floor((left + up) / 2);
      else if (filter === 4) value = raw + paeth(left, up, upLeft);
      else if (filter !== 0) throw new Error(`png filter ${filter}`);
      row[index] = value & 255;
    }
    rows.push(row);
    previous = row;
  }
  return {
    width,
    height,
    pixel(x, y) {
      const row = rows[Math.min(height - 1, Math.max(0, y))];
      const index = Math.min(width - 1, Math.max(0, x)) * channels;
      return {
        r: row?.[index] ?? 0,
        g: row?.[index + 1] ?? 0,
        b: row?.[index + 2] ?? 0,
        a: channels === 4 ? (row?.[index + 3] ?? 255) : 255,
      };
    },
  };
}

function parseCssColor(value: string): Rgba | null {
  const rgba = value.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+%?))?\s*\)/i);
  if (rgba) {
    const alpha = rgba[4] == null ? 1 : rgba[4].endsWith("%") ? Number(rgba[4].slice(0, -1)) / 100 : Number(rgba[4]);
    return { r: Number(rgba[1]), g: Number(rgba[2]), b: Number(rgba[3]), a: alpha };
  }
  const srgb = value.match(/color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)/i);
  if (!srgb) return null;
  const alpha = srgb[4] == null ? 1 : srgb[4].endsWith("%") ? Number(srgb[4].slice(0, -1)) / 100 : Number(srgb[4]);
  const channels = [Number(srgb[1]), Number(srgb[2]), Number(srgb[3])];
  const scale = channels.every((channel) => channel <= 1) ? 255 : 1;
  return { r: channels[0] * scale, g: channels[1] * scale, b: channels[2] * scale, a: alpha };
}

function isPaper(pixel: Rgba): boolean {
  return pixel.r >= 246 && pixel.g >= 246 && pixel.b >= 246;
}

/** color-mix at full strength serializes as color(srgb …), the same paint as rgb(). */
function samePaint(actual: string, expected: string): boolean {
  if (actual === expected) return true;
  const left = parseCssColor(actual);
  const right = parseCssColor(expected);
  if (!left || !right) return false;
  return (
    Math.abs(left.r - right.r) < 1.5 &&
    Math.abs(left.g - right.g) < 1.5 &&
    Math.abs(left.b - right.b) < 1.5 &&
    Math.abs(left.a - right.a) < 0.02
  );
}

type DeviceSample = { name: string; x: number; y: number; onDialog: boolean };

type DeviceMeasure = {
  overflow: boolean;
  textarea: number | null;
  header: string | null;
  cards: { columns: number[]; heights: number[][] } | null;
  popup: {
    align: string;
    width: number;
    bottom: number;
    left: number;
    rightGap: number;
    overflowY: string;
    pageScrolls: boolean;
    viewportWidth: number;
    viewportHeight: number;
    shellCovers: boolean;
    offenders: string[];
    controls: string[];
    samples: DeviceSample[];
  } | null;
};

async function openDevicePopup(page: Page, name: string): Promise<void> {
  if (name === "front-who-family" || name === "front-panel") {
    await page.waitForSelector("[data-testid='sign-in-panel']", { timeout: 15_000 });
    return;
  }
  if (name === "share-hive") {
    await page.waitForSelector("[data-testid='share-hive-dialog']", { timeout: 15_000 });
    return;
  }
  if (name === "create-hive") {
    await page.getByTestId("new-hive").click();
    await page.waitForSelector("[data-testid='create-hive-modal']", { timeout: 15_000 });
    return;
  }
  if (name === "delete-hive") {
    await page.getByRole("button", { name: "Options for Personal records review" }).click();
    await page.getByRole("menuitem", { name: "Delete hive" }).click();
    await page.getByRole("heading", { name: "Delete this Hive?" }).waitFor({ timeout: 15_000 });
  }
}

function popupMinHit(width: number, touch: boolean): number {
  if (touch) return 44;
  if (width === 1440 || width === 1920) return 36;
  return 44;
}

async function measureDevice(page: Page, minHit: number): Promise<DeviceMeasure> {
  return page.evaluate((floor) => {
    const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;

    function hidden(el: Element): boolean {
      let node: Element | null = el;
      while (node) {
        if (node.hasAttribute("hidden") || node.hasAttribute("inert")) return true;
        const style = getComputedStyle(node);
        if (style.display === "none" || style.visibility === "hidden") return true;
        node = node.parentElement;
      }
      return false;
    }

    let textarea: number | null = null;
    for (const area of document.querySelectorAll("textarea")) {
      if (hidden(area)) continue;
      const box = area.getBoundingClientRect();
      if (box.width < 1 || box.height < 1) continue;
      const size = Number.parseFloat(getComputedStyle(area).fontSize);
      if (textarea == null || size < textarea) textarea = size;
    }

    const bar = document.querySelector("[data-testid='signed-out-bar']");
    const header = bar ? getComputedStyle(bar).backgroundColor : null;

    const cardBoxes = [...document.querySelectorAll("#domains > button")].map((el) => el.getBoundingClientRect());
    let cards: { columns: number[]; heights: number[][] } | null = null;
    if (cardBoxes.length > 0) {
      const rows: { top: number; heights: number[] }[] = [];
      for (const box of cardBoxes) {
        const row = rows.find((entry) => Math.abs(entry.top - box.top) < 2);
        if (row) row.heights.push(box.height);
        else rows.push({ top: box.top, heights: [box.height] });
      }
      cards = { columns: rows.map((row) => row.heights.length), heights: rows.map((row) => row.heights) };
    }

    const dialog = document.querySelector("[role='dialog']");
    if (!dialog || !dialog.parentElement) {
      return { overflow, textarea, header, cards, popup: null };
    }
    const shell = dialog.parentElement;
    const box = dialog.getBoundingClientRect();
    const shellBox = shell.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const bodyOverflow = getComputedStyle(document.body).overflowY;
    const locked = bodyOverflow === "hidden" || bodyOverflow === "clip";
    const root = document.scrollingElement;
    const pageScrolls = !locked && !!root && root.scrollHeight > root.clientHeight + 1;
    function hitSize(el: Element): { width: number; height: number } {
      const box = el.getBoundingClientRect();
      if (el.getAttribute("data-hit") !== "44") return { width: box.width, height: box.height };
      const before = getComputedStyle(el, "::before");
      const width = Number.parseFloat(before.width);
      const height = Number.parseFloat(before.height);
      if (before.content === "none" || before.content === "normal" || !Number.isFinite(width) || !Number.isFinite(height)) {
        return { width: box.width, height: box.height };
      }
      return { width: Math.max(box.width, width), height: Math.max(box.height, height) };
    }

    const offenders: string[] = [];
    const measuredControls: string[] = [];
    const seen = new Set<Element>();
    const controls = [...dialog.querySelectorAll("button, [role='option']")];
    const scrim = shell.querySelector(":scope > button");
    if (scrim) controls.push(scrim);
    for (const control of controls) {
      if (seen.has(control) || hidden(control)) continue;
      seen.add(control);
      const hit = hitSize(control);
      if (hit.width < 1 || hit.height < 1) continue;
      const label = (control.getAttribute("aria-label") || control.textContent || control.tagName)
        .trim()
        .replace(/\s+/g, " ")
        .slice(0, 40);
      measuredControls.push(`${label} ${Math.round(hit.width)}x${Math.round(hit.height)}`);
      if (hit.width >= floor && hit.height >= floor) continue;
      offenders.push(`${label} ${Math.round(hit.width)}x${Math.round(hit.height)}`);
    }

    function onDialog(x: number, y: number): boolean {
      const el = document.elementFromPoint(x, y);
      return !!el && (el === dialog || dialog.contains(el));
    }

    const bottomX = Math.max(2, shellBox.right - 8);
    const bottomY = viewportHeight - 3;
    const samples = [
      { name: "top-left", x: 2, y: 2, onDialog: onDialog(2, 2) },
      { name: "bottom-right", x: bottomX, y: bottomY, onDialog: onDialog(bottomX, bottomY) },
    ];
    if (samples[1]?.onDialog) {
      let found = false;
      for (let y = 2; y < viewportHeight - 2 && !found; y += 12) {
        for (const x of [2, bottomX]) {
          if (!onDialog(x, y)) {
            samples.push({ name: "scrim", x, y, onDialog: false });
            found = true;
            break;
          }
        }
      }
    }

    return {
      overflow,
      textarea,
      header,
      cards,
      popup: {
        align: getComputedStyle(shell).alignItems,
        width: box.width,
        bottom: box.bottom,
        left: box.left - shellBox.left,
        rightGap: shellBox.right - box.right,
        overflowY: getComputedStyle(dialog).overflowY,
        pageScrolls,
        viewportWidth,
        viewportHeight,
        shellCovers:
          shellBox.left <= 1 &&
          shellBox.top <= 1 &&
          shellBox.right >= viewportWidth - 24 &&
          shellBox.bottom >= viewportHeight - 1,
        offenders,
        controls: measuredControls,
        samples,
      },
    };
  }, minHit);
}

function deviceShotProblems(name: string, width: number, scale: number, image: Buffer, data: DeviceMeasure, minHit: number): string[] {
  const problems: string[] = [];
  const tag = `${name} @ ${width}`;
  if (data.overflow) problems.push(`${tag}: page scrolls sideways`);
  if (data.textarea != null && data.textarea < 16) problems.push(`${tag}: composer font ${data.textarea}px`);
  if (name === "front" || name === "front-who-family" || name === "front-panel") {
    if (!data.cards) problems.push(`${tag}: home cards missing`);
    else {
      const expected = width < 600 ? 1 : width < 1100 ? 2 : 4;
      data.cards.columns.forEach((count, index) => {
        const last = index === data.cards!.columns.length - 1;
        if (count !== expected && !(last && count > 0 && count < expected)) {
          problems.push(`${tag}: card row ${index + 1} has ${count}, expected ${expected}`);
        }
      });
      data.cards.heights.forEach((row, index) => {
        const shortest = Math.min(...row);
        const tallest = Math.max(...row);
        if (tallest - shortest > 1) problems.push(`${tag}: card row ${index + 1} heights differ by ${(tallest - shortest).toFixed(1)}px`);
      });
    }
    const header = data.header ? parseCssColor(data.header) : null;
    if (!header || header.a < 0.85 || header.a > 0.95 || header.r < 250 || header.g < 250 || header.b < 250) {
      problems.push(`${tag}: signed-out header ${data.header || "missing"}`);
    }
  }
  if (!data.popup) {
    if (name !== "front") problems.push(`${tag}: popup missing`);
    return problems;
  }
  const popup = data.popup;
  if (!popup.shellCovers) problems.push(`${tag}: dim layer does not cover the viewport`);
  if (width < 760) {
    if (Math.abs(popup.bottom - popup.viewportHeight) > 2) {
      problems.push(`${tag}: sheet bottom ${popup.bottom.toFixed(1)} vs ${popup.viewportHeight}`);
    }
    if (popup.overflowY !== "auto" && popup.overflowY !== "scroll") problems.push(`${tag}: popup overflow ${popup.overflowY}`);
    if (popup.pageScrolls) problems.push(`${tag}: page scrolls behind the popup`);
  } else {
    if (popup.align !== "center") problems.push(`${tag}: popup align ${popup.align}`);
    if (popup.width > 480.5) problems.push(`${tag}: popup width ${popup.width.toFixed(1)}`);
    if (Math.abs(popup.left - popup.rightGap) > 16) {
      problems.push(`${tag}: popup gaps ${popup.left.toFixed(1)}px and ${popup.rightGap.toFixed(1)}px`);
    }
  }
  if (popup.offenders.length > 0) {
    problems.push(`${tag}: popup control under ${minHit}px — ${popup.offenders.slice(0, 8).join("; ")}`);
  }
  const decoded = decodePng(image);
  const scaled = Math.abs(decoded.width - width * scale) <= 2;
  const factor = scaled ? scale : decoded.width / width;
  const pixelAt = (x: number, y: number) => {
    const sx = Math.min(decoded.width - 1, Math.max(0, Math.round((x + 0.5) * factor - 0.5)));
    const sy = Math.min(decoded.height - 1, Math.max(0, Math.round((y + 0.5) * factor - 0.5)));
    return decoded.pixel(sx, sy);
  };
  const topLeft = popup.samples.find((sample) => sample.name === "top-left");
  if (!topLeft || topLeft.onDialog || isPaper(pixelAt(topLeft.x, topLeft.y))) {
    problems.push(`${tag}: dim layer misses the header`);
  }
  const bottomRight = popup.samples.find((sample) => sample.name === "bottom-right");
  if (!bottomRight) problems.push(`${tag}: bottom-right sample missing`);
  else if (!bottomRight.onDialog && isPaper(pixelAt(bottomRight.x, bottomRight.y))) {
    problems.push(`${tag}: bottom-right is paper`);
  } else if (bottomRight.onDialog) {
    const scrim = popup.samples.find((sample) => sample.name === "scrim");
    if (!scrim || isPaper(pixelAt(scrim.x, scrim.y))) problems.push(`${tag}: dim layer is not visible above the sheet`);
  }
  return problems;
}

async function main() {
  const child = await ensureServer();
  const browser = await chromium.launch();
  const failures: string[] = [];
  let shots = 0;
  const passes: {
    width: number;
    height?: number;
    names: readonly string[];
    scale: number;
    folder: string;
    checks: boolean;
    device?: boolean;
  }[] = [
    { width: 390, height: 844, names: deviceShots, scale: 3, folder: "390-scale-3", checks: true, device: true },
    { width: 820, height: 1180, names: deviceShots, scale: 2, folder: "820-scale-2", checks: true, device: true },
    { width: 1180, height: 820, names: deviceShots, scale: 2, folder: "1180-scale-2", checks: true, device: true },
    ...widths.map((width) => ({ width, names: pages, scale: 1, folder: String(width), checks: true })),
    {
      width: hiveWide,
      names: pages.filter((name) => hivePhonePages.has(name) || yourHivesPages.has(name) || homeWide.has(name)),
      scale: 1,
      folder: String(hiveWide),
      checks: true,
    },
    {
      width: hiveWide,
      names: [...homeWide],
      scale: 1.25,
      folder: "1920-scale-1.25",
      checks: false,
    },
    {
      width: 390,
      names: [...homeWide],
      scale: 2,
      folder: "390-scale-2",
      checks: false,
    },
  ];
  try {
    for (const { width, names, scale, folder, checks, height: passHeight, device } of passes) {
      const dir = path.join(outRoot, folder);
      await mkdir(dir, { recursive: true });
      const height = passHeight ?? shotHeight(width);
      const h1Left: { name: string; x: number }[] = [];
      for (const name of names) {
        const page = await browser.newPage({
          viewport: { width, height },
          deviceScaleFactor: scale,
          ...(device ? { hasTouch: true, isMobile: width < 760 } : {}),
        });
        const gallery = device ? (deviceGallery[name] ?? name) : name;
        const url = `${baseUrl}/dev/gallery/${gallery}`;
        const pageProblems: string[] = [];
        page.on("pageerror", (error) => {
          pageProblems.push(error.message.split("\n")[0] ?? "pageerror");
        });
        page.on("console", (msg) => {
          if (msg.type() !== "error") return;
          const text = msg.text();
          if (/hydrat/i.test(text)) pageProblems.push(text.split("\n")[0] ?? text);
        });
        const noteProblems = () => {
          if (pageProblems.length > 0) {
            failures.push(`${name} @ ${width}: ${pageProblems.slice(0, 3).join(" | ")}`);
          }
        };
        try {
          const response = await page.goto(url, { waitUntil: "networkidle", timeout: 60_000 });
          if (!response || response.status() >= 400) {
            failures.push(`${name} @ ${width}: HTTP ${response?.status() ?? "none"}`);
            noteProblems();
            continue;
          }
          try {
            await page.waitForFunction(() => document.documentElement.dataset.hydrated === "1", { timeout: 15_000 });
          } catch {
            failures.push(`${name} @ ${width}: not hydrated`);
            noteProblems();
            continue;
          }
          const finalPath = new URL(page.url()).pathname;
          if (name === "loader") await page.waitForSelector(".hive-loader", { timeout: 5_000 });
          if (homeDialogs.has(name)) {
            await page.waitForSelector("[data-testid='sign-in-panel']", { timeout: 15_000 });
          }
          if (device) await openDevicePopup(page, name);
          const shotPath = path.join(dir, `${name}.png`);
          const image = device ? await page.screenshot({ type: "png" }) : null;
          if (image) await writeFile(shotPath, image);
          else await page.screenshot({ path: shotPath, fullPage: false });
          shots += 1;
          if (device) {
            if (finalPath !== `/dev/gallery/${gallery}`) {
              failures.push(`${name} @ ${width}: redirected to ${finalPath}`);
            } else if (image) {
              const minHit = popupMinHit(width, true);
              const measured = await measureDevice(page, minHit);
              const found = deviceShotProblems(name, width, scale, image, measured, minHit);
              if (found.length === 0) console.log(`${name} @ ${width} ok`);
              if (measured.popup && (name === "front-who-family" || name === "delete-hive" || name === "create-hive")) {
                console.log(`${name} @ ${width} controls: ${measured.popup.controls.join(" | ")}`);
              }
              for (const problem of found) console.log(`  ${problem}`);
              failures.push(...found);
            }
            noteProblems();
            continue;
          }
          if (width === 1440 && name === "front-who-family") {
            const desktopControls = await page.evaluate(() => {
              const dialog = document.querySelector("[role='dialog']");
              if (!dialog) return [] as string[];
              return [...dialog.querySelectorAll("button")].map((el) => {
                const box = el.getBoundingClientRect();
                const label = (el.getAttribute("aria-label") || el.textContent || el.tagName)
                  .trim()
                  .replace(/\s+/g, " ")
                  .slice(0, 40);
                return `${label} ${Math.round(box.width)}x${Math.round(box.height)}`;
              });
            });
            console.log(`${name} @ 1440 controls: ${desktopControls.join(" | ")}`);
          }
          if (!checks) {
            noteProblems();
            continue;
          }
          if (name === "report" || name === "report-parent" || name === "report-pro") {
            const pdfButtons = await pdfButtonCount(page, width);
            if (pdfButtons !== 1) failures.push(`${name} @ ${width}: ${pdfButtons} Print or save as PDF buttons`);
          }
          if ((name === "report-parent" || name === "report-pro") && width === 1440) {
            const printProblem = await reportPdf(page, name);
            if (printProblem) failures.push(printProblem);
          }
          if (finalPath !== `/dev/gallery/${name}`) {
            failures.push(`${name} @ ${width}: redirected to ${finalPath}`);
            noteProblems();
            continue;
          }
          const result = await measure(page, width);
          if (result.overflow) failures.push(`${name} @ ${width}: page scrolls sideways`);
          if (width === 390 && result.offenders.length > 0) {
            const shown = result.offenders.slice(0, 10).join("; ");
            const extra = result.offenders.length > 10 ? ` (+${result.offenders.length - 10} more)` : "";
            failures.push(`${name} @ 390: under 44px — ${shown}${extra}`);
          }
          if (width === 390 && hivePhonePages.has(name)) {
            const bars = await phoneBarsInView(page);
            if (bars) failures.push(`${name} @ 390: phone bars — ${bars}`);
          }
          const expectedTab = pageTab[name];
          if (expectedTab) {
            const tabs = await visibleCurrentTabs(page);
            if (tabs.length !== 1 || tabs[0] !== expectedTab) {
              failures.push(`${name} @ ${width}: current page ${tabs.join(", ") || "none"}, expected ${expectedTab}`);
            }
          }
          const bodyText = await page.locator("body").innerText();
          if (bodyText.includes("Nothing needed from you")) {
            failures.push(`${name} @ ${width}: shows Nothing needed from you`);
          }
          const namelessChips = await page.evaluate(() =>
            [...document.querySelectorAll("[data-testid='source-ref']")].filter((el) => {
              const text = el.textContent ?? "";
              return text.startsWith("·") || text.startsWith(" ·") || text.trimStart().startsWith("·");
            }).length,
          );
          if (namelessChips > 0) failures.push(`${name} @ ${width}: ${namelessChips} chips start with ·`);
          if (width === 820) {
            const overlap = await page.evaluate(() => {
              const boxOf = (el: Element | null) => {
                if (!el) return null;
                const box = el.getBoundingClientRect();
                const style = getComputedStyle(el);
                if (box.width < 1 || box.height < 1 || style.display === "none" || style.visibility === "hidden") return null;
                return box;
              };
              const logo = boxOf(document.querySelector("[data-testid='header-logo-column'] a"));
              const search = boxOf(
                document.querySelector("[data-testid='omni']") ??
                  document.querySelector("[data-testid='hives-find']") ??
                  document.querySelector("[data-testid='header-find-client']"),
              );
              if (!logo || !search) return false;
              return logo.right > search.left + 1 && logo.left < search.right - 1 && logo.bottom > search.top + 1 && logo.top < search.bottom - 1;
            });
            if (overlap) failures.push(`${name} @ 820: header logo overlaps the search box`);
          }
          if (hivePhonePages.has(name)) {
            const headerText = await page.evaluate(() => {
              const parts = ["hive-workspace-head", "hive-header-actions", "section-head"].map(
                (id) => document.querySelector(`[data-testid="${id}"]`)?.textContent ?? "",
              );
              return parts.join("\n");
            });
            if (headerText.includes("People in this hive")) {
              failures.push(`${name} @ ${width}: People in this hive in the hive header`);
            }
            const frame = await page.evaluate(() => {
              const shown = (el: Element | null) => {
                if (!el) return false;
                const box = el.getBoundingClientRect();
                const style = getComputedStyle(el);
                return box.width > 1 && box.height > 1 && style.display !== "none" && style.visibility !== "hidden";
              };
              const header = document.querySelector("[data-testid='app-header']");
              const side = document.querySelector("[data-testid='hive-left-menu']");
              const rail = document.querySelector("[data-testid='hive-menu-rail']");
              const current = [...document.querySelectorAll("[aria-current='page']")].find((el) => shown(el)) ?? null;
              return {
                header: header ? getComputedStyle(header).backgroundColor : "",
                side: shown(side) ? getComputedStyle(side!).backgroundColor : "",
                rail: shown(rail) ? getComputedStyle(rail!).backgroundColor : "",
                currentBg: current ? getComputedStyle(current).backgroundColor : "",
                currentColor: current ? getComputedStyle(current).color : "",
              };
            });
            const white = "rgb(255, 255, 255)";
            const cellBlue = "rgb(26, 86, 196)";
            if (!samePaint(frame.header, white)) failures.push(`${name} @ ${width}: top bar ${frame.header || "missing"}`);
            if (frame.side && !samePaint(frame.side, white)) failures.push(`${name} @ ${width}: sidebar ${frame.side}`);
            if (frame.rail && !samePaint(frame.rail, white)) failures.push(`${name} @ ${width}: menu rail ${frame.rail}`);
            const currentPaint = width === 390 ? frame.currentColor : frame.currentBg;
            if (!samePaint(currentPaint, cellBlue)) {
              failures.push(`${name} @ ${width}: current menu item ${currentPaint || "missing"}`);
            }
          }
          if (yourHivesPages.has(name)) {
            const currentBg = await page.evaluate(() => {
              const current = document.querySelector("[data-testid='hives-left-menu'] [aria-current='page']");
              return current ? getComputedStyle(current).backgroundColor : "";
            });
            const expectsMenu = name === "hives-firm" || name === "hives-mixed";
            if (expectsMenu && !samePaint(currentBg, "rgb(26, 86, 196)")) {
              failures.push(`${name} @ ${width}: current menu item ${currentBg || "missing"}`);
            }
          }
          if (width === 1440 && hivePhonePages.has(name)) {
            const askAlign = await page.evaluate(() => {
              const h1 = document.querySelector("[data-testid='hive-page-column'] h1");
              const ask = document.querySelector("[data-testid='section-ask']");
              if (!h1 || !ask) return null;
              const askBox = ask.getBoundingClientRect();
              if (askBox.height < 1) return null;
              return Math.abs(askBox.top - h1.getBoundingClientRect().top);
            });
            if (askAlign != null && askAlign > 6) {
              failures.push(`${name} @ 1440: Ask top is ${askAlign.toFixed(1)}px from the h1`);
            }
          }
          if (width === 1440 && (name === "overview-parent" || name === "overview-parent-with-pro")) {
            const cardAbove = await page.evaluate(() => {
              const card = document.querySelector("[data-testid='overview-invite'], [data-testid='overview-professionals']");
              const papers = document.getElementById("overview-missing");
              if (!card || !papers) return "missing";
              return card.getBoundingClientRect().top < papers.getBoundingClientRect().top ? "above" : "below";
            });
            if (cardAbove !== "above") {
              failures.push(`${name} @ 1440: invite or professional card is ${cardAbove} Papers to ask the school for`);
            }
          }
          if (name === "overview-parent" && width === 390) {
            const action = await page.locator('[data-testid="hive-phone-action"]').innerText();
            if (!action.includes("See papers to find")) {
              failures.push("overview-parent @ 390: action bar missing See papers to find");
            }
          }
          if ((width === 1440 || width === hiveWide) && hivePhonePages.has(name)) {
            const measured = await measureColumn(page);
            if (measured.h1 == null) {
              failures.push(`${name} @ ${width}: page h1 missing`);
            } else {
              h1Left.push({ name, x: measured.h1 });
            }
            if (width === hiveWide) {
              if (measured.left == null || measured.right == null) {
                failures.push(`${name} @ ${width}: page column missing`);
              } else if (Math.abs(measured.left - measured.right) > 2) {
                failures.push(
                  `${name} @ ${width}: column gaps ${measured.left.toFixed(1)}px and ${measured.right.toFixed(1)}px`,
                );
              }
            }
          }
          noteProblems();
        } catch (error) {
          noteProblems();
          const message = error instanceof Error ? error.message.split("\n")[0] : String(error);
          const finalPath = (() => {
            try {
              return new URL(page.url()).pathname;
            } catch {
              return "";
            }
          })();
          if (finalPath && finalPath !== `/dev/gallery/${name}`) {
            failures.push(`${name} @ ${width}: redirected to ${finalPath}`);
          } else {
            failures.push(`${name} @ ${width}: ${message}`);
          }
        } finally {
          await page.close();
        }
      }
      if (width === 1440 || width === hiveWide) {
        if (h1Left.length > 1) {
          const min = Math.min(...h1Left.map((sample) => sample.x));
          const max = Math.max(...h1Left.map((sample) => sample.x));
          if (max - min > 1) {
            const detail = h1Left.map((sample) => `${sample.name} ${sample.x.toFixed(1)}`).join(", ");
            failures.push(`h1 alignment @ ${width}: ${detail}`);
          }
        }
      }
    }
    try {
      const desktop = await browser.newPage({ viewport: { width: 1440, height: shotHeight(1440) }, deviceScaleFactor: 1 });
      await desktop.goto(`${baseUrl}/dev/gallery/my-hives`, { waitUntil: "networkidle", timeout: 60_000 });
      await desktop.getByTestId("new-hive").click();
      await desktop.waitForSelector("[data-testid='create-hive-modal']", { timeout: 15_000 });
      const sizes = await desktop.evaluate(() => {
        const dialog = document.querySelector("[data-testid='create-hive-modal'] [role='dialog']");
        if (!dialog) return [] as string[];
        return [...dialog.querySelectorAll("button")].map((el) => {
          const box = el.getBoundingClientRect();
          if (box.width < 1 || box.height < 1) return "";
          const label = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
          return `${label} ${Math.round(box.width)}x${Math.round(box.height)}`;
        }).filter((line) => line.length > 0);
      });
      console.log(`create-hive @ 1440 controls: ${sizes.join(" | ")}`);
      await desktop.close();
    } catch (error) {
      console.log(`create-hive @ 1440 controls: ${error instanceof Error ? error.message.split("\n")[0] : error}`);
    }
  } finally {
    await browser.close();
    if (child?.pid) {
      if (process.platform === "win32") {
        spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore", shell: true });
      } else {
        child.kill();
      }
    }
  }
  const wideCount = pages.filter((name) => hivePhonePages.has(name) || yourHivesPages.has(name) || homeWide.has(name)).length;
  console.log(
    `ui:shots ${shots} shots (${pages.length} pages × ${widths.join(", ")}, plus ${wideCount} pages at ${hiveWide} scale 1, home pages at 1920 scale 1.25 and 390 scale 2, plus phone 390×844 scale 3, tablet 820×1180 scale 2 and 1180×820 scale 2). Failures: ${failures.length}.`,
  );
  for (const failure of failures) console.log(`  ${failure}`);
  if (failures.length > 0) process.exit(1);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
