import { describe, expect, it } from "vitest";

import type { ReaderVoice } from "./domain-pack-source";
import {
  applyVoiceRewrites,
  compileWriterSystemPrompt,
  dropInvalidFraming,
  dropInvalidGeneral,
  flagStyleSentences,
  replaceRemainingReportDashes,
  sentenceStyleFlags,
  validateReaderVoice,
  voiceSubjectName,
} from "./writer-voice";

const voice: ReaderVoice = {
  writerRole: "a guide\n# Injected heading",
  address: "the reader and the person the papers name",
  stance: "calm",
  order: ["what is known", "what to do"],
  avoidWords: ["simply"],
  preferPhrases: ["the papers show"],
  reassurances: ["Hello {first name}."],
  examples: [{ before: "It is notable.", after: "The papers list it." }],
};

describe("compileWriterSystemPrompt", () => {
  it("renders a voice section, fills the unnamed subject, and strips heading lines", () => {
    const audience = "professional" as const;
    const name = voiceSubjectName({ firstName: null, audience });
    const compiled = compileWriterSystemPrompt("Before\n{{READER_VOICE}}\nAfter", voice, { firstName: null, audience });
    expect(compiled.text).toContain("## Voice");
    expect(compiled.text).toContain(`Write as a guide. Address ${voice.address}. Tone: calm.`);
    expect(compiled.text).toContain("1. what is known");
    expect(compiled.text).toContain("2. what to do");
    expect(compiled.text).toContain('"simply"');
    expect(compiled.text).toContain(`Hello ${name}.`);
    expect(compiled.text).toContain("Before: It is notable.");
    expect(compiled.text).toContain("After: The papers list it.");
    expect(compiled.text).not.toContain("# Injected");
    expect(compiled.text.startsWith("Before\n")).toBe(true);
    expect(compiled.text.endsWith("\nAfter")).toBe(true);
    expect(compiled.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("replaces a missing voice with an empty string", () => {
    const compiled = compileWriterSystemPrompt("Before\n{{READER_VOICE}}\nAfter", undefined, {
      firstName: "Ada",
      audience: "customer",
    });
    expect(compiled.text).toBe("Before\n\nAfter");
    expect(compiled.text).not.toContain("## Voice");
  });

  it("uses a known first name in the reassurance", () => {
    const compiled = compileWriterSystemPrompt("{{READER_VOICE}}", voice, { firstName: "Ada", audience: "customer" });
    expect(compiled.text).toContain("Hello Ada.");
    expect(compiled.text).not.toContain("{first name}");
  });
});

describe("framing and style checks", () => {
  it("drops framing that is not an exact reassurance and any past the caps", () => {
    const kept = "Hello Ada.";
    const sections = [
      {
        paragraphs: [
          {
            sentences: [
              { text: kept, factIds: [], kind: "framing" as const },
              { text: "Not approved.", factIds: [], kind: "framing" as const },
              { text: "The fee is listed.", factIds: ["F1"] },
            ],
          },
        ],
      },
      { paragraphs: [{ sentences: [{ text: kept, factIds: [], kind: "framing" as const }] }] },
      { paragraphs: [{ sentences: [{ text: kept, factIds: [], kind: "framing" as const }] }] },
      { paragraphs: [{ sentences: [{ text: kept, factIds: [], kind: "framing" as const }] }] },
    ];
    const dropped = dropInvalidFraming(sections, [kept]);
    expect(dropped.dropped).toBe(2);
    expect(dropped.sections[0]?.paragraphs[0]?.sentences.map((sentence) => sentence.text)).toEqual([kept, "The fee is listed."]);
    expect(dropped.sections[3]?.paragraphs).toEqual([]);
  });

  it("flags avoid-words, an exclamation, a tic, and a third repeated opening", () => {
    const flagged = flagStyleSentences(
      [
        {
          heading: "Notes",
          sentences: [
            { text: "The fee is listed.", factIds: ["F1"] },
            { text: "The fee is higher.", factIds: ["F2"] },
            { text: "The fee is final!", factIds: ["F3"] },
            { text: "Please note the amount.", factIds: ["F4"] },
            { text: "This is simply stated.", factIds: ["F5"] },
          ],
        },
      ],
      ["simply"],
    );
    expect(flagged.find((row) => row.factIds[0] === "F3")?.reason).toContain("opening");
    expect(flagged.find((row) => row.factIds[0] === "F3")?.reason).toContain("exclamation");
    expect(flagged.find((row) => row.factIds[0] === "F4")?.reason).toContain("tic");
    expect(flagged.find((row) => row.factIds[0] === "F5")?.reason).toContain("avoid");
    expect(flagged.find((row) => row.factIds[0] === "F1")).toBeUndefined();
  });

  it("flags an em dash and a spaced en dash for both audiences, and accepts a rewrite that removes it", () => {
    const em = "The fee \u2014 the total \u2014 is listed.";
    const en = "The amount \u2013 the total is listed.";
    const hyphen = "The cost - the total is listed.";
    const customer = flagStyleSentences(
      [{ heading: "Notes", sentences: [{ text: em, factIds: ["F1"] }, { text: en, factIds: ["F2"] }, { text: hyphen, factIds: ["F3"] }] }],
      [],
      "customer",
    );
    expect(customer.find((row) => row.factIds[0] === "F1")?.reason).toContain("dash");
    expect(customer.find((row) => row.factIds[0] === "F2")?.reason).toContain("dash");
    expect(customer.find((row) => row.factIds[0] === "F3")).toBeUndefined();
    const professional = flagStyleSentences(
      [{ heading: "Notes", sentences: [{ text: em, factIds: ["F1"] }] }],
      [],
      "professional",
    );
    expect(professional.find((row) => row.factIds[0] === "F1")?.reason).toContain("dash");

    const rewritten = applyVoiceRewrites(
      [{ heading: "Notes", sentences: [{ text: em, factIds: ["F1"] }] }],
      [{ sectionHeading: "Notes", index: 0, text: "The fee, the total, is listed.", factIds: ["F1"] }],
      { targetGrade: null, avoidWords: [], styleFlagged: new Set(["Notes\n0"]), audience: "customer" },
    );
    expect(rewritten.voiceRewritten).toBe(1);
    expect(rewritten.sections[0]?.sentences[0]?.text).toBe("The fee, the total, is listed.");

    const kept = applyVoiceRewrites(
      [{ heading: "Notes", sentences: [{ text: em, factIds: ["F1"] }] }],
      [{ sectionHeading: "Notes", index: 0, text: em, factIds: ["F1"] }],
      { targetGrade: null, avoidWords: [], styleFlagged: new Set(["Notes\n0"]), audience: "customer" },
    );
    expect(kept.voiceRewritten).toBe(0);
    expect(kept.sections[0]?.sentences[0]?.text).toBe(em);
  });

  it("keeps a rewrite only when the fact ids match and the sentence is no longer flagged", () => {
    const original = [{ heading: "Notes", sentences: [{ text: "Please note the fee.", factIds: ["F1"] }] }];
    const accepted = applyVoiceRewrites(
      original,
      [{ sectionHeading: "Notes", index: 0, text: "The fee is listed.", factIds: ["F1"] }],
      { targetGrade: null, avoidWords: [], styleFlagged: new Set(["Notes\n0"]) },
    );
    expect(accepted.voiceRewritten).toBe(1);
    expect(accepted.sections[0]?.sentences[0]?.text).toBe("The fee is listed.");

    const rejected = applyVoiceRewrites(
      original,
      [{ sectionHeading: "Notes", index: 0, text: "The fee is listed.", factIds: ["F2"] }],
      { targetGrade: null, avoidWords: [], styleFlagged: new Set(["Notes\n0"]) },
    );
    expect(rejected.voiceRewritten).toBe(0);
    expect(rejected.kept).toBe(1);
    expect(rejected.sections[0]?.sentences[0]?.text).toBe("Please note the fee.");
  });
});

const advice = (text: string, factIds: string[] = []) => ({
  heading: "Notes",
  paragraphs: [{ sentences: [{ text, factIds, kind: "general" as const }] }],
});

describe("general advice", () => {
  const facts = [{ quote: "The fee is 42 dollars.", valueAsWritten: "42" }];

  it("keeps advice in a section that allows it", () => {
    const dropped = dropInvalidGeneral([advice("Ask for a copy before the meeting.")], {
      allowsGeneral: [true],
      firstName: "Maya",
      facts,
    });
    expect(dropped.kept).toBe(1);
    expect(dropped.dropped).toBe(0);
    expect(dropped.sections[0]?.paragraphs).toHaveLength(1);
  });

  it("drops advice when the section does not allow it, when it names the subject, when it uses a fact number or a date, and past the caps", () => {
    const blocked = dropInvalidGeneral([advice("Ask for a copy before the meeting.")], {
      allowsGeneral: [false],
      firstName: "Maya",
      facts,
    });
    expect(blocked.dropped).toBe(1);
    expect(blocked.sections[0]?.paragraphs).toEqual([]);

    const named = dropInvalidGeneral([advice("Ask what Maya needs.")], {
      allowsGeneral: [true],
      firstName: "Maya",
      facts,
    });
    expect(named.dropped).toBe(1);

    const numbered = dropInvalidGeneral([advice("Ask about the 42.")], {
      allowsGeneral: [true],
      firstName: "Maya",
      facts,
    });
    expect(numbered.dropped).toBe(1);

    const dated = dropInvalidGeneral([advice("Ask before November 12.")], {
      allowsGeneral: [true],
      firstName: "Maya",
      facts,
    });
    expect(dated.dropped).toBe(1);
    expect(dropInvalidGeneral([advice("The form is dated 11/12/2024.")], { allowsGeneral: [true], firstName: null, facts: [] }).dropped).toBe(1);
    expect(dropInvalidGeneral([advice("The form is dated 2024-11-12.")], { allowsGeneral: [true], firstName: null, facts: [] }).dropped).toBe(1);

    const many = dropInvalidGeneral(
      [
        {
          heading: "Notes",
          paragraphs: [
            {
              sentences: [
                { text: "Ask for the draft.", factIds: [], kind: "general" as const },
                { text: "Bring a friend.", factIds: [], kind: "general" as const },
                { text: "Take notes.", factIds: [], kind: "general" as const },
                { text: "Read it at home.", factIds: [], kind: "general" as const },
              ],
            },
          ],
        },
      ],
      { allowsGeneral: [true], firstName: null, facts: [] },
    );
    expect(many.kept).toBe(3);
    expect(many.dropped).toBe(1);

    const comma = dropInvalidGeneral([advice("Ask about 1200.")], {
      allowsGeneral: [true],
      firstName: null,
      facts: [{ quote: "The total is 1,200.", valueAsWritten: "1,200" }],
    });
    expect(comma.dropped).toBe(1);

    const across = Array.from({ length: 3 }, (_, index) => ({
      heading: "Part " + index,
      paragraphs: [
        {
          sentences: [
            { text: "Ask for the draft " + index + "a.", factIds: [], kind: "general" as const },
            { text: "Bring a friend " + index + "b.", factIds: [], kind: "general" as const },
            { text: "Take notes " + index + "c.", factIds: [], kind: "general" as const },
          ],
        },
      ],
    }));
    const reportCap = dropInvalidGeneral(across, { allowsGeneral: [true, true, true], firstName: null, facts: [] });
    expect(reportCap.kept).toBe(8);
    expect(reportCap.dropped).toBe(1);
  });

  it("style-checks a general sentence and renders guidance only when the list has lines", () => {
    const flagged = flagStyleSentences(
      [{ heading: "Notes", sentences: [{ text: "Please note this.", factIds: [], kind: "general" }] }],
      [],
    );
    expect(flagged).toHaveLength(1);
    const withGuidance = { ...voice, guidance: ["Ask for a copy before the meeting."] };
    const compiled = compileWriterSystemPrompt("{{READER_VOICE}}", withGuidance, { firstName: null, audience: "customer" });
    expect(compiled.text).toContain("General advice you may use or adapt (only in sections that allow general advice):");
    expect(compiled.text).toContain("Ask for a copy before the meeting.");
    const empty = compileWriterSystemPrompt("{{READER_VOICE}}", { ...voice, guidance: [] }, { firstName: null, audience: "customer" });
    expect(empty.text).not.toContain("General advice you may use or adapt");
  });

  it("rejects guidance that names the subject or contains a stray digit, and allows a written range", () => {
    expect(validateReaderVoice({ ...voice, guidance: ["Ask about {first name}."] }).map((issue) => issue.code)).toContain("voice_guidance");
    expect(validateReaderVoice({ ...voice, guidance: ["Ask for 15 copies."] }).map((issue) => issue.code)).toContain("voice_guidance");
    expect(validateReaderVoice({ ...voice, guidance: ["Bring 2 or 3 questions."] })).toEqual([]);
    expect(validateReaderVoice({ ...voice, guidance: [] })).toEqual([]);
  });

  it("turns a leftover dash pair into commas and a single dash into a comma", () => {
    const replaced = replaceRemainingReportDashes([
      {
        paragraphs: [
          {
            sentences: [
              { text: "Several papers \u2014 like a notice \u2014 are missing" },
              { text: "No program is named \u2014 ask for it" },
            ],
          },
        ],
      },
    ]);
    expect(replaced.sections[0]?.paragraphs[0]?.sentences.map((sentence) => sentence.text)).toEqual([
      "Several papers, like a notice, are missing",
      "No program is named, ask for it",
    ]);
    expect(replaced.replaced).toBe(3);
  });

  it("keeps record phrases out of the compiled voice and accepts the key", () => {
    const phrases = ["in the file", "the record"];
    const withPhrases = { ...voice, recordPhrases: phrases, guidance: ["Ask for a copy before the meeting."] };
    const compiled = compileWriterSystemPrompt("{{READER_VOICE}}", withPhrases, { firstName: null, audience: "professional" });
    expect(compiled.text).toContain("Ask for a copy before the meeting.");
    expect(compiled.text).not.toContain("in the file");
    expect(compiled.text).not.toContain("recordPhrases");
    expect(validateReaderVoice(withPhrases)).toEqual([]);
    expect(validateReaderVoice({ ...voice, recordPhrases: [""] }).map((issue) => issue.code)).toContain("voice_record_phrases");
  });

  it("flags a professional report dash and keeps an unspaced en dash", () => {
    expect(sentenceStyleFlags("The category is SLD \u2014 Reading.", [], "professional")).toContain("dash");
    expect(sentenceStyleFlags("The category is SLD\u2013Reading.", [], "professional")).not.toContain("dash");
    expect(sentenceStyleFlags("The dates are 2024\u20132025.", [], "professional")).not.toContain("dash");
  });
});
