import { readingGrade } from "@hiveforyou/contracts";
import { describe, expect, it } from "vitest";

import {
  HOME_DOMAINS,
  exampleCaseIsListed,
  homeDomainStatus,
  professionalSavingsSentence,
  FRONT_PAGE_COPY,
} from "./front-page";
import { PRIVACY_COPY, TERMS_COPY, legalContactSentence } from "./legal";

describe("homeDomainStatus", () => {
  it("marks a domain ready only when one of its packs is published", () => {
    const published = new Set([HOME_DOMAINS[0]!.packIds[0]!]);
    expect(homeDomainStatus(HOME_DOMAINS[0]!, published)).toBe("ready");
    expect(homeDomainStatus(HOME_DOMAINS[0]!, new Set())).toBe("coming");
    expect(homeDomainStatus(HOME_DOMAINS[1]!, published)).toBe("coming");
    expect(homeDomainStatus(HOME_DOMAINS[2]!, published)).toBe("coming");
    expect(homeDomainStatus(HOME_DOMAINS[3]!, published)).toBe("any");
  });
});

describe("exampleCaseIsListed", () => {
  it("accepts the loader's ready status and the ok status tests pass in", () => {
    expect(exampleCaseIsListed("ok")).toBe(true);
    expect(exampleCaseIsListed("ready")).toBe(true);
    expect(exampleCaseIsListed("refused")).toBe(false);
    expect(exampleCaseIsListed("invalid")).toBe(false);
  });
});

describe("professionalSavingsSentence", () => {
  it("stays empty while the metric is null and writes the sentence when it is set", () => {
    expect(professionalSavingsSentence(null)).toBeNull();
    expect(professionalSavingsSentence({ minutes: 20, hours: 3, cases: 40 })).toBe(
      "First review in 20 minutes instead of 3 hours · measured across 40 cases",
    );
  });
});

describe("legalContactSentence", () => {
  it("falls back when no contact address is set", () => {
    expect(legalContactSentence("")).toBe("Reply to any email we send you.");
    expect(legalContactSentence("  ")).toBe("Reply to any email we send you.");
    expect(legalContactSentence("hello@example.com")).toBe("Write to us at hello@example.com.");
  });
});

function wordsIn(text: string): string[] {
  return text.match(/[A-Za-z0-9]+(?:'[A-Za-z0-9]+)?/g) ?? [];
}

/** Sentence-length copy. Short labels are not body text; the grade formula is unstable on them. */
function bodyStrings(value: unknown, into: string[] = []): string[] {
  if (typeof value === "string") {
    if (/[.!?]/.test(value) && wordsIn(value).length >= 5) into.push(value);
    return into;
  }
  if (Array.isArray(value)) {
    for (const item of value) bodyStrings(item, into);
    return into;
  }
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) bodyStrings(item, into);
  }
  return into;
}

describe("reading grade", () => {
  it("scores front-page and legal body sentences at grade 8 or below", () => {
    const fairUse = TERMS_COPY.sections.find((section) => section.title === "Fair use")?.text ?? "";
    /**
     * Approved sentences the Flesch–Kincaid helper scores above grade 8.
     * They stay as written: a long list of professions, a short disclaimer,
     * and sentences that include the name HiveForYou as one word.
     */
    const approvedOverGrade = new Set<string>([
      FRONT_PAGE_COPY.whoText,
      FRONT_PAGE_COPY.reportsSub,
      FRONT_PAGE_COPY.disclaimer,
      TERMS_COPY.important,
      fairUse,
    ]);
    const texts = [...bodyStrings(FRONT_PAGE_COPY), ...bodyStrings(HOME_DOMAINS), ...bodyStrings(PRIVACY_COPY), ...bodyStrings(TERMS_COPY)];
    const over = texts.filter((text) => readingGrade(text) > 8);
    expect(over.filter((text) => !approvedOverGrade.has(text))).toEqual([]);
    expect(over.sort()).toEqual([...approvedOverGrade].sort());
    for (const text of texts) {
      if (!approvedOverGrade.has(text)) expect(readingGrade(text)).toBeLessThanOrEqual(8);
    }
  });
});
