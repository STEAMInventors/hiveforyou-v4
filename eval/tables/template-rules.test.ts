import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { describeTableSpec } from "../../packages/contracts/src/tables/table-describe";
import { validateTableSpec } from "../../packages/contracts/src/tables/table-spec";

const templates = [
  "creditors-from-papers.json",
  "six-month-income.json",
  "lookback-ledger.json",
  "score-history.json",
  "services-across-plans.json",
];

const here = path.dirname(fileURLToPath(import.meta.url));

describe("EX-1 template rules", () => {
  it("turns each template into the same plain-words list", () => {
    const lists: Record<string, string[]> = {};
    for (const file of templates) {
      const raw = JSON.parse(readFileSync(path.join(here, "templates", file), "utf8")) as unknown;
      const validated = validateTableSpec(raw);
      expect(validated.ok, file).toBe(true);
      if (!validated.ok) return;
      lists[file] = describeTableSpec(validated.value).rules;
    }
    expect(lists).toMatchInlineSnapshot(`
      {
        "creditors-from-papers.json": [
          "Each row is one debt the client owes to one company or person, as shown in a bill, notice, letter, court paper, loan paper or tax notice.",
          "Rows from different documents are joined when Common Creditor and Account last 4 match.",
          "If the documents give different Amount claimed, the one with the latest Statement date is used.",
          "If the documents give different Statement date, the latest is used.",
          "Type: "other" is used only when nothing else is found.",
          "Different Source document values are all kept.",
          "When the documents disagree on anything else, both values are shown so you can choose.",
          "Total "Total claimed": sum of Amount claimed.",
        ],
        "lookback-ledger.json": [
          "This table needs the application date.",
          "Each row is one withdrawal, check, transfer out, cash withdrawal or debit card purchase that took money out of an account, or one check shown in a check copy.",
          "Rows from different documents are joined when Account last 4 and Check number match. Rows with an empty Check number are never joined.",
          "If the documents give different Date, the earliest is used.",
          "Different Institution values are all kept.",
          "Different Description values are all kept.",
          "Category: "unknown" is used only when nothing else is found.",
          "Different Document values are all kept.",
          "Different Pages values are all kept.",
          "When the documents disagree on anything else, both values are shown so you can choose.",
          "Only rows where Amount is at least 500.00.",
          "Only rows where Date is in the 60 months before the application date.",
          "Within 60 months is worked out: yes when Date is in the 60 months before the application date.",
          "Explanation needed is worked out: yes when Category is one of: gift, transfer to family, cash, unknown.",
          "Explanation from the family is left blank for you to fill in.",
          "Total "Total listed": sum of Amount.",
          "Total "Total needing an explanation": sum of Amount where Explanation needed is "yes".",
        ],
        "score-history.json": [
          "Each row is one score from one test, subtest or composite given on one date.",
          "Rows from different documents are joined when Test, Subtest or composite, Date given and Score type match.",
          "Different Evaluator values are all kept.",
          "If the documents give different Report date, the earliest is used.",
          "Different Document values are all kept.",
          "When the documents disagree on anything else, both values are shown so you can choose.",
        ],
        "services-across-plans.json": [
          "Each row is one service in the services table of one plan or amendment.",
          "Rows from different documents are joined when Plan date and Service match.",
          "Different Document values are all kept.",
          "When the documents disagree on anything else, both values are shown so you can choose.",
          "Each document is a version, dated by Plan date. Changes in Minutes, Per and Setting are shown.",
          "Minutes per week is worked out: Minutes converted to a week using Per.",
          "Change from previous plan is worked out: what changed since the previous version.",
        ],
        "six-month-income.json": [
          "This table needs the filing date.",
          "Each row is one payment of income to the client: one pay stub, or one benefit, support, pension or other income payment.",
          "Rows from different documents are joined when Payer and Pay date match. Rows with an empty Pay date are never joined.",
          "Different Document values are all kept.",
          "When the documents disagree on anything else, both values are shown so you can choose.",
          "Only rows where Pay date is in the 6 full calendar months before the month of the filing date.",
          "Total "Total in the six months": sum of Gross amount.",
          "Total "Monthly average (six months)": monthly average over the 6 full calendar months before the month of the filing date of Gross amount.",
          "Total "Wages in the six months": sum of Gross amount where Source is "wages".",
        ],
      }
    `);
  });
});
