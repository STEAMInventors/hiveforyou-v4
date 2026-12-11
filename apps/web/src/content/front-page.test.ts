import { readingGrade } from "@hiveforyou/contracts";
import { describe, expect, it } from "vitest";

import {
  COMPOSER_EXAMPLES,
  FRONT_PAGE_COPY,
  HERO_PREVIEW,
  HOME_DOMAINS,
  WHO_CLIENT_REASON,
  WHO_FAMILY_REASON,
  WHO_HINTS,
  WHO_WRITING_REASON,
  exampleCaseIsListed,
  firstSentence,
  homeDomainStatus,
  professionalSavingsSentence,
  suggestWho,
} from "./front-page";
import { PRIVACY_COPY, TERMS_COPY, legalContactSentence } from "./legal";

describe("homeDomainStatus", () => {
  it("marks a domain ready only when one of its packs is published", () => {
    const published = new Set([HOME_DOMAINS[0]!.packIds[0]!]);
    expect(homeDomainStatus(HOME_DOMAINS[0]!, published)).toBe("ready");
    expect(homeDomainStatus(HOME_DOMAINS[0]!, new Set())).toBe("coming");
    expect(homeDomainStatus(HOME_DOMAINS[1]!, published)).toBe("coming");
    expect(homeDomainStatus(HOME_DOMAINS[1]!, new Set(["bankruptcy-us-federal"]))).toBe("ready");
    expect(HOME_DOMAINS[1]!.text).toBe("See what your filing needs and what is still missing.");
    expect(homeDomainStatus(HOME_DOMAINS[2]!, published)).toBe("coming");
    expect(homeDomainStatus(HOME_DOMAINS[3]!, published)).toBe("any");
  });
});

describe("exampleCaseIsListed", () => {
  it("shows the link only when the loader status is ready", () => {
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

/** Sentence-length copy and longer lines. Short labels are not body text; the grade formula is unstable on them. */
function bodyStrings(value: unknown, into: string[] = []): string[] {
  if (typeof value === "string") {
    const words = wordsIn(value).length;
    if ((/[.!?]/.test(value) && words >= 5) || words >= 8) into.push(value);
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
  it("scores each composer example at grade 8 or below", () => {
    const over = COMPOSER_EXAMPLES.map((text) => ({ text, grade: readingGrade(text) })).filter(
      (item) => item.grade > 8,
    );
    expect(over).toEqual([]);
  });

  it("scores parent-facing body copy at grade 8 or below", () => {
    const texts = [
      ...bodyStrings(FRONT_PAGE_COPY),
      ...bodyStrings(HOME_DOMAINS),
      ...bodyStrings(HERO_PREVIEW.parent),
      ...bodyStrings(PRIVACY_COPY),
      ...bodyStrings(TERMS_COPY),
    ];
    const over = texts
      .map((text) => ({ text, grade: readingGrade(text) }))
      .filter((item) => item.grade > 8);
    expect(over).toEqual([]);
  });
});

describe("suggestWho", () => {
  it("matches each client phrase as a whole word", () => {
    for (const phrase of WHO_HINTS.clients) {
      expect(suggestWho(`Please look at ${phrase} today.`), phrase).toEqual({
        choice: "clients",
        reason: WHO_CLIENT_REASON,
      });
    }
  });

  it("matches each family phrase, and me or my without the family reason", () => {
    for (const phrase of WHO_HINTS.family) {
      expect(suggestWho(`This is about ${phrase} today.`), phrase).toEqual({
        choice: "family",
        reason: WHO_FAMILY_REASON,
      });
    }
    for (const phrase of WHO_HINTS.self) {
      expect(suggestWho(`This is about ${phrase} today.`), phrase).toEqual({
        choice: "family",
        reason: WHO_WRITING_REASON,
      });
    }
  });

  it("lets a client phrase beat a family phrase", () => {
    expect(suggestWho("my mom asked me to help a client")).toEqual({
      choice: "clients",
      reason: WHO_CLIENT_REASON,
    });
  });

  it("does not match a phrase stuck inside another word", () => {
    expect(suggestWho("mymom")).toBeNull();
    expect(suggestWho("")).toBeNull();
    expect(suggestWho("   ")).toBeNull();
  });

  it("keeps the card line to the first sentence", () => {
    expect(firstSentence("See the papers. Ask the questions.")).toBe("See the papers.");
    expect(HOME_DOMAINS.map((domain) => domain.prompt)).toEqual([
      "I want to review my child's IEP before the meeting.",
      "I'm getting my papers ready to file for bankruptcy.",
      "I'm applying for Medicaid long-term care for my mom.",
      "I got a letter and I want to know what it means and what to do.",
    ]);
  });
});
