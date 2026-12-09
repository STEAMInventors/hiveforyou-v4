/**
 * Two directions between hive.pack/2 and a domain-pack source.
 * legacyPackToEditableSource imports Markdown packs. It does not infer executable predicates.
 * domainPackToLegacyPack copies a JSON source onto the Pack shape canonicalize and write already read.
 */
import { PACK_CALCULATION_OPERATORS, PACK_REPORT_BLOCKS, DOMAIN_PACK_SOURCE_SCHEMA, type DomainPackSource, type PackDefinition, type PackOwner } from "./domain-pack-source";
import { normalizeGapHolderType } from "./canonical-gap-holders";
import { PACK_SCHEMA, type Pack, type PackAudience, type PackBriefObjective, type PackReportBlockRef, type PackReportTemplate } from "./pack-contracts";

const slug = (raw: string): string =>
  raw.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 100) || "unnamed";
const manual = () => ({ op: "REVIEW_REQUIRED" as const });

export type LegacyImportResult =
  | { ok: true; source: DomainPackSource; warnings: string[] }
  | { ok: false; errors: string[] };

/**
 * Imports the supported v2 sections without changing or re-parsing old packs.
 * The caller supplies asserted owner information; the compiler does not confer
 * editing/publishing permission. A server must authorize the actual actor.
 */
export function legacyPackToEditableSource(pack: Pack, owner: PackOwner): LegacyImportResult {
  const definitions: PackDefinition[] = [];
  const warnings = [
    "Legacy free-text checks require review; no deterministic verdict is asserted.",
    "Legacy calculations are declarations only until typed operands are reviewed.",
    "Legacy Markdown does not define a typed domain ontology or trusted jurisdiction.",
  ];
  const errors: string[] = [];
  const seen = new Set<string>();
  function push(definition: PackDefinition): void {
    if (seen.has(definition.id)) errors.push("duplicate_imported_definition:" + definition.id);
    else { seen.add(definition.id); definitions.push(definition); }
  }
  for (const [index, rule] of pack.rules.entries()) push({
    id:"guideline:legacy-"+(index+1),kind:"guideline",label:"Imported legacy guidance",
    text:rule,scope:"INVESTIGATION",
  });
  if (pack.rules.length) warnings.push("Legacy free-text rule IDs require manual stabilization before publication.");
  for (const check of pack.checks) push({
    id: "check:" + check.id, kind: "check", label: check.check,
    criterion: manual(), ...(check.question ? {question:check.question} : {}),
    evidenceDescription: check.evidence,
    ...(check.authority ? {authority:{kind:"REFERENCE",citation:check.authority} as const} : {}),
  });
  for (const row of pack.documentsUsuallyNeeded) push({
    id: "document:" + slug(row.document), kind: "document", label: row.document,
    aliases: [], appliesWhen: manual(), settlesCheckIds: row.settlesCheckIds.filter((id)=>id.trim() !== "" && id !== "-").map((id)=>"check:"+id),
    timingDescription:row.when,applicabilityDescription:row.appliesWhen ?? "",
  });
  for (const value of pack.computedValues) {
    if (!(PACK_CALCULATION_OPERATORS as readonly string[]).includes(value.op)) {
      errors.push("unsupported_legacy_calculation:" + value.id + ":" + value.op);
      continue;
    }
    push({
      id:"calculation:"+value.id, kind:"calculation", label:value.label,
      operator:value.op as (typeof PACK_CALCULATION_OPERATORS)[number],
      state:"DECLARATION_ONLY", inputFields:[], legacyInputs:value.inputs,scope:value.per,
    });
  }
  for (const chain of pack.chains) push({
    id:"chain:"+chain.id, kind:"chain", label:chain.label, links:[...chain.links],
  });
  for (const sq of pack.standingQuestions) push({
    id:"question:"+sq.id, kind:"question", label:sq.id, text:sq.question,
    audience: sq.audience === "customer" || sq.audience === "professional" ? sq.audience : "all",
    appliesWhen:manual(),conditionDescription:sq.askWhen,
  });
  for (const q of pack.askThePerson) push({
    id:"question:"+q.id, kind:"question", label:q.id, text:q.question,
    audience:q.audience === "customer" || q.audience === "professional" ? q.audience : "all",
    appliesWhen:manual(),rationale:q.why,
  });
  for (const persona of pack.personas) {
    const ids: string[] = [];
    for (const q of persona.lookingFor) {
      if (!q.id) { warnings.push("unkeyed_persona_question:"+persona.audience); continue; }
      const id = "question:"+persona.audience+":"+q.id;
      push({id,kind:"question",label:q.id,text:q.text,audience:persona.audience,appliesWhen:manual()});
      ids.push(id);
    }
    push({
      id:"persona:"+persona.audience,kind:"persona",label:persona.who,
      audience:persona.audience,context:persona.situation,questionIds:ids,
      knows:persona.knows,doesNotKnow:persona.doesNotKnow,decisions:persona.decisions,
      usefulWhen:persona.usefulWhen,leaveOut:persona.leaveOut,successTest:persona.successTest,
      ...(persona.voice ? { voice: persona.voice } : {}),
    });
  }
  for (const term of pack.terms) push({
    id:"term:"+slug(term.term),kind:"term",label:term.term,meaning:term.plainMeaning,
  });
  for (const table of pack.referenceTables) push({
    id:"referenceTable:"+slug(table.name),kind:"referenceTable",label:table.name,
    columns:[...table.headers],rows:table.rows.map((row)=>[...row]),
  });
  for (const note of pack.generalNotes) push({
    id:"note:"+note.id,kind:"note",label:note.id,text:note.text,showWhen:note.showWhen,
  });
  const supportedBlocks: ReadonlySet<string> = new Set(PACK_REPORT_BLOCKS);
  for (const audience of ["customer","professional"] as const) {
    const template = audience === "customer" ? pack.customerReport : pack.professionalReport;
    if (!template) continue;
    const sections = template.sections.map((section) => {
      const blockNames = section.blocks.map((b)=>b.name);
      for (const name of blockNames) if (!supportedBlocks.has(name)) warnings.push("unsupported_legacy_report_block:"+name);
      return {
        id:"section:"+slug(section.heading),
        heading:section.heading,
        blocks:blockNames.filter((name)=>supportedBlocks.has(name)),
        templateDescription:section.builtFromRaw,
      };
    });
    push({id:"report:"+audience,kind:"report",label:template.title,audience,sections,voice:template.voice});
  }
  if (pack.briefOnly) warnings.push("Legacy brief-only Pack has no typed executable rules.");
  if (errors.length) return {ok:false,errors};
  return {
    ok:true,
    warnings,
    source:{
      schema:DOMAIN_PACK_SOURCE_SCHEMA,
      identity:{
        packId:pack.meta.pack,version:pack.meta.version+".0.0",
        title:pack.meta.title,description:pack.meta.description,
      },
      ownership:owner,
      applicability:{
        jurisdiction:pack.meta.jurisdiction || "unspecified",
        verification:"UNVERIFIED",
        intentHints:pack.meta.matches.intent,
        documentHints:pack.meta.matches.documents,
      },
      definitions,
      changes:[],
      review:{status:"DRAFT"},
    },
  };
}
const QUESTION_ID_SOURCE = "question:[A-Za-z0-9][A-Za-z0-9._:-]*";
const QUESTION_RANGE_TAIL = new RegExp("^ to (" + QUESTION_ID_SOURCE + ")");

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function textOrNull(value: unknown): string | null {
  const trimmed = text(value).trim();
  return trimmed === "" ? null : value as string;
}

function trailingNumber(id: string): { prefix: string; n: number } | null {
  const match = /^(.*?)(\d+)$/.exec(id);
  if (!match) return null;
  const n = Number(match[2]);
  if (!Number.isSafeInteger(n)) return null;
  return { prefix: match[1], n };
}

/**
 * A same-prefix span such as "question:customer:L1 to question:customer:L3" includes
 * every defined question id from the start number through the end number.
 * A mismatched prefix, or an end number below the start, stays the two literal ids.
 */
function questionIdsIn(value: unknown, definedQuestionIds: ReadonlySet<string>): string[] {
  const source = text(value);
  const seen = new Set<string>();
  const ids: string[] = [];
  const push = (id: string): void => {
    if (seen.has(id)) return;
    seen.add(id);
    ids.push(id);
  };
  const idRe = new RegExp(QUESTION_ID_SOURCE, "g");
  let match: RegExpExecArray | null;
  while ((match = idRe.exec(source)) !== null) {
    const startId = match[0];
    const range = QUESTION_RANGE_TAIL.exec(source.slice(idRe.lastIndex));
    if (!range) {
      push(startId);
      continue;
    }
    const endId = range[1];
    const start = trailingNumber(startId);
    const end = trailingNumber(endId);
    idRe.lastIndex += range[0].length;
    if (start && end && start.prefix === end.prefix && start.n <= end.n) {
      for (let k = start.n; k <= end.n; k += 1) {
        const id = start.prefix + String(k);
        if (definedQuestionIds.has(id)) push(id);
      }
      continue;
    }
    push(startId);
    push(endId);
  }
  return ids;
}

function isAudience(value: unknown): value is PackAudience {
  return value === "customer" || value === "professional";
}

function stringRows(rows: unknown): string[][] {
  if (!Array.isArray(rows)) return [];
  const out: string[][] = [];
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    out.push(row.map((cell) => (typeof cell === "string" ? cell : cell == null ? "" : String(cell))));
  }
  return out;
}

/**
 * `block <name> (<args>)` in a section template, when `<name>` is one of that section's blocks.
 * A parenthetical that contains ":" is a pack id, not arguments.
 */
export function blockArgsFromTemplate(template: string, blockNames: readonly string[]): Map<string, string[]> {
  const allowed = new Set(blockNames.map((name) => name.trim().toLowerCase()).filter((name) => name !== ""));
  const found = new Map<string, string[]>();
  const pattern = /block\s+([A-Za-z_]+)\s*\(([^)]*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(template)) !== null) {
    const name = match[1]!.toLowerCase();
    if (!allowed.has(name) || found.has(name) || match[2]!.includes(":")) continue;
    found.set(
      name,
      match[2]!
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part !== ""),
    );
  }
  return found;
}

function sectionBlocks(names: readonly string[], template: string): PackReportBlockRef[] {
  const args = blockArgsFromTemplate(template, names);
  return names.map((name) => ({
    name: text(name),
    args: args.get(text(name).toLowerCase()) ?? [],
  }));
}

function reportOf(
  definition: Extract<PackDefinition, { kind: "report" }>,
  definedQuestionIds: ReadonlySet<string>,
): PackReportTemplate {
  const subjectNoun = text(definition.subjectNoun);
  const readingGrade = definition.readingGrade;
  return {
    title: definition.label,
    voice: "",
    ...(subjectNoun !== "" ? { subjectNoun } : {}),
    ...(typeof readingGrade === "number" ? { readingGrade } : {}),
    sections: definition.sections.map((section, index) => ({
      id: section.id,
      order: index + 1,
      heading: text(section.heading),
      blocks: sectionBlocks(section.blocks ?? [], section.templateDescription ?? ""),
      narrative: section.templateDescription ?? null,
      questionIds: questionIdsIn(section.templateDescription, definedQuestionIds),
      builtFromRaw: "",
      ...(section.paragraphStyle ? { paragraphStyle: section.paragraphStyle } : {}),
      ...(section.allowsGeneral === true ? { allowsGeneral: true } : {}),
      ...(Array.isArray(section.judgmentBasis) ? { judgmentBasis: [...section.judgmentBasis] } : {}),
    })),
  };
}

function reportHeadings(definitions: readonly PackDefinition[]): Map<PackAudience, Map<string, string>> {
  const headings = new Map<PackAudience, Map<string, string>>();
  for (const definition of definitions) {
    if (definition.kind !== "report" || !isAudience(definition.audience)) continue;
    const sections = new Map<string, string>();
    for (const section of definition.sections) sections.set(section.id, text(section.heading));
    headings.set(definition.audience, sections);
  }
  return headings;
}

function checkAudiences(definition: Extract<PackDefinition, { kind: "check" }>): PackAudience[] {
  const declared = (definition.audiences ?? []).filter(
    (audience): audience is PackAudience => audience === "customer" || audience === "professional",
  );
  if (definition.audiences != null && declared.length > 0) {
    const unique: PackAudience[] = [];
    for (const audience of declared) if (!unique.includes(audience)) unique.push(audience);
    return unique;
  }
  return definition.question != null ? ["customer", "professional"] : ["professional"];
}

function personaObjectives(
  definition: Extract<PackDefinition, { kind: "persona" }>,
  headings: ReadonlyMap<string, string>,
): PackBriefObjective[] {
  return (definition.objectives ?? []).map((objective) => ({
    id: objective.id,
    description: text(objective.description),
    questionIds: [...(objective.questionIds ?? [])],
    expected: text(objective.evidence?.expected?.statement),
    limits: text(objective.limits),
    checkIds: (objective.definitionIds ?? []).filter((id) => id.startsWith("check:")),
    reportSectionHeadings: (objective.reportSectionIds ?? [])
      .map((id) => headings.get(id) ?? "")
      .filter((heading) => heading !== ""),
  }));
}

/** Maps a domain-pack source onto `hive.pack/2`. Entity, relationship, and unknown kinds are skipped. */
export function domainPackToLegacyPack(source: DomainPackSource): Pack {
  const definitions = Array.isArray(source.definitions) ? source.definitions : [];
  const questions = new Map(
    definitions.flatMap((definition) =>
      definition.kind === "question" ? [[definition.id, definition] as const] : [],
    ),
  );
  const definedQuestionIds = new Set(questions.keys());
  const referencedQuestionIds = new Set<string>();
  for (const definition of definitions) {
    if (definition.kind !== "persona") continue;
    for (const id of definition.questionIds ?? []) referencedQuestionIds.add(id);
  }

  const rules: string[] = [];
  const personas: Pack["personas"] = [];
  const checks: Pack["checks"] = [];
  const standingQuestions: Pack["standingQuestions"] = [];
  const chains: Pack["chains"] = [];
  const computedValues: Pack["computedValues"] = [];
  const referenceTables: Pack["referenceTables"] = [];
  const documentsUsuallyNeeded: Pack["documentsUsuallyNeeded"] = [];
  const terms: Pack["terms"] = [];
  const abbreviations: Pack["abbreviations"] = [];
  const generalNotes: Pack["generalNotes"] = [];
  const basisLabels: NonNullable<Pack["basisLabels"]> = [];
  const judgmentRules: NonNullable<Pack["judgmentRules"]> = [];
  const signals: NonNullable<Pack["signals"]> = [];
  const rankings: NonNullable<Pack["rankings"]> = [];
  const definitionLabels: { id: string; label: string }[] = [];
  let customerReport: PackReportTemplate | null = null;
  let professionalReport: PackReportTemplate | null = null;
  const askThePerson: Pack["askThePerson"] = [];
  const headings = reportHeadings(definitions);

  for (const definition of definitions) {
    const definitionId = text(definition.id).trim();
    const definitionLabel = text(definition.label).trim();
    if (definitionId !== "" && definitionLabel !== "") definitionLabels.push({ id: definitionId, label: definitionLabel });
    switch (definition.kind) {
      case "guideline": {
        const line = text(definition.text).trim();
        if (line !== "") rules.push(line);
        break;
      }
      case "persona": {
        const lookingFor = (definition.questionIds ?? []).flatMap((id) => {
          const question = questions.get(id);
          if (!question) return [];
          const rationale = text(question.rationale).trim();
          return [{ id: question.id, text: question.text, ...(rationale !== "" ? { rationale } : {}) }];
        });
        const objectives = personaObjectives(definition, headings.get(definition.audience) ?? new Map());
        personas.push({
          audience: definition.audience,
          who: text(definition.label),
          situation: text(definition.context),
          knows: text(definition.knows),
          doesNotKnow: text(definition.doesNotKnow),
          lookingFor,
          decisions: text(definition.decisions),
          usefulWhen: text(definition.usefulWhen),
          leaveOut: text(definition.leaveOut),
          successTest: text(definition.successTest),
          ...(objectives.length > 0 ? { objectives } : {}),
          ...(definition.voice ? { voice: definition.voice } : {}),
        });
        break;
      }
      case "check":
        checks.push({
          id: definition.id,
          group: "",
          check: text(definition.label),
          evidence: text(definition.evidenceDescription),
          authority: text(definition.authority?.citation),
          question: definition.question ?? null,
          audiences: checkAudiences(definition),
        });
        basisLabels.push({ id: definition.id, kind: "check", label: text(definition.label), description: text(definition.evidenceDescription) });
        break;
      case "question": {
        if (referencedQuestionIds.has(definition.id)) break;
        const condition = text(definition.conditionDescription).trim();
        if (condition !== "") {
          standingQuestions.push({
            id: definition.id,
            audience: text(definition.audience),
            askWhen: condition,
            question: text(definition.text),
          });
          break;
        }
        askThePerson.push({
          id: definition.id,
          audience: text(definition.audience),
          question: text(definition.text),
          why: text(definition.rationale),
        });
        break;
      }
      case "chain":
        chains.push({
          id: definition.id,
          label: text(definition.label),
          links: Array.isArray(definition.links) ? definition.links.map((link) => text(link)) : [],
        });
        basisLabels.push({
          id: definition.id,
          kind: "chain",
          label: text(definition.label),
          description: (definition.links ?? []).map((link) => text(link)).join("; "),
        });
        break;
      case "calculation":
        computedValues.push({
          id: definition.id,
          label: text(definition.label),
          op: text(definition.operator),
          inputs: definition.legacyInputs ?? (definition.inputFields ?? []).join(", "),
          per: text(definition.scope),
          ...(definition.unit && text(definition.unit) !== "" ? { unit: text(definition.unit) } : {}),
          ...(definition.wrongUnits && definition.wrongUnits.length > 0
            ? { wrongUnits: definition.wrongUnits.map((item) => text(item)).filter((item) => item !== "") }
            : {}),
        });
        basisLabels.push({
          id: definition.id,
          kind: "calculation",
          label: text(definition.label),
          description: text(definition.legacyInputs) || (definition.inputFields ?? []).map((field) => text(field)).join(", "),
        });
        break;
      case "referenceTable":
        referenceTables.push({
          id: definition.id,
          name: text(definition.label),
          headers: Array.isArray(definition.columns) ? definition.columns.map((column) => text(column)) : [],
          rows: stringRows(definition.rows),
          ...(definition.authority?.citation ? { source: text(definition.authority.citation) } : {}),
        });
        basisLabels.push({
          id: definition.id,
          kind: "referenceTable",
          label: text(definition.label),
          description: (definition.columns ?? []).map((column) => text(column)).join(", "),
        });
        break;
      case "document": {
        const aliases = (definition.aliases ?? []).map((alias) => text(alias).trim()).filter((alias) => alias !== "");
        const plainLabel = text(definition.plainLabel);
        const alsoCalled = plainLabel === "" && aliases.length > 0 ? ` (also called: ${aliases.join(", ")})` : "";
        const record = definition as unknown as Record<string, unknown>;
        const holder = text(definition.holder);
        const holderType = normalizeGapHolderType(definition.holderType);
        documentsUsuallyNeeded.push({
          document: `${text(definition.label)}${alsoCalled}`,
          ...(plainLabel !== "" ? { plainLabel } : {}),
          ...(aliases.length > 0 ? { aliases } : {}),
          holder,
          holderType,
          when: text(definition.timingDescription),
          appliesWhen: textOrNull(definition.applicabilityDescription) ?? textOrNull(record.conditionDescription),
          gapKind: "REQUESTABLE_DOCUMENT",
          settlesCheckIds: definition.settlesCheckIds ?? [],
          ...(definition.customerRequest ? { customerRequest: { ...definition.customerRequest } } : {}),
        });
        break;
      }
      case "term": {
        const abbreviation = text(definition.abbreviation).trim();
        if (abbreviation !== "") {
          const alsoWritten = (definition.alsoWritten ?? [])
            .map((item) => text(item).trim())
            .filter((item) => item !== "");
          abbreviations.push({
            short: abbreviation,
            alsoWritten,
            expansion: text(definition.expansion).trim(),
            meaning: text(definition.meaning),
            match: definition.match === "expansion" ? "expansion" : "word",
          });
          break;
        }
        const plainAlsoWritten = (definition.alsoWritten ?? [])
          .map((item) => text(item).trim())
          .filter((item) => item !== "");
        terms.push({
          term: text(definition.label),
          plainMeaning: text(definition.meaning),
          ...(plainAlsoWritten.length > 0 ? { alsoWritten: plainAlsoWritten } : {}),
        });
        break;
      }
      case "note":
        generalNotes.push({
          id: definition.id,
          showWhen: text(definition.showWhen),
          text: text(definition.text),
        });
        basisLabels.push({ id: definition.id, kind: "note", label: text(definition.label), description: text(definition.text) });
        break;
      case "signal":
        signals.push({
          id: definition.id,
          label: text(definition.label),
          words: definition.words.map((word) => text(word)).filter((word) => word !== ""),
          ...(definition.when
            ? { when: { check: text(definition.when.check), verdictNot: definition.when.verdictNot.map((item) => text(item)) } }
            : {}),
        });
        break;
      case "ranking":
        rankings.push({
          id: definition.id,
          label: text(definition.label),
          note: text(definition.note),
          openVerdicts: definition.openVerdicts.map((item) => text(item)),
          defaultRank: definition.defaultRank,
          groups: definition.groups.map((group) => ({
            id: text(group.id),
            label: text(group.label),
            rank: group.rank,
            checks: group.checks.map((check) => text(check)),
          })),
        });
        break;
      case "judgmentRule":
        judgmentRules.push({
          id: definition.id,
          label: text(definition.label),
          basis: [...definition.basis],
          compute: text(definition.compute),
          labels: definition.labels.map((label) => ({
            name: text(label.name),
            ...(label.min !== undefined ? { min: label.min } : {}),
            ...(label.max !== undefined ? { max: label.max } : {}),
            words: label.words.map((word) => text(word)),
          })),
        });
        break;
      case "report":
        if (!isAudience(definition.audience)) break;
        if (definition.audience === "customer") customerReport = reportOf(definition, definedQuestionIds);
        else professionalReport = reportOf(definition, definedQuestionIds);
        break;
      default:
        break;
    }
  }

  return {
    schema: PACK_SCHEMA,
    meta: {
      pack: source.identity.packId,
      version: 1,
      title: text(source.identity.title),
      description: text(source.identity.description),
      matches: {
        intent: source.applicability.intentHints ?? [],
        documents: source.applicability.documentHints ?? [],
      },
      jurisdiction: text(source.applicability.jurisdiction),
      verified: text(source.applicability.verification),
      status: text(source.review.status),
    },
    briefOnly: false,
    rules,
    personas,
    askThePerson,
    checks,
    standingQuestions,
    chains,
    computedValues,
    referenceTables,
    documentsUsuallyNeeded,
    terms,
    abbreviations,
    generalNotes,
    customerReport,
    professionalReport,
    sources: [],
    basisLabels,
    judgmentRules,
    definitionLabels,
    ...(signals.length > 0 ? { signals } : {}),
    ...(rankings.length > 0 ? { rankings } : {}),
  };
}
