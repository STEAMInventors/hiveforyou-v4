# HiveForYou V4 — System architecture

**Version:** 0.3 | **Status:** Logical architecture; V4-001/002 implemented; V4-003 upload/register path implemented **locally**, **not deployed** to a live Supabase project. | **Date:** 2026-10-31

## 1. Principles

- **One Hive → one evolving Canonical Study → many independent intent analyses/reports.** The Study is accepted evidence-backed knowledge, not model chat history.
- **Pack-free by default:** `hive-extract/1` is intent-independent, accepts one document/page range, returns untrusted `hive.doc-extraction/1` candidates. No mandatory domain schema/Pack. `hive-prep/1` is standalone IEP one-pass testing only.
- **Application-first:** fixed Documents/Study/Reports navigation, approved brand, model-proposed dynamic A2UI only inside validated component slots.
- **One processing design:** one library of server-side functions; run on an appropriate backend without duplicating an Oracle or an in-browser extraction engine.
- **No source, no claim:** a JSON output is not proof. Independently verify candidate quotations, page/subject/value relationships, structural constraints, and coverage before trusted acceptance.
- **No new configuration variables for each feature.** One model-access boundary and minimal necessary secrets; choose actual provider/deployment settings by approval, not fictitious examples.
- V4 is a **development project**, not production. Build thin working slices with synthetic documents; keep security and correctness checks meaningful and proportional.

## 2. Proposed topology

```text
User browser
   │  HTTPS / authenticated
   ▼
Next.js / Vercel  ── stable shell + API routes, access checks
   │
   ├─ Supabase Auth ── owner identity
   ├─ Supabase Storage ── private original documents / authorized read derivatives
   ├─ Supabase Postgres `hive` ── source metadata, runs, candidates, verified facts,
   │                              one Study/current revision, analyses, reports
   └─ Server-side workflow functions (portable TypeScript)
         ├─ readDocument (PDF/text/OCR/DOCX pages, quality, physical page)
         ├─ protect sensitive text, if approved (tokenization policy gate)
         ├─ extractDocument (`hive-extract/1` via one approved frontier-model adapter)
         ├─ verifyEvidence (independent page/quote/value/context/coverage)
         ├─ mergeStudy (versioned supported relationships and conflicts)
         ├─ analyzeIntent (pinned revision + permitted targeted source retrieval)
         ├─ composeView (validated A2UI JSON → allowlisted React components)
         └─ generateReport (Customer/Pro view, saved unique reportRunId)

For jobs exceeding Vercel execution limits → OPEN decision: use durable job execution,
retaining exactly these portable libraries, contracts and database state transitions.
```

**No Inngest, Oracle Worker, Python Reader, or deployed LiteLLM service is an assumed V4 prerequisite.** The founder is choosing a fresh architecture. The frontier gateway/provider remains an explicit pending technical and data-use choice; never call a model directly from the browser. Vercel function duration, file conversion tooling and multi-document reliability must be evaluated with actual constraints before accepting 20–30 file jobs.

## 3. Logical data flow and stage boundaries

| Stage | Input | Output | Owner of trust |
|---|---|---|---|
| Register | Signed-in user, Hive ID, file | Immutable private source identity, hash, metadata and upload receipt | Server authorization + database |
| Read | Authorized original | Physical pages, text/visual anchors, content/coverage digest, unreadable status | Server reader logic |
| Protect (conditional) | Approved sensitive page content | Transformed representation + separately secured reversible token map, if chosen | Security boundary; never model |
| Discover | One source/page range, prompt `hive-extract/1` | Strict `hive.doc-extraction/1` untrusted candidate JSON, quote/page and coverage | Frontier model proposes only |
| Parse/verify | Candidates and independently stored page evidence | Verified/unresolved/rejected dispositions + reason codes | Trusted pure Core + server authorized fetch |
| Merge | Accepted verified observations, previous current Study | Proposed then atomically accepted immutable Study revision | Server transaction and deterministic validation |
| Analyze | User intent + pinned revision | New intent analysis with findings, limits and citations | Model proposes; code checks refs and safe calculations |
| Compose | Authorized analysis + audience | Declarative A2UI spec, validated against allowlist | Trusted server/React renderer |
| Save report | Validated analysis/view + unique report run | Immutable report/history entry tied to Study revision | Server/database transaction |

**Processing states:** use explicit stages (`REGISTER`, `READ`, `EXTRACT`, `VERIFY`, `MERGE`, `ANALYZE`, `COMPOSE`, `SUCCEEDED`, `FAILED`) scoped to operations; not all are necessarily exposed as literal database enums. User-facing language is calm and truthful; failures preserve prior accepted revision/report.

## 4. Extraction and page boundaries

- The approved text of `hive-extract/1` is in `prompts/hive-extract/HiveForYou-Extract-v1.md`; do not let a test or generation utility silently modify it.
- Input: document ID, opaque file reference and optional **physical** `pageRange`. Output: one `hive.doc-extraction/1` JSON. A range is its own bounded model request, not a second extraction engine.
- Reader normalizes and identifies page order/markers, stores source/page digests and tracks OCR/read quality. Original source content remains private.
- Verbatim quotes must correspond to one contiguous source run. **Known prompt tension:** joining table cells with `|` may not match page bytes; enforce actual contiguous quote, preserve column context as structured metadata. Resolve the normative prompt text through explicit prompt revision, not an ad hoc silent exception.
- Page-range local IDs (e.g. `p11-20:F001`) are not DB identifiers. Store local→persistent mapping, prevent duplicates, and retain range/page provenance during merge.
- `glossary` expansions marked `source: general_knowledge` are **not source facts**; they never enter verified observations as document evidence. Document summaries are generated descriptions and require supporting fact refs to be used downstream.
- `emptyFields`, `referencedDocuments`, `instructionsIgnored` and coverage remain separate typed extraction artifacts with their own validation; an unchecked box is not an automatically absent document/field.
- No fact needs a prior user intent; later intent-specific coverage gaps can request selected authorized pages again without corrupting earlier accepted facts.

## 5. Independent verification and Study acceptance

1. Verify owner/Hive/source binding and immutable original/read digests before reading evidence.
2. Schema-validate candidate shape, source identifier, local IDs, modality/status, page window, `valueAsWritten`, quote sizes and field types.
3. Check exact contiguous source quote (with only a separately approved normalization policy) against the correct physical page; reject cross-page concatenation and quote reconstruction.
4. Check the **association**: quote actually supports subject, value, unit, modality, claimed date and relevant row/column. Existence of a number on a page alone is insufficient.
5. Distinguish `VERIFIED`, `UNRESOLVED`, `REJECTED`; keep reason codes. Unreadable/not examined is not a negative fact. A source saying something is not proof that the assertion is true in the world.
6. Save candidate/verifications with lineage. Model proposes semantic linking; code checks IDs, source and dates, preserves uncertain/conflicting claims, then **atomically advances** the one current Study revision pointer only if an accepted revision is valid.
7. Later Study revisions do not rewrite previous revisions; one Hive has no accepted Study until first successful processing.

> **Superseded by D-052 (in progress).** The pinned Rebuild path below is the current Domain Pack study assembly. Unpinned Hives stay on `hive-canonicalize/1`.

**Pinned Rebuild investigation (D-065, D-066, D-070, Stage 5E.4C, local):** a Hive with a stored Domain Pack selection posts `hive.domain-investigation/2` on `POST /v1/study-agent-turn` (`task: "investigation"`, study alias, revised D-064 provider gate (approved resolved model, no Hive allowlist)). `hive.domain-investigation/1` stays loaded and is still accepted on that task. When the prepared plan has persona obligations, the same `runInvestigationWindows` scheduler used by a pack-guided Rebuild runs the investigation. The engine id stays the pinned prompt. Checkpoints stay `hive.investigation-window-progress/1` on the run and do not switch the run to `hive.pack-guided-study/1`. Round and tool-call totals do not end the Study. An invocation still pauses on wall clock, tokens, request bytes, or estimated cost, and the canonicalize stage continues the same run. Cumulative input tokens, output tokens, and estimated cost are authorized by Hive Core (`STUDY_RESOURCE_ALLOWANCE`). Exhausting that allowance keeps the checkpoint and pauses without a handoff until an explicit finite grant (D-071). That grant is an owner request checked on the server. It is stored on the same checkpoint and resumes the same run. The engine id and the pinned pack version stay as they were. A resource pause that records no round, while the allowance still covers another turn, stops after four such pauses as a scheduler stall. A plan with no persona obligations still uses `runDomainMappingInvestigation`. That loop keeps one catalog window per turn, asks request questions first, and stops with `investigation_capacity` or `mapping_agent_budget_exhausted` when the study-wide ceilings cannot hold the work. Page text arrives only through `read_pages`. `CoordinatedInvestigationLedger` records proposals; the binder, coverage ledger, and rule engine validate them; `runInvestigationStudyEngine` assembles `hive.canonical-study/1`. The pin passes any compiled relationship structures stored beside the pack. A relationship is admitted only when one of those structures matches the quoted text and the verified endpoints; a model proposal alone stays unresolved. An executable criterion is decided from verified evidence. Checks the pack marks `REVIEW_REQUIRED`, and checks whose saved evidence is incomplete, stay `NOT_ASSESSED`. A field-presence check with complete coverage is `SHOWN` or `NOT_SHOWN`. Supported calculations are `DAYS_BETWEEN`, `DIFFERENCE`, `RATE_PER_WEEK`, `SUM_BY`, `ADD_INTERVAL`, and `REFERENCE_GAP` when the compiled bindings match the operator contract and the units, period, and provenance validate. The local selectable edition is iep-us-federal 0.5.0. v0.4.0 remains on disk and its digest is unchanged. A stored selection for another version or digest fails closed. Stage 5E.3 adds a forward-only check for `0.4.0` and `0.5.0` and a service-role insert for one Hive; that migration is not applied, and it does not rewrite existing selections. A later measurement can be compared with the baseline and the planned target. A failed run does not move the current revision or replace reports, and Rebuild does not dispatch Writers.

**Pack-guided window scheduler (D-070, local):** A Rebuild stored as `studyEngine: "pack-guided"` with persona obligations uses `runInvestigationWindows`. A pinned Rebuild whose plan has persona obligations uses that same scheduler and keeps its own prompt id. The scheduler does not stop the Study on the study-wide round or tool-call ceilings. Each invocation still pauses on wall clock, tokens, request bytes, or estimated cost (`investigation_resource_paused`) and the canonicalize stage continues the same run. The checkpoint's cumulative tokens and estimated cost are the Hive Core allowance (`STUDY_RESOURCE_ALLOWANCE`). Crossing that allowance pauses as `investigation_resource_authorization`, keeps the checkpoint, and does not hand off. An explicit finite grant, at most one more allowance and at most eight grants, is what lets a later invocation continue (D-071). The canonicalize stage does not dispatch that pause and does not grant it. The Hive owner's grant is checked on the server, stored on the same checkpoint, and resumes that processing run. A repeated request id is not a second grant. A resource pause that records no round, while the allowance still covers another turn, stops after four such pauses as `investigation_scheduler_stalled`. No-progress and retry limits are the same Hive Core budget. A newly accepted evidence-backed answer to an outstanding question counts as progress while its obligation is still open. That question id counts once across windows, turns, and checkpoint replay. Repeated answers, rejected submissions, and assertions with no accepted fact do not. A blocked window stays blocked. The model context is the current verified ledger, not a full tool replay. The compiled case context may include a fact's subject, attribute, and category only after each string passes the record-text boundary. Written values stay omitted while disclosure is withheld. Each model request and every tool result is checked against that boundary before the next request. Search and page results are not exempt. They return extraction ids and admitted semantic labels. Older checkpoint arguments still replay. A withheld result does not include page text. Exact label matching does not classify a record as missing, unclassified, or not applicable. Fixture authorization stays in `runPackGuidedStudy`. The mapping investigation loop remains only for a pinned plan with no persona obligations. The `StudyAgentLedger` loop, and `hive.pack-guided-canonicalize/1` for a pack with no persona obligations, still use the older study-wide ceilings and do not resume after those ceilings are spent. The pack-guided engine id remains `hive.pack-guided-study/1`. The window checkpoint schema remains `hive.investigation-window-progress/1`. This path does not add billing, an environment variable, a migration, or a Domain Pack edit.

**Agentic Canonical Study (D-042, D-044, V4-004A / V4-004C, local):** `INVESTIGATING` loads the frozen case-wide corpus of persisted authorized pages once (`get_study_source_pages` + `loadSourcePages`; manifest, page-set-digest and page-hash checks; no PDF reopening or OCR) and runs a bounded tool-calling loop (`apps/web/src/server/workflow/study-investigation.ts`). Each turn goes Vercel → `v4-planner` `POST /v1/study-agent-turn` (`study-agent-turn@1`, relay only) → LiteLLM `heavy_lifter`; the returned tool calls are executed on Vercel by the run-local `StudyAgentLedger` (`packages/contracts/src/analysis/study-agent.ts`), idempotent on `(runId, toolCallId)`. The prompt carries a page index, never concatenated page text; pages reach the model only through `read_pages`, and `hive-study-preview/1` (`D-044`) instructs case-wide phase batching across all plan questions (`P1`–`Pn`) together rather than sequential question-by-question investigation (reusing case-wide `E…` evidence ids across questions while keeping `F…` fact ids in assessments and determinations scoped to the same `questionId`). Evidence is checked when recorded; after `finish_study` the ledger assembles `hive.study-investigation/1`, the snapshot is rechecked, and the unchanged verifier decides. Budgets (rounds, calls, invalid calls, tokens, request bytes, estimated cost, 235 s wall clock) fail closed with `study_agent_budget_exhausted` and safe non-content progress counters in `diagnosticField` (`budget.<dimension>:r<used>/<allowed>:tc<calls>:inv<invalid>:q<completed>/<total>`); transient model errors restart the stage with a fresh ledger (no mid-loop resumption). Nothing is persisted until the verified Study is advanced to `VERIFYING_EVIDENCE`. **Corpus reconciliation (D-050, V4-004L, local):** before `finish_study` succeeds, every authorized document in the frozen corpus is recorded and given one disposition (`MATERIAL_FINDINGS_RECORDED`, `NO_MATERIAL_FINDINGS`, `UNRESOLVED`), and every `finish_question` lists its `evidenceNeeds`. The rules are one deterministic module (`packages/contracts/src/analysis/corpus-reconciliation.ts`) applied by the ledger and by `verifyStudyInvestigation`; `analysis-workflow.ts` passes `requireCorpusReconciliation: true` at `INVESTIGATING`, `VERIFYING_EVIDENCE` and `ACCEPTING_STUDY`, so an unreconciled Study never reaches `accept_study_revision` and the current revision and its reports stay. Accepted historical revisions are never re-verified. `UNRESOLVED` documents reach Writer as deterministic coverage notes; Writer is unchanged.

## 6. Intent analysis and A2UI

- User's request is evaluated against an **immutable pinned Study revision**. The model must cite accepted observation/finding IDs for case claims. Missing facts can lead to a scope-limited follow-up extraction, not an ungrounded answer.
- Deterministic numeric calculations preserve units, source inputs and methods. No unsupported model-invented arithmetic, diagnoses, legal verdict or eligibility promise.
- A2UI **proposes presentation**, not code or new factual content. Component allowlist, validated props/IDs, server-authorized data binding, bounded payloads, safe fallbacks and accessible rendering are mandatory. Granular A2UI entries (`Timeline`, `Checklist`, `RecordTable`, `Comparison`, `IssueList`, `QuestionList`, `KeyFindings`, `EvidencePanel`) require specific supporting claims and reject broad question-level `ANSWER` claims when atomic `FACT` claims exist; citations are never guessed by fuzzy text matching (`D-043`).
- Assessments carry `criterion` and `criterionSource` (`DOCUMENT` | `GENERAL_KNOWLEDGE`) from the accepted Study through `StudyClaim`, Writer input and A2UI binding, distinguishing source-backed facts from professional interpretation and general-knowledge criteria without rendering model-written fact statements as verbatim source quotes (`D-043`).
- Narrative sections and scenario explorers are deduplicated in reading order, narrative blocks repeating structured components are omitted, and structured components satisfy mandatory uncertainty coverage only when their rendered text visibly presents the uncertainty (`D-043`).
- Only fixed application components may perform mutations; AI cannot invent navigation destinations, call endpoints or auto-share data.

> **Superseded by D-052 (in progress).**

- Reports are generated independently with unique `reportRunId` per Generate through an application-orchestrated Writer (`WriterCompiler` / `WriterAgentLedger` + `runWriterAgent`, `D-045`, `D-047`) with three logical responsibilities: presentation planning (`hive.writer-presentation-plan/1`), structured content generation (`compose_writer_report`, `apply_writer_correction` and segmented unit tools), and deterministic validation/compilation (`validateWriterReport`, `evaluateScenarios`, `buildReport`) before `save_report`. Rejected content units never mutate previously accepted sections, scenarios or view components. Transient model/network failures (`transition_report_run` → `QUEUED` with `next_dispatch_at`) schedule delayed continuation through the worker dispatcher (`30s * attemptCount` backoff, max 3 attempts); Writer budget exhaustion (`writer_agent_budget_exhausted`) fails closed without automatic retries; retries within the same run are idempotent and prior accepted Study revisions and reports remain intact on failures (`D-041`, `D-043`, `D-045`, `D-046`, `D-047`).

## 7. Privacy and reliability boundaries

- Supabase Auth + RLS + server authorization on every owner-scoped lookup; public APIs never accept an arbitrary model-generated owner ID. Private Storage, least privilege, secret isolation and sanitized logging.
- **Tokenization is a proposed capability, not implicit HIPAA de-identification.** If enabled, keep original/derived/page/token mapping separate, protect the map, and restore original source quotes only through an authorized verified pathway. BAA/provider/retention and risk assessment required before real sensitive information.
- Every I/O boundary has structured error codes, correlation/run IDs, bounded timeouts and safe retry strategy; idempotent register/merge/report writes and explicit partial/failed status.
- Distinguish client validation, denied access, unsupported type, unreadable source, incomplete range, malformed model JSON, mismatched quote, model timeout and failed DB commit. Failure never promotes unverified candidates or erases accepted results.

## 8. Phased physical realization

1. **V4-001 (done):** Next.js app shell, brand, observability contract.
2. **V4-002 (done):** Supabase Auth, owner Hives, Edge-backed Hive APIs, RLS on `hive.hives`.
3. **V4-003 (in progress, local):** written intent at create (D-026), prepare/register upload with quota and hash scan (D-027), Documents tab list/status. **Not yet:** document read pipeline or page-aware viewer.
4. **V4-003 completion gate:** deploy migration + `v1-source-documents`; verify live authenticated registration before closing ticket.
5. **V4-004 (paused, awaiting live verification; D-039–D-041):** Analyze / Prompt Preview — durable `processing_runs` preparation run; planning calls only through the authenticated Oracle `v4-planner` (loopback, behind the Reader's TLS proxy) to private LiteLLM `sorter`; immutable `study_prompt_previews`; extended end-to-end to Canonical Study acceptance and Customer/Pro reports (D-041).
5a. **V4-004A (paused, awaiting live verification; D-042):** agentic Canonical Study — bounded tool-calling investigation over the case-wide page corpus replaces the single Study JSON call; contract, verifier, acceptance, Writer and A2UI unchanged.
5b. **V4-004B (paused, awaiting live verification; D-043):** Writer reliability and evidence precision — explicit `(block.type, claim.kind)` instructions in `hive-writer/1`, delayed report retry dispatch (`30s * attemptCount`), specific granular A2UI claim provenance (rejecting broad `ANSWER` claims when atomic facts exist), assessment `criterion`/`criterionSource` provenance and verbatim quote separation, and deduplicated narrative/structured report composition.
5c. **V4-004C (paused, awaiting live verification; D-044):** case-wide batched agentic Study investigation and safe budget diagnostics — replaces sequential per-question investigation instructions in `hive-study-preview/1` with case-wide phase batching across all plan questions (`P1`–`Pn`), explicit `E…` evidence-sharing and per-question `F…` fact-scoping rules, and safe non-content budget progress counters (`budget.<dimension>:r<used>/<allowed>:tc<calls>:inv<invalid>:q<completed>/<total>`) on `study_agent_budget_exhausted`.
5d. **V4-004D (paused, awaiting live verification; D-045):** agentic Writer with immediate validation — replaces the one-shot Writer JSON completion with a bounded five-tool loop (`set_report_outline`, `record_section`, `record_scenario`, `record_view_component`, `finish_report`) executed by `WriterAgentLedger` on Vercel over `POST /v1/study-agent-turn` (`task: "writer"`, alias `harvester`), validating blocks, scenarios and A2UI components immediately and assembling the unchanged `hive.writer-report/1` for `buildReport()` and `save_report`.
5e. **V4-004E (paused, awaiting live verification; D-046):** resumable Analyze and report reuse (`20261102180000_resumable_analyze_and_report_reuse.sql`) — reuses compatible accepted Study revisions and existing Customer/Pro reports, dispatching only missing or failed Writer runs without rerunning Study investigation or document reads.
5f. **V4-004F (active, D-047):** scalable Writer agent and dynamic A2UI — application-orchestrated Writer with presentation planning (`hive.writer-presentation-plan/1`), structured content generation (`compose_writer_report`) and targeted unit correction (`apply_writer_correction`), deterministic validation/compilation (`WriterCompiler` + `buildReport`), and privacy-safe runtime observability.
6. **V4-005:** one real frontier extraction from synthetic document with prompt/contract. Verify candidate persistence/output only; not yet trusted Study.
7. **V4-006:** independent verification and first accepted Study with functional source-chip navigation (requires read/viewer from V4-003 follow-on or same ticket extension when approved).
8. **V4-007/008:** analyze once and dynamically present; save Customer/Pro reports and independent run history.
9. **V4-009+:** incremental multi-document processing, negative-path and privacy/data-lifecycle completion.

**Do not require an up-front platform/orchestration migration merely to start V4 development.** Select a durable executor when an actual workload shows it is needed, before claiming long-job reliability. See `HiveForYou-DEVELOPMENT-PLAN.md`, `HiveForYou-NEXT.md`, `HiveForYou-DECISIONS.md`.

## 9. Analytical Intelligence extension (2026-10-31; proposed, not deployed)

**New flow after acceptance:** `accepted Study revision → discoverOpportunities → qualifyOpportunities → planAnalysis → validateAnalysisPlan → executeAnalysis → verifyAnalysisResult → presentInsight`. Optional scenario path: `createScenarioOverlay → compileScenarioModel (LLM) → validateScenarioModel → evaluateScenario → compareScenarios`. These are logical functions, not new required services/packages or already-authorized identifiers.

**Trust separation:** `source → untrusted extraction → verified facts → immutable Study revision → proposed analytical opportunities → validated analysis plan → executed result → evidence- and method-linked insight`. Scenario overlay extends a *pinned* Study revision without mutating it. Opportunity proposal, LLM causal edge, external rule, interpretation and computed value are separate kinds of claims.

**LLM responsibility:** discover candidate analysis questions from existing fact/coverage manifests and user goal; propose typed inputs and dependency graph; reason qualitatively within bounds; identify needed outside rules, assumptions and unknowns; compose read-only presentation. **Trusted Core responsibility:** authorization, ref/coverage/subject/date/unit checks, deterministic arithmetic, plan validation, input-dependent rules/solver dispatch, provenance checks and transactional persistence. A solver's `OPTIMAL` is valid only for the formalized constraints—not proof the model describes reality.

**Execution router:** `{aggregation, comparison, chronology, reconciliation, coverage_check, conditional_rule_evaluation, optimization, qualitative_synthesis}` are *proposed analysis kinds*, not a fixed domain ontology. Use the smallest supported operation. For rules: retrieve authoritative source + jurisdiction + effective version and check applicability; otherwise `BLOCKED`/qualified partial result. For optimization: constrain a typed intermediate representation to safe supported operators, compile to an approved backend (OR-Tools only if needed) in a sandboxed trusted service; never run unrestricted model-authored Python/JS/SQL. When mathematical formulation cannot be certified, display a question rather than a quantitative prediction.

**Cost/reliability:** one bounded discovery pass per accepted revision (idempotent on revision + discovery version) with ranked top-N candidates; defer high-cost executions until approved by policy/user. Cache identical inputs/methods, invalidate affected analyses on new revisions, cap tokens/runtime/tool calls, log sanitized stage/cost/status. Always keep prior accepted Study/reports intact.

**Presentation:** retain fixed Documents · Study · Reports shell. In Study add allowlisted `SuggestedAnalyses`, `AnalysisResult`, `ScenarioExplorer`, `DependencyView`, `ScenarioComparison` as proposed views/component families. Report artifacts pin analysis/scenario inputs and revision. A2UI is read-only/validated; user-initiated actions route through typed authorized application commands.

**Example — conditional bankruptcy comparison:** ask whether individual/entity debtor; read dated asset, liability and income facts; retrieve applicable authoritative rules; propose Chapter 7/Chapter 11 paths and unresolved eligibility factors; compute only valid financial comparisons; present tradeoffs and questions for counsel. Avoid implied court-outcome probabilities or an authoritative chapter recommendation.

**Contract gates:** names and JSON shapes for opportunity, plan, result, scenario and comparison need explicit schema design during their tickets. Keep `hive-extract/1` and `hive.doc-extraction/1` unchanged. No new auto-execution infrastructure approved by this document.
