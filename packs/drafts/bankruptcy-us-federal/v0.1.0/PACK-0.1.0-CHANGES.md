# bankruptcy-us-federal 0.1.0 (draft, not published)

First edition. Replaces the markdown `bankruptcy-intake` v1 (archived as `packs/archive/HiveForYou-Pack-bankruptcy-intake.v1.md`).
`chapter13-confirmation` v1 is left as it is for now.
Design: `claude/HiveForYou-BANKRUPTCY-PACK-V2.md`. Evidence: R-001, 38 email threads with the firm (Apr 8 to Dec 7 2026),
summarised in `claude/HiveForYou-BANKRUPTCY-FLOW.md`.

## Two files, one source (same split as IEP)
| File | Read by | IEP equivalent |
|---|---|---|
| `bankruptcy-domain-pack-source.v0.1.0.json` (`hive.domain-pack-source/1`) + 7 companion files | Study, reports, Overview "papers to ask for" (customerRequest), once published | `iep-us-federal` 0.6.x |
| `packs/HiveForYou-Pack-bankruptcy-intake.md` v2 (pack format 2) | New-client starting checklist, practice areas, assistant briefing, requests | `HiveForYou-Pack-iep-initial.md` v7 |

Both are written by `docs/packs/bankruptcy-us-federal-gen.py` (`python -I docs/packs/bankruptcy-us-federal-gen.py <outdir>`).
Never edit either by hand; change the generator and regenerate.

## Companion files (same schemas as IEP 0.6.3)
| File | Schema |
|---|---|
| `bankruptcy-domain-authority-register.json` | `hive.domain-authority-register/1 (PROPOSED)` - every authority NOT_REVIEWED |
| `bankruptcy-domain-ontology-spec.json` | `hive.domain-ontology-spec/1 (PROPOSED)` |
| `bankruptcy-domain-state-overlays.v1.json` | `hive.domain-state-overlay-spec/1` |
| `bankruptcy-domain-unsupported-operators.v1.json` | `hive.domain-unsupported-operator-spec/1` |
| `bankruptcy-domain-conflict-patterns.v1.json` | `hive.domain-conflict-pattern-spec/1` |
| `bankruptcy-domain-fact-classes.v1.json` | `hive.domain-fact-class-spec/1` |
| `bankruptcy-domain-workflow-coverage.v1.json` | `hive.domain-workflow-coverage-spec/1` |

## Contents
275 definitions: 22 entities, 13 relationships, 59 checks, 50 documents, 18 calculations (13 executable), 4 chains,
35 questions, 2 personas (stage-gated by DOCUMENT_PRESENT on the filed petition or notice of case), 2 reports,
5 workflows (declared, review-protected, not executed), 43 terms, 10 notes, 9 guidelines, 1 ranking, 2 signals.

## Verified on repo main 6f1feb4
- `compileDomainPack`: ok, 0 issues.
- `prepareInvestigationStudy` on the folder (source + 7 companions): ok.
- `parsePackMarkdown` on the markdown v2: ok. 59 checks, 12 Ask the person, 11 standing, 50 documents, 43 terms, 10 notes.
  `packChecklistItems`: 23 starting rows (triage and pre-filing); 27 rows held back as "(later)".
- Reading: every document `why`, term meaning, note and customer question is grade 8 or below with no banned word.
  Chapter names appear only in post-chapter documents and the glossary.
- 42 of 42 R-001 email findings map to a definition.

## Before publishing (BK-2, Dec 10 2026)
Edited in place while still unpublished: `applicability.documentHints` gained "certificate of counseling",
"debtor questionnaire", "proof of claim", "trustee", "debtor", "creditor", "past due" and "collection", so a hive
reaches the selection threshold of 2 from its own papers. No other change; the markdown v2 is unchanged.
Re-verified: compileDomainPack 0 issues; prepareInvestigationStudy ok.

## Known limits (see unsupported-operators file)
- No DIVIDE: the Subchapter V half-or-more business-debt test is the professional's judgment (C13 gives the totals).
- No MULTIPLY: equity is whole-property; the debtor's share of joint property is applied by hand.
- No negative interval: tax return 7 days before the 341 meeting is stated in words (C16).
- Study-date day counts (C2, C17) are DECLARATION_ONLY, as IEP C10.
- All citations are REFERENCE until a named reviewer checks them; only then can an addendum be blocked from overriding them.
- No state exemptions, medians or district rules: professional addendum only.
