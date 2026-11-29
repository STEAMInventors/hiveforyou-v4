import { describe, expect, it } from "vitest";

import {
  diagnoseOutboundContent,
  diagnoseOutboundPayload,
  diagnoseOutboundText,
  formatOutboundBoundaryField,
  outboundContentLeaksRecord,
  outboundPayloadLeaksRecord,
  outboundTextLeaksRecord,
  type OutboundPrivacyBoundary,
} from "./verify-quotes";

const MARKER = "violet-marker-441";
const SHORT = "Nyx";
const PAGE = "abcdefghijklmnopqrstuvwxyz";
const SCOPE = { windowId: "window:review", payloadComponent: "compiled_section" };

function boundary(extra: Partial<OutboundPrivacyBoundary> = {}): OutboundPrivacyBoundary {
  return {
    pages: [{ text: PAGE }],
    recordValues: [MARKER],
    recordOrigins: ["written_value"],
    packVocabulary: ["schedule"],
    ...extra,
  };
}

function fence(payload: unknown): string {
  return `SECTION CASE\n<<<UNTRUSTED_DATA>>>\n${JSON.stringify(payload)}\n<<<END UNTRUSTED_DATA>>>\n`;
}

describe("outbound boundary diagnostic", () => {
  it("names the fenced field and omits the rejected characters", () => {
    const text = fence({ intent: MARKER });
    const privacy = boundary();
    const hit = diagnoseOutboundText(text, privacy, SCOPE);
    expect(outboundTextLeaksRecord(text, privacy)).toBe(true);
    expect(hit).toEqual({
      windowId: "window:review",
      payloadComponent: "compiled_section",
      fieldPath: "fence[0].intent",
      dataOrigin: "written_value",
      rejectionRule: "exact_record_value",
      rejectedValueLength: MARKER.length,
    });
    expect(JSON.stringify(hit)).not.toContain(MARKER);
    expect(Object.values(hit ?? {})).not.toContain(MARKER);
    const field = formatOutboundBoundaryField(hit!);
    expect(field).toBe("b@window:review/c@compiled/p@fence[0].intent/o@written/r@exact/n@17");
    expect(field).not.toContain(MARKER);
    expect(field).not.toContain(PAGE);
  });

  it("still rejects a short exact value and a record copy of a pack term", () => {
    const privacy = boundary({ recordValues: [SHORT, "schedule"], recordOrigins: ["written_value", "written_value"] });
    const leaked = diagnoseOutboundPayload({ note: SHORT }, privacy, { ...SCOPE, payloadComponent: "payload" });
    expect(outboundPayloadLeaksRecord({ note: SHORT }, privacy)).toBe(true);
    expect(leaked).toMatchObject({
      fieldPath: "note",
      dataOrigin: "written_value",
      rejectionRule: "exact_record_value",
      rejectedValueLength: SHORT.length,
    });
    expect(JSON.stringify(leaked)).not.toContain(SHORT);
    const copied = diagnoseOutboundPayload({ note: "schedule" }, privacy, SCOPE);
    expect(outboundPayloadLeaksRecord({ note: "schedule" }, privacy)).toBe(true);
    expect(copied).toMatchObject({
      fieldPath: "note",
      dataOrigin: "written_value",
      rejectionRule: "exact_record_value",
      rejectedValueLength: "schedule".length,
    });
    expect(JSON.stringify(copied)).not.toContain("schedule");
    const staticProse = boundary({
      recordValues: [SHORT, "schedule"],
      recordOrigins: ["written_value", "written_value"],
      staticPack: { fences: [{ index: 0, values: { label: "schedule" } }] },
    });
    const fenced = fence({ label: "schedule" });
    expect(outboundTextLeaksRecord(fenced, staticProse)).toBe(false);
    expect(diagnoseOutboundText(fenced, staticProse, SCOPE)).toBeNull();
    expect(outboundTextLeaksRecord(`see ${SHORT} now`, privacy)).toBe(false);
  });

  it("records a citation separately from a written value", () => {
    const citation = "North hall opens at dawn today";
    const privacy = boundary({
      recordValues: [MARKER, citation],
      recordOrigins: ["written_value", "quotation"],
    });
    const hit = diagnoseOutboundPayload({ label: citation }, privacy, { windowId: "window:review", payloadComponent: "tool_result" });
    expect(hit).toMatchObject({
      payloadComponent: "tool_result",
      fieldPath: "label",
      dataOrigin: "quotation",
      rejectionRule: "exact_record_value",
      rejectedValueLength: citation.length,
    });
    expect(JSON.stringify(hit)).not.toContain(citation);
    expect(JSON.stringify(hit)).not.toContain(MARKER);
  });

  it("reports a page excerpt, a text key, and a serialized page without copying them", () => {
    const privacy = boundary({ recordValues: [], recordOrigins: [] });
    const excerpt = diagnoseOutboundText(PAGE, privacy, SCOPE);
    expect(excerpt).toMatchObject({ dataOrigin: "page", rejectionRule: "record_excerpt", rejectedValueLength: PAGE.length });
    expect(JSON.stringify(excerpt)).not.toContain(PAGE);

    const keyed = diagnoseOutboundPayload({ quote: MARKER }, boundary(), { ...SCOPE, payloadComponent: "payload" });
    expect(keyed).toMatchObject({
      fieldPath: "quote",
      dataOrigin: "payload_key",
      rejectionRule: "record_text_key",
      rejectedValueLength: MARKER.length,
    });
    const keyedField = formatOutboundBoundaryField(keyed!);
    expect(keyedField).not.toContain("quote");
    expect(keyedField).not.toContain(MARKER);
    expect(keyedField).toContain("/r@text_key/");
    expect(keyedField).toContain(`/n@${MARKER.length}`);

    const serialized = diagnoseOutboundPayload({ note: PAGE }, privacy, SCOPE);
    expect(serialized).toMatchObject({ fieldPath: "note", rejectionRule: "serialized_page", rejectedValueLength: PAGE.length });
    expect(JSON.stringify(serialized)).not.toContain(PAGE);
  });

  it("uses the instruction rule for a longer value in surrounding text", () => {
    const needle = "abcd1234";
    const line = `Note ${needle} today`;
    const privacy = boundary({ recordValues: [needle], recordOrigins: ["written_value"] });
    const hit = diagnoseOutboundText(line, privacy, { windowId: "window:review", payloadComponent: "window_context" });
    expect(hit).toMatchObject({
      payloadComponent: "window_context",
      fieldPath: "preamble.line[0]",
      dataOrigin: "written_value",
      rejectionRule: "instruction_record_value",
      rejectedValueLength: line.length,
    });
    expect(JSON.stringify(hit)).not.toContain(needle);
  });

  it("agrees with the boolean boundary on the same payloads", () => {
    const privacy = boundary();
    const samples: { text?: string; payload?: unknown; content?: string }[] = [
      { text: fence({ intent: MARKER }) },
      { text: "Review the record" },
      { text: PAGE },
      { payload: { note: MARKER } },
      { payload: { note: "schedule" } },
      { payload: { conclusion: "kept-out" } },
      { payload: { facts: [{ valueAsWritten: PAGE }] } },
      { payload: { note: PAGE } },
      { content: JSON.stringify({ label: MARKER }) },
      { content: "plain label" },
    ];
    for (const sample of samples) {
      if (sample.text !== undefined) {
        expect(outboundTextLeaksRecord(sample.text, privacy)).toBe(diagnoseOutboundText(sample.text, privacy, SCOPE) !== null);
      }
      if (sample.payload !== undefined) {
        expect(outboundPayloadLeaksRecord(sample.payload, privacy)).toBe(
          diagnoseOutboundPayload(sample.payload, privacy, SCOPE) !== null,
        );
      }
      if (sample.content !== undefined) {
        expect(outboundContentLeaksRecord(sample.content, privacy)).toBe(
          diagnoseOutboundContent(sample.content, privacy, SCOPE) !== null,
        );
      }
    }
  });
});
