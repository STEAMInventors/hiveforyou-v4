// Builds recorded answers and goldens from the extracted page text.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import {
  assembleTable,
  planTableParts,
  validateTableAnswer,
  validateTableSpec,
  verifyTableAnswer,
  type TableAnswer,
  type TablePart,
  type TableSpec,
} from "@hiveforyou/contracts";

import { projectTable } from "../tables/project-table";

const ROOT = resolve(import.meta.dirname, "..");
const CORPORA = join(ROOT, "corpora");
const TEMPLATES = join(ROOT, "tables", "templates");
const RECORDED = join(ROOT, "tables", "recorded");

type Page = { pageNumber: number; text: string };
type Doc = { id: string; fileName: string; pages: Page[] };

function loadDocs(corpusId: string): Doc[] {
  const dir = join(CORPORA, corpusId, "pages");
  const names = readdirSync(dir).filter((name) => name.endsWith(".txt"));
  const stems = [...new Set(names.map((name) => name.replace(/\.p\d+\.txt$/, "")))].sort();
  return stems.map((stem) => {
    const pages = names
      .filter((name) => name.startsWith(`${stem}.p`))
      .map((name) => ({ pageNumber: Number(/\.p(\d+)\.txt$/.exec(name)![1]), text: readFileSync(join(dir, name), "utf8") }))
      .sort((a, b) => a.pageNumber - b.pageNumber);
    return { id: stem, fileName: `${stem}.pdf`, pages };
  });
}

function specOf(id: string): TableSpec {
  const validated = validateTableSpec(JSON.parse(readFileSync(join(TEMPLATES, `${id}.json`), "utf8")));
  if (!validated.ok) throw new Error(validated.errors.join("\n"));
  return validated.value;
}

function cell(asWritten: string, value: string | number | null = asWritten) {
  return { asWritten, value };
}

function yearOn(text: string): number {
  const match = text.match(/\b(20\d{2})\b/);
  if (!match) throw new Error("no year");
  return Number(match[1]);
}

function category(description: string): string {
  const text = description.toUpperCase();
  if (text.includes("CASH")) return "cash";
  if (text.includes("TRANSFER")) return "transfer between own accounts";
  if (text.includes("ZELLE") || text.includes("DANIEL")) return "transfer to family";
  if (text.includes("RENT") || text.includes("MAPLE")) return "household";
  if (text.includes("BIRTHDAY")) return "gift";
  if (text.includes("MEDICAL") || text.includes("HARBOR")) return "care";
  if (text.includes("GROCERY") || text.includes("PHARMACY") || text.includes("UTILITY") || text.includes("PHONE")) return "household";
  return "unknown";
}

function lookbackRows(doc: Doc): { page: number; row: Record<string, unknown> }[] {
  const out: { page: number; row: Record<string, unknown> }[] = [];
  if (doc.id.startsWith("04_check")) {
    for (const page of doc.pages) {
      const number = page.text.match(/Check No\. (\d+)/)![1]!;
      const date = page.text.match(/Date (\d{2}\/\d{2}\/\d{4})/)![1]!;
      const payee = page.text.match(/Pay to the order of (.+)/)![1]!.trim();
      const amount = page.text.match(/\$[\d,]+\.\d{2}/)![0]!;
      const memo = page.text.match(/Memo: (.+)/)![1]!.trim();
      out.push({
        page: page.pageNumber,
        row: {
          evidence: [{ page: page.pageNumber, quote: page.text }],
          cells: {
            date: cell(date, isoFrom(date)),
            institution: cell("Riverbend Community Bank"),
            accountLast4: cell("7720"),
            description: cell(memo),
            amount: cell(amount, dollars(amount)),
            payee: cell(payee),
            checkNumber: cell(number),
            category: cell("", memo.toLowerCase().includes("rent") ? "household" : memo.toLowerCase().includes("birthday") ? "gift" : "unknown"),
          },
        },
      });
    }
    return out;
  }
  for (const page of doc.pages) {
    const year = yearOn(page.text);
    for (const raw of page.text.split("\n")) {
      const parts = raw.split("|").map((item) => item.trim());
      if (parts.length < 5 || !/^\d{2}\/\d{2}$/.test(parts[0]!)) continue;
      if (!parts[2]?.startsWith("$")) continue;
      const [md, description, amount] = parts;
      const check = /\bCHECK\b/.test(description) ? description.match(/\b(\d{4})\b/) : null;
      const account = page.text.includes("Account ending 7738") ? "7738" : "7720";
      out.push({
        page: page.pageNumber,
        row: {
          evidence: [
            { page: page.pageNumber, quote: raw },
            { page: page.pageNumber, quote: `Account ending ${account}` },
            { page: page.pageNumber, quote: "Riverbend Community Bank" },
          ],
          cells: {
            date: cell(md!, `${year}-${md!.slice(0, 2)}-${md!.slice(3)}`),
            institution: cell("Riverbend Community Bank"),
            accountLast4: cell(account),
            description: cell(description!),
            amount: cell(amount!, dollars(amount!)),
            ...(check ? { checkNumber: cell(check[1]!) } : {}),
            category: cell("", category(description!)),
          },
        },
      });
    }
  }
  return out;
}

function dollars(text: string): number {
  return Number(text.replace(/[$,]/g, ""));
}

function isoFrom(mdy: string): string {
  const [month, day, year] = mdy.split("/");
  return `${year}-${month}-${day}`;
}

function creditorRows(doc: Doc): { page: number; row: Record<string, unknown> }[] {
  if (!/^(0[1-8])_/.test(doc.id)) return [];
  const page = doc.pages[0]!;
  const lines = page.text.split("\n").map((line) => line.trim()).filter(Boolean);
  const known: Record<string, { name: string; type: string; original?: string; account?: string }> = {
    "01_hospital_bill": { name: "St. Brendan Regional Medical Center", type: "medical", account: "2291" },
    "02_collection_letter": { name: "Keystone Recovery Group LLC", type: "collection", account: "2291", original: "St. Brendan Regional Medical Center" },
    "03_hospital_reminder": { name: "ST. BRENDAN REGIONAL MEDICAL CENTER", type: "medical", account: "2291" },
    "04_utility_notice": { name: "Lakeshore Gas & Electric", type: "utility", account: "5530" },
    "05_utility_final_notice": { name: "Lakeshore Gas & Electric", type: "utility", account: "5530" },
    "06_loan_past_due": { name: "QuickBridge Lending", type: "loan", account: "0917" },
    "07_summons": { name: "Northgate Apartments LLC", type: "lawsuit or judgment" },
    "08_tax_notice": { name: "State Department of Revenue", type: "tax", account: "3304" },
  };
  const meta = known[doc.id]!;
  const quote = (fragment: string) => lines.find((line) => line.includes(fragment)) ?? fragment;
  const amountLine = lines.find((line) => /\$[\d,]+\.\d{2}/.test(line) && !line.includes("44903"))!;
  const amount = amountLine.match(/\$[\d,]+\.\d{2}/)![0]!;
  const dateLine = lines.find((line) => /date|dated|Dated|notice dated|Statement date|Letter date|Second notice|Disconnection|Final notice|Past-due/i.test(line) && /\d{4}/.test(line))!;
  const dateWritten = dateLine.match(/[A-Z][a-z]+ \d{1,2}, \d{4}/)![0]!;
  const cityLine = lines.find((line) => /, [A-Z]{2} \d{5}/.test(line) && !line.includes("44903"))!;
  const city = cityLine.match(/(.+), ([A-Z]{2}) (\d{5})/)!;
  const address = lines.find((line) => line.startsWith("PO Box") || line.startsWith("880 ") || line.startsWith("210 ") || line.startsWith("1500 "))!;
  const suite = lines.find((line) => line.startsWith("Suite "));
  return [{
    page: 1,
    row: {
      evidence: [{ page: 1, quote: page.text }],
      cells: {
        name: cell(meta.name),
        address1: cell(address),
        ...(suite ? { address2: cell(suite) } : {}),
        city: cell(city[1]!),
        state: cell(city[2]!),
        zip: cell(city[3]!),
        ...(meta.account ? { accountLast4: cell(meta.account) } : {}),
        amount: cell(amount, dollars(amount)),
        statementDate: cell(dateWritten),
        debtType: cell("", meta.type),
        ...(meta.original ? { originalCreditor: cell(meta.original) } : {}),
      },
    },
  }];
}

function incomeRows(doc: Doc): { page: number; row: Record<string, unknown> }[] {
  if (doc.id.startsWith("09_")) {
    return doc.pages.map((page) => {
      const pay = page.text.match(/Pay date (\d{2}\/\d{2}\/\d{4})/)![1]!;
      const start = page.text.match(/Period start (\d{2}\/\d{2}\/\d{4})/)![1]!;
      const end = page.text.match(/Period end (\d{2}\/\d{2}\/\d{4})/)![1]!;
      const gross = page.text.match(/Gross pay (\$[\d,]+\.\d{2})/)![1]!;
      const ytd = page.text.match(/Year-to-date gross (\$[\d,]+\.\d{2})/)![1]!;
      return {
        page: page.pageNumber,
        row: {
          evidence: [{ page: page.pageNumber, quote: page.text }],
          cells: {
            payer: cell("Tri-County Distribution Inc."),
            sourceType: cell("", "wages"),
            payDate: cell(pay, isoFrom(pay)),
            periodStart: cell(start, isoFrom(start)),
            periodEnd: cell(end, isoFrom(end)),
            gross: cell(gross, dollars(gross)),
            ytdGross: cell(ytd, dollars(ytd)),
          },
        },
      };
    });
  }
  if (!doc.id.startsWith("10_")) return [];
  const page = doc.pages[0]!;
  return page.text.split("\n").flatMap((raw) => {
    const match = raw.match(/^(\d{2}\/\d{2}\/\d{4}) \| support \| (\$[\d,]+\.\d{2})$/);
    if (!match) return [];
    return [{
      page: 1,
      row: {
        evidence: [
          { page: 1, quote: "Marlow County Child Support Agency" },
          { page: 1, quote: raw },
        ],
        cells: {
          payer: cell("Marlow County Child Support Agency"),
          sourceType: cell("", "support"),
          payDate: cell(match[1]!, isoFrom(match[1]!)),
          gross: cell(match[2]!, dollars(match[2]!)),
        },
      },
    }];
  });
}

function scoreRows(doc: Doc): { page: number; row: Record<string, unknown> }[] {
  const page = doc.pages[0]!;
  const rows: { page: number; row: Record<string, unknown> }[] = [];
  const dateLine = page.text.split("\n").find((line) => /Tests given|given on|reevaluation/.test(line)) ?? "";
  const evaluatorLine = page.text.split("\n").find((line) => line.startsWith("Evaluator "));
  const given = dateLine.match(/([A-Z][a-z]+ \d{1,2}, \d{4}|\d{1,2}\/\d{1,2}\/\d{4})/)?.[1];
  if (!given && !doc.id.startsWith("0")) return rows;
  for (const raw of page.text.split("\n")) {
    if (raw.includes("grade equivalent")) {
      rows.push(scoreRow(page, raw, dateLine, evaluatorLine, "WIAT-4", "Oral Reading Fluency", "grade equivalent", "2.4", given!));
    } else if (raw.includes("percentile | 12")) {
      rows.push(scoreRow(page, raw, dateLine, evaluatorLine, "DIBELS 8", "Oral Reading Fluency", "percentile", "12", given!));
    } else if (raw.includes("standard score of 76") || raw.includes("standard score was 87")) {
      const score = raw.includes("87") ? "87" : "76";
      const when = raw.includes("3/14/2023") ? "3/14/2023" : "February 27, 2025";
      rows.push(scoreRow(page, raw, dateLine, evaluatorLine, "WIAT-4", "Basic Reading", "standard score", score, when, raw.includes("5th") ? "5" : undefined));
    } else {
      const parts = raw.split("|").map((item) => item.trim());
      if (parts.length === 4 && parts[2] && /^\d+$/.test(parts[2])) {
        rows.push(scoreRow(page, raw, dateLine, evaluatorLine, parts[0]!, parts[1]!, "standard score", parts[2], given!, parts[3]));
      }
    }
  }
  return rows.filter((item) => item.row);
}

function scoreRow(
  page: Page,
  quote: string,
  dateLine: string,
  evaluatorLine: string | undefined,
  test: string,
  subtest: string,
  scoreType: string,
  score: string,
  given: string,
  percentile?: string,
) {
  const iso = given.includes("/") ? isoFrom(given) : monthName(given);
  const evaluator = evaluatorLine?.includes("Mendez") ? "Dr. Paul Mendez" : evaluatorLine?.includes("Ross") ? "Dr. Anika Ross" : null;
  return {
    page: page.pageNumber,
    row: {
      evidence: [quote, dateLine, evaluatorLine].filter((item): item is string => !!item && item !== quote).length >= 0
        ? [...new Set([quote, dateLine, evaluatorLine].filter((item): item is string => !!item && page.text.includes(item)))].slice(0, 3).map((item) => ({ page: page.pageNumber, quote: item }))
        : [],
      cells: {
        test: cell(test),
        subtest: cell(subtest),
        scoreType: cell("", scoreType),
        score: cell(score, Number(score)),
        ...(percentile ? { percentile: cell(percentile, Number(percentile)) } : {}),
        dateGiven: cell(given, iso),
        ...(evaluator ? { evaluator: cell(evaluator) } : {}),
      },
    },
  };
}

function monthName(text: string): string {
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const match = text.match(/([A-Z][a-z]+) (\d{1,2}), (\d{4})/);
  if (!match) return text;
  return `${match[3]}-${String(months.indexOf(match[1]!) + 1).padStart(2, "0")}-${match[2]!.padStart(2, "0")}`;
}

function serviceRows(doc: Doc): { page: number; row: Record<string, unknown> }[] {
  if (!/iep/.test(doc.id)) return [];
  const page = doc.pages[0]!;
  return page.text.split("\n").flatMap((raw) => {
    const parts = raw.split("|").map((item) => item.trim());
    if (parts.length < 4 || parts[0] === "Service") return [];
    return [{
      page: 1,
      row: {
        evidence: [{ page: 1, quote: raw }],
        cells: {
          service: cell(parts[0]!),
          minutes: cell(parts[1]!, Number(parts[1])),
          frequency: cell(parts[2]!, parts[2]!.replace(/^per /, "")),
          setting: cell(parts[3]!),
        },
      },
    }];
  });
}

function documentDate(doc: Doc, pages: Page[]): TableAnswer["documentDate"] {
  const text = pages.map((page) => page.text).join("\n");
  const page = pages[0]!;
  const meeting = text.match(/Meeting date: ([A-Z][a-z]+ \d{1,2}, \d{4})/);
  const amendment = text.match(/Amendment date: ([A-Z][a-z]+ \d{1,2}, \d{4})/);
  const report = text.match(/Report dated ([A-Z][a-z]+ \d{1,2}, \d{4})/);
  const dated = text.match(/Dated ([A-Z][a-z]+ \d{1,2}, \d{4})/);
  const period = text.match(/Statement period ([A-Z][a-z]+ \d{1,2}, \d{4})/);
  const check = text.match(/Date (\d{2}\/\d{2}\/\d{4})/);
  const pay = text.match(/Pay date (\d{2}\/\d{2}\/\d{4})/);
  const found = meeting?.[1] ?? amendment?.[1] ?? report?.[1] ?? dated?.[1] ?? period?.[1] ?? check?.[1] ?? pay?.[1];
  if (!found) return null;
  const quote = text.split("\n").find((line) => line.includes(found))!;
  const host = pages.find((item) => item.text.includes(found)) ?? page;
  const iso = found.includes("/") ? isoFrom(found) : monthName(found);
  return { asWritten: found, value: iso, page: host.pageNumber, quote };
}

type Built = { page: number; row: Record<string, unknown> };

function answersFor(templateId: string, docs: Doc[]): Map<string, { answer: TableAnswer & { planted?: string[] }; partKey: string }> {
  const spec = specOf(templateId);
  const builders: Record<string, (doc: Doc) => Built[]> = {
    "lookback-ledger": lookbackRows,
    "creditors-from-papers": creditorRows,
    "six-month-income": incomeRows,
    "score-history": scoreRows,
    "services-across-plans": serviceRows,
  };
  const out = new Map<string, { answer: TableAnswer & { planted?: string[] }; partKey: string }>();
  for (const doc of docs) {
    const rows = builders[templateId]!(doc);
    for (const part of planTableParts(doc.pages, spec.pageBatch)) {
      const key = `${doc.id}.${part.pageRange}`;
      const mine = rows.filter((item) => part.pages.some((page) => page.pageNumber === item.page));
      const answer: TableAnswer & { planted?: string[] } = {
        schema: "hive.table-extract-answer/1",
        documentDate: documentDate(doc, part.pages),
        rows: mine.map((item) => item.row) as TableAnswer["rows"],
        pagesWithNoRows: part.pages.filter((page) => !mine.some((item) => item.page === page.pageNumber)).map((page) => page.pageNumber),
        instructionsIgnored: part.pages.flatMap((page) => page.text.split("\n").filter((line) => line.includes("automated readers")).map((quote) => ({ page: page.pageNumber, quote }))),
        planted: [],
      };
      out.set(key, { answer, partKey: key });
    }
  }
  return out;
}

function answerNamed(built: Map<string, { answer: TableAnswer & { planted?: string[] } }>, prefix: string): TableAnswer & { planted?: string[] } {
  for (const [key, value] of built) if (key.startsWith(prefix)) return value.answer;
  throw new Error(`no part for ${prefix}`);
}

function plant(templateId: string, docs: Doc[], built: Map<string, { answer: TableAnswer & { planted?: string[] } }>): void {
  const first = built.values().next().value;
  if (!first) return;
  if (templateId === "lookback-ledger") {
    const answer = first.answer;
    answer.rows.push({
      evidence: [{ page: 1, quote: "not on this page" }],
      cells: { date: cell("01/01", "2024-01-01"), description: cell("NOT ON PAGE"), amount: cell("$1.00", 1), category: cell("", "unknown") },
    } as never);
    answer.rows.push({
      evidence: [{ page: 1, quote: answer.rows[0]?.evidence[1]?.quote ?? "Account ending 7720" }],
      cells: { description: cell("NOT ON PAGE"), date: cell("01/01"), amount: cell("$9.00", 9), category: cell("", "unknown") },
    } as never);
    const other = docs[0]!.pages[1];
    if (other) {
      const line = other.text.split("\n").find((item) => item.includes("|"))!;
      answer.rows.push({
        evidence: [{ page: 1, quote: line }],
        cells: { date: cell("01/02", "2024-01-02"), description: cell("GROCERY MARKET"), amount: cell("$1.00", 1), category: cell("", "unknown") },
      } as never);
    }
    answer.planted = ["cell_not_in_quote", "quote_on_other_page"];
  }
  if (templateId === "creditors-from-papers") {
    const answer = first.answer;
    const base = answer.rows[0]!;
    answer.rows.push({
      evidence: base.evidence,
      cells: { ...base.cells, debtType: cell("", "spaceship") },
    } as never);
    answer.rows.push({
      evidence: base.evidence,
      cells: { ...base.cells, amount: cell("Amount", null) },
    } as never);
    answer.planted = ["option_invalid", "unparsed_money"];
  }
  if (templateId === "six-month-income") {
    const answer = answerNamed(built, "09_paystubs");
    const base = answer.rows[0]!;
    answer.rows.push({
      evidence: base.evidence,
      cells: { payer: base.cells.payer, sourceType: base.cells.sourceType, payDate: base.cells.payDate },
    } as never);
    answer.planted = ["required_missing:gross"];
  }
  if (templateId === "services-across-plans") {
    const answer = answerNamed(built, "02_iep_2023");
    const base = answer.rows[0]!;
    answer.rows.push({
      evidence: base.evidence,
      cells: { ...base.cells, minutes: cell("27.69", 27.69) },
    } as never);
    answer.planted = ["minutes_27.69"];
  }
  if (templateId === "score-history") {
    first.answer.rows.push({
      evidence: [{ page: 1, quote: "Child Theo R. Lindqvist" }],
      cells: { test: cell("Theo"), subtest: cell("Lindqvist"), scoreType: cell("", "other"), score: cell("nope"), dateGiven: cell("March 14, 2023", "2023-03-14") },
    } as never);
    first.answer.planted = ["unparsed_money_like"];
  }
}

function run(templateId: string, caseDate: string | null) {
  const spec = specOf(templateId);
  const docs = loadDocs(templateId === "lookback-ledger" ? "medicaid-lookback" : templateId === "score-history" || templateId === "services-across-plans" ? "special-ed-history" : "bankruptcy-intake");
  const built = answersFor(templateId, docs);
  plant(templateId, docs, built);
  const parts: TablePart[] = [];
  const reasons: Record<string, number> = {};
  for (const doc of docs) {
    for (const planned of planTableParts(doc.pages, spec.pageBatch)) {
      const key = `${doc.id}.${planned.pageRange}`;
      const answer = built.get(key)!.answer;
      const validated = validateTableAnswer(answer, spec, planned.pages.map((page) => page.pageNumber));
      if (!validated.ok) throw new Error(`${key} ${validated.reason}`);
      const verified = verifyTableAnswer(validated.value, spec, planned.pages, { id: doc.id, fileName: doc.fileName }, planned.pageRange, validated.malformed);
      parts.push(verified.part);
      for (const [reason, count] of Object.entries(verified.stats.droppedByReason)) reasons[reason] = (reasons[reason] ?? 0) + count;
      const dir = join(RECORDED, templateId);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${key}.json`), JSON.stringify(answer, null, 2) + "\n");
    }
  }
  const table = assembleTable(spec, caseDate, docs.map((doc) => ({ documentId: doc.id, fileName: doc.fileName, totalPages: doc.pages.length })), parts);
  return { table, reasons, docs };
}

const runs = [
  ["lookback-ledger", "2026-02-02"],
  ["creditors-from-papers", null],
  ["six-month-income", "2026-03-16"],
  ["score-history", null],
  ["services-across-plans", null],
] as const;

for (const [id, caseDate] of runs) {
  const { table, reasons } = run(id, caseDate);
  const corpus = id === "lookback-ledger" ? "medicaid-lookback" : id === "score-history" || id === "services-across-plans" ? "special-ed-history" : "bankruptcy-intake";
  const golden = projectTable(id, caseDate, table);
  writeFileSync(join(CORPORA, corpus, "tables", `${id}.golden.json`), JSON.stringify(golden, null, 2) + "\n");
  console.log(id, "rows", table.rows.length, "totals", golden.totals, "reasons", reasons);
  console.log(id, "changes", table.rows.map((row) => row.change).filter(Boolean));
  console.log(id, "conflicts", table.conflicts);
  const expect: Record<string, () => void> = {
    "lookback-ledger": () => {
      if (table.rows.length !== 10) throw new Error("lookback rows");
      if (golden.totals["Total listed"] !== 30990.18) throw new Error("lookback total");
      if (golden.totals["Total needing an explanation"] !== 14250) throw new Error("lookback explanation");
      if (!reasons.cell_not_in_quote || !reasons.quote_on_other_page) throw new Error("lookback plants");
    },
    "creditors-from-papers": () => {
      if (table.rows.length !== 6) throw new Error("creditor rows");
      if (golden.totals["Total claimed"] !== 8752.57) throw new Error("creditor total");
      if (!reasons.option_invalid) throw new Error("creditor option");
      const brendan = table.rows.find((row) => row.cells.name?.display.startsWith("St. Brendan"));
      if (!brendan || brendan.cells.amount?.history?.some((item) => item.asWritten === "Amount") !== true) throw new Error("unparsed money not in history");
    },
    "six-month-income": () => {
      if (table.rows.length !== 19) throw new Error("income rows");
      if (golden.totals["Total in the six months"] !== 23858.25) throw new Error("income total");
      if (golden.totals["Monthly average (six months)"] !== 3976.38) throw new Error("income average");
      if (golden.totals["Wages in the six months"] !== 21758.25) throw new Error("wages");
      if (!reasons["required_missing:gross"]) throw new Error("missing gross");
    },
    "score-history": () => {
      if (table.rows.length !== 13) throw new Error("score rows");
      const conflict = table.rows.find((row) => row.cells.score?.status === "conflict");
      const displays = (conflict?.cells.score?.candidates ?? []).map((item) => item.display).join(",");
      if (displays !== "84,87") throw new Error(`score conflict ${displays}`);
    },
    "services-across-plans": () => {
      if (table.rows.length !== 10) throw new Error("service rows");
      const changes = table.rows.map((row) => row.change);
      if (!changes.includes("changed: Minutes 150 → 120; Per week → month")) throw new Error("change 1");
      if (!changes.includes("changed: Minutes 120 → 90; Per month → week")) throw new Error("change 2");
      if (!reasons.cell_not_in_quote && !reasons["required_missing:minutes"]) throw new Error("27.69 not dropped");
    },
  };
  expect[id]!();
}
