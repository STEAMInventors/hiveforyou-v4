import { describe, expect, it } from "vitest";

import type { ReaderVoice } from "./domain-pack-source";
import {
  applyVoiceRewrites,
  compileWriterSystemPrompt,
  dropInvalidFraming,
  flagStyleSentences,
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
