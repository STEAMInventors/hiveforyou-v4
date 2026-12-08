import { describe, expect, it } from "vitest";

import { routeAssistantQuestion, TIMELINE_QUESTION_PATTERNS } from "./assistant-router";

const ROUTES = [
  "timeline",
  "the timeline",
  "give me the timeline",
  "show me the timeline",
  "time line",
  "chronology",
  "in order",
  "order of events",
  "what happened when",
  "list the dates",
  "key dates",
  "all the dates",
  "GIVE ME THE TIMELINE",
  "Give me the timeline?",
  "Give me the timeline please",
];

const DOES_NOT_ROUTE = [
  "when did the plan end?",
  "what date was the meeting?",
  "is there a newer plan?",
  "what is missing?",
  "explain the timeline of services in the plan",
  "",
];

describe("routeAssistantQuestion", () => {
  it("keeps the phrasings in one pattern list", () => {
    expect(TIMELINE_QUESTION_PATTERNS.length).toBeGreaterThan(0);
  });

  it.each(ROUTES)("routes %j", (question) => {
    expect(routeAssistantQuestion(question)).toEqual({ kind: "timeline" });
  });

  it.each(DOES_NOT_ROUTE)("does not route %j", (question) => {
    expect(routeAssistantQuestion(question)).toBeNull();
  });
});
