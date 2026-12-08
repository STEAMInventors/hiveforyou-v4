# AS-1 — Answer "show me the timeline" questions straight from the study

Branch: create `as-1-timeline-answers` from main (976b7cd or later). Never work on main, never merge. No migration, no prompt change, no Oracle change. Hive Core stays domain-agnostic: no IEP or bankruptcy words in code.

**What this accomplishes:** In production, "Give me the timeline" never got an answer. The assistant sends every question to the model in one call with a 45-second limit, and a question like that, which needs every dated event in every document, can take longer. UI-10 now shows a clear failure, but the question still fails. The app already has the timeline: the Timeline page shows the study's dated events with their source chips. This ticket answers timeline questions **without calling the model**. It reads the events the Timeline page already shows, replies in about a second with the most recent dated events and their chips, and links to the full Timeline. Other questions go to the model as before.

---

## §1. A deterministic router before the model

In `apps/web/src/server/hives/hive-assistant-service.ts` (`maybeScheduleHiveAssistantReply`), after the run is claimed and the study is loaded, and **before** the briefing and model call, add a pure function:

```ts
// apps/web/src/server/hives/assistant-router.ts
export type RoutedIntent = { kind: "timeline" } | null;
export function routeAssistantQuestion(question: string): RoutedIntent;
```

**Rules:** case-insensitive, after trimming punctuation.

- **Timeline** when the question asks for the sequence of events as a whole, for example:
  - "timeline", "the timeline", "give/show me the timeline"
  - "time line"
  - "chronology", "in order", "order of events"
  - "what happened when"
  - "list the dates", "key dates", "all the dates"
- **Not timeline** when the question asks about one thing, even if it mentions a date. These go to the model:
  - "when did X happen"
  - "what date was the meeting"
  - "is the plan still current"
- Keep the patterns in one exported array so they can be tested and extended later. No model call, no domain words.

Tests (the router alone):

- At least 8 phrasings that route: the ones above, plus upper case, a trailing "?", and "Give me the timeline please".
- At least 6 that don't: "when did the plan end?", "what date was the meeting?", "is there a newer plan?", "what is missing?", "explain the timeline of services in the plan" (it asks about content, so not routed), and "".

## §2. Build the timeline answer from what the Timeline page shows

- Use the **same function and data** the Timeline page uses to list events (find it from `HiveTimelinePanel` / the timeline page loader). Don't build a second timeline.
- **Reply body:**
  - **Parent audience:**
    - Line 1: "Here are the <n> most recent dated events in your papers."
    - Then up to **8** events, newest first, one per line: "<Mon D, YYYY> — <event text>".
    - Each line carries its event's source chip(s) in `sourceRefs`, exactly as the Timeline page has them.
  - **Professional audience:** the same, but line 1 reads "The <n> most recent dated events." and the dates keep the Timeline page's own format.
  - **More than 8 events:** the last line reads "And <m> more on the Timeline."
  - **No dated events:** "There are no dated events in the documents yet." and no chips.
  - **No study yet** (still reading): "The documents are still being read. The timeline will be ready when they are." and no chips.
- **A link to the Timeline page.** If assistant replies already support an action link (check how `itemKey` / routed replies render in `AskChat`), use that. Otherwise add one link under the reply, "See the full timeline", using the same link style as "Read the report". It goes to the hive's Timeline route (`hive-routes.ts`). Don't add a new component if an existing one fits, and say which one you used.
- **Finish the run** with `finishRun`, status `"routed"`, body, sourceRefs, `latencyMs` measured, `model: null` (or the existing value for no model), and `errorCode: null`. Log it with the existing answered/routed logger.
- **The model is never called** for a routed question. Its rate limit still counts the run as today.

Tests:

- A study with 12 dated events → the reply lists the newest 8, ends with "And 4 more on the Timeline.", and has the chips of those 8.
- No dated events and no study → the two fixed sentences.
- The parent date format, and the pro format unchanged.
- The model runner mock is **not** called for a routed question and **is** called for "is there a newer plan?".

## §3. The chat shows it like any other answer

No change to the chat bubble design. The routed reply shows as a normal assistant answer with its chips and the "See the full timeline" link. Check at 390 and 1440 in the gallery: add a gallery Ask state with the question "Give me the timeline" and a routed reply.

## Tests and checks

- Run only the tests for files you change, plus the new ones above.
- Then `npm run build` and `npm run ui:shots`.
- **Don't run the full suite.**

## Report back

- Branch, commit hash, pushed.
- Which function the timeline answer reads from.
- How the link is rendered (existing action or new link).
- ui:shots result.
- One line for a follow-up: other questions worth routing the same way (for example "what's missing", "what papers do I have"). Don't build them.
