import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  DOCUMENT_REQUEST_LIST_COMPONENT,
  buildAbbreviationRows,
  domainPackToLegacyPack,
  packGlossary,
  STUDY_VIEW_SCHEMA,
  type DocumentRequestItem,
  type DomainPackSource,
  type StudyView,
  type StudyViewPackSection,
  type StudyViewRow,
} from "@hiveforyou/contracts";

import { StudyReport } from "@/components/study/StudyReport";
import { GALLERY_HIVE_ID } from "@/dev/gallery/fixtures/board-messages";
import { GalleryHiveChrome } from "@/dev/gallery/gallery-hive-chrome";

const TITLE = "Maya's first IEP: what it says and what to ask";

function packFile(): string {
  const relative = join("packs", "drafts", "iep-us-federal", "v0.6.3", "iep-domain-pack-source.v0.6.3.json");
  for (const root of [process.cwd(), join(process.cwd(), ".."), join(process.cwd(), "../..")]) {
    const full = join(root, relative);
    if (existsSync(full)) return full;
  }
  throw new Error("Pack edition 0.6.3 is not on disk.");
}

function sentence(text: string, generated = false) {
  return {
    sentences: [{ text, factIds: [] as string[], ...(generated ? { generated: true as const } : {}) }],
  };
}

function note(id: string, statement: string): StudyViewRow {
  return { id, statement, values: [] };
}

function paper(id: string, title: string, why: string, later = false): DocumentRequestItem {
  return {
    id,
    kind: later ? "FUTURE_RECORD" : "REQUESTABLE_DOCUMENT",
    title,
    why,
    holder: "The school",
    holderType: "THIRD_PARTY",
    basis: { type: "USUALLY_EXPECTED" },
    customerRequest: { mode: later ? "ifYouHaveIt" : "ask", priority: 2, why },
  };
}

function parentView(): StudyView {
  const source = JSON.parse(readFileSync(packFile(), "utf8")) as DomainPackSource;
  const pack = domainPackToLegacyPack(source);
  const glossary = packGlossary(pack);
  const word = glossary.find((entry) => entry.match === "expansion") ?? glossary[0];
  const named = word ? `${word.label}${word.expansion ? ` (${word.expansion})` : ""}` : "the plan";
  const later = Array.from({ length: 8 }, (_, index) =>
    sentence(
      `What happens next, part ${index + 1}. Read this page with the team, write down what you still need, and bring it to the meeting. The last section of this report is What happens next.`,
      true,
    ),
  );
  const sections: StudyViewPackSection[] = [
    {
      order: 0,
      heading: "The short version",
      paragraphStyle: "plain",
      paragraphs: [
        sentence(`Maya's plan is in place. The papers use ${named}. You can ask the school to change what does not fit.`),
        sentence("Three things to do before you sign: read the goals, ask your questions, and ask for the papers that are still missing."),
      ],
      blocks: [],
    },
    {
      order: 1,
      heading: "What happened, step by step",
      paragraphStyle: "list",
      paragraphs: [
        sentence("March 4, 2025. The school finished the testing and sent the report home."),
        sentence("April 12, 2025. The team met and wrote the first plan."),
        sentence("May 2, 2025. The plan came home for you to read before you sign."),
      ],
      blocks: [],
    },
    {
      order: 2,
      heading: "What the testing found",
      paragraphStyle: "plain",
      paragraphs: [sentence(`The testing report is the paper that explains ${named}. Read the scores with the person who gave the tests.`)],
      blocks: [],
    },
    {
      order: 3,
      heading: "What's missing, and why it matters",
      paragraphStyle: "numbered",
      paragraphs: [sentence("The goal for reading does not say how often the school will check progress.")],
      blocks: [],
    },
    {
      order: 4,
      heading: "Before the meeting",
      paragraphStyle: "numbered",
      paragraphs: [],
      blocks: [{ name: "general_notes", rows: [note("n1", "Bring the plan and a pen."), note("n2", "Write your questions down.")] }],
    },
    {
      order: 5,
      heading: "Questions to ask at the meeting",
      paragraphStyle: "numbered",
      asksQuestions: true,
      paragraphs: [
        sentence("Who teaches the reading goal, and how many minutes a week?"),
        sentence("What happens if Maya does not meet the goal?"),
        sentence("When will we see the next progress note?"),
      ],
      blocks: [],
    },
    {
      order: 6,
      heading: "Before you sign",
      paragraphStyle: "numbered",
      paragraphs: [],
      blocks: [{ name: "general_notes", rows: [note("s1", "The dates match the meeting."), note("s2", "Every goal has a way to measure it."), note("s3", "You know which papers are still missing.")] }],
    },
    {
      order: 7,
      heading: "Documents to ask the school for",
      paragraphStyle: "plain",
      paragraphs: [sentence("These are the papers that explain the plan. Ask for the ones you do not have yet.")],
      blocks: [{ name: "gaps", rows: [] }],
      documentRequestList: {
        name: DOCUMENT_REQUEST_LIST_COMPONENT,
        courtRecordCount: 0,
        items: [
          paper("eval", "The testing report", "It shows what the tests found."),
          paper("goals", "The goal page", "It is the page you will talk about."),
          paper("progress", "The last progress note", "It shows whether the last goals were met.", true),
        ],
      },
    },
    {
      order: 8,
      heading: "What happens next",
      paragraphStyle: "plain",
      paragraphs: later,
      blocks: [],
    },
  ];
  const reportText = sections
    .flatMap((section) => section.paragraphs.flatMap((paragraph) => paragraph.sentences.map((item) => item.text)))
    .join("\n");
  const shortForms = buildAbbreviationRows(
    pack,
    [
      {
        id: "paper-fape",
        subject: "Plan",
        attribute: "offer",
        valueAsWritten: "FAPE",
        sourceDocumentId: "doc-1",
        pageNumber: 1,
        quote: "The school offers FAPE.",
      },
      {
        id: "paper-lre",
        subject: "Placement",
        attribute: "setting",
        valueAsWritten: "LRE",
        sourceDocumentId: "doc-2",
        pageNumber: 2,
        quote: "The services are provided in the LRE.",
      },
    ],
    reportText,
  );
  sections.push({
    order: 9,
    heading: "Short forms you'll see",
    paragraphStyle: "plain",
    paragraphs: [],
    blocks: [{ name: "abbreviations", rows: shortForms }],
  });
  return {
    schema: STUDY_VIEW_SCHEMA,
    sections: [],
    blocks: [],
    components: [],
    intent: TITLE,
    packMeta: {
      packTitle: pack.meta.title,
      packVersion: pack.meta.version,
      verified: pack.meta.verified,
      personaWho: {},
    },
    packSections: sections,
    glossary,
  };
}

export function GalleryParentReport() {
  const view = parentView();
  return (
    <GalleryHiveChrome
      titleSlug="report-parent"
      section="reports"
      firmless
      hiveName="Maya's Hive 11/05"
      hiveDescription=""
      documentCount={8}
      account={{ initials: "MC", displayName: "Maya Chen", email: "maya@example.test", startingView: "own" }}
    >
      <article className="min-w-0" data-print="report">
        <StudyReport
          hiveId={GALLERY_HIVE_ID}
          hiveName="Maya's Hive 11/05"
          view={view}
          sources={{ documents: {}, facts: {} }}
          header={{
            kind: "report",
            audience: "CUSTOMER",
            fallbackTitle: TITLE,
            revisionNumber: 1,
            writtenAt: "2025-05-02T12:00:00.000Z",
            currentRevisionNumber: 1,
          }}
          documentPages={{ "doc-1": 4, "doc-2": 2 }}
          flatInPaper
        />
      </article>
    </GalleryHiveChrome>
  );
}
