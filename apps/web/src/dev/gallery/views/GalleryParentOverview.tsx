"use client";

import type { RequestItem, StudyView, StudyViewSources } from "@hiveforyou/contracts";

import { PersonalHiveBoard } from "@/components/hives/PersonalHiveBoard";
import {
  GALLERY_ASK_CLIENT_PAGE,
  GALLERY_CLIENT_ID,
  GALLERY_HIVE,
  GALLERY_PEOPLE_CLIENT_PAGE,
} from "@/dev/gallery/fixtures/board-messages";
import { flagsFromDocumentRows, type ParentPackDocument } from "@/lib/parent-overview";

import { GalleryHiveChrome } from "../gallery-hive-chrome";

const DOC = "5a5a5a5a-0000-4000-8000-0000000000d1";

const LEAD_VIEW = {
  schema: "hive.study-view/1",
  sections: [],
  blocks: [],
  components: [],
  packSections: [
    {
      order: 0,
      heading: "The short version",
      blocks: [],
      paragraphs: [
        {
          sentences: [
            { text: "Here is a calm start.", factIds: [], kind: "framing" as const },
            {
              text: "Maya's plan ended on Oct 30, 2026, and we don't see a newer one.",
              factIds: ["F1"],
            },
            { text: "It helps to ask soon.", factIds: [], kind: "general" as const },
            { text: "Her papers also don't show how her goals are going.", factIds: ["F2"] },
          ],
        },
      ],
    },
  ],
} as StudyView;

const LEAD_SOURCES: StudyViewSources = {
  documents: { [DOC]: { fileName: "IEP.pdf", typeInPlainWords: "IEP" } },
  facts: {
    F1: { sourceDocumentId: DOC, pageNumber: 1, quote: "The plan ended on Oct 30, 2026." },
    F2: { sourceDocumentId: DOC, pageNumber: 6, quote: "The goals do not say how they are going." },
  },
};

const QUESTIONS = [
  "This plan's dates are over. Is there a newer plan, or a review meeting I have not seen?",
  "What am I agreeing to when I sign?",
  "How did the team show this was not something else?",
  "What help will my child get: how much, how often, where, from when?",
  "Does that match what the testing found, and is the goal big enough to catch up?",
  "What should I ask or ask for before I sign?",
  "What does signing commit me to, and what happens next?",
];

function ask(packOrder: number, document: string, plainLabel: string, why: string, priority: 1 | 2): ParentPackDocument {
  return {
    id: `ask-${packOrder}`,
    document,
    plainLabel,
    aliases: [],
    holder: "The school",
    mode: "ask",
    priority,
    why,
    packOrder,
  };
}

function home(packOrder: number, document: string, plainLabel: string): ParentPackDocument {
  return {
    id: `home-${packOrder}`,
    document,
    plainLabel,
    aliases: [],
    holder: "You",
    mode: "ifYouHaveIt",
    priority: 2,
    why: "Add it if you have it.",
    packOrder,
  };
}

const PAPERS: ParentPackDocument[] = [
  ask(0, "IEP", "The written plan for your child's help", "This is the plan itself.", 1),
  ask(1, "Progress updates", "Updates on how the goals are going", "They show whether your child is moving toward each goal.", 1),
  ask(2, "Prior written notice", "The school's written notice of its decision", "The school has to explain each decision in writing. That includes anything it said no to.", 1),
  ...Array.from({ length: 11 }, (_, index) =>
    ask(index + 3, `Later paper ${index + 1}`, `Later paper ${index + 1}`, "Ask the school for this one.", 2),
  ),
  home(14, "Outside testing", "Testing done outside school"),
  home(15, "Doctor note", "A doctor's note"),
  home(16, "Work samples", "Work from home"),
];

const OPEN_REQUEST = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  hiveId: GALLERY_HIVE.id,
  source: "staff",
  packRowKey: null,
  title: "Send the written plan",
  detail: null,
  position: 1,
  state: "WAITING",
  stateNote: null,
  acceptedBy: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-06T00:00:00.000Z",
  documents: [],
  latestCheck: null,
} satisfies RequestItem;

const OWNER = {
  people: [{ userId: GALLERY_CLIENT_ID, role: "owner", displayName: "Maya Chen", state: "active", joined: true }],
  pendingInvitations: [],
};

const PAT_ID = "33333333-3333-4333-8333-333333333333";

const WITH_PRO = {
  people: [
    ...OWNER.people,
    {
      userId: PAT_ID,
      role: "professional",
      displayName: "Pat Pro",
      state: "active",
      joined: true,
      joinedAt: "2026-11-20T16:00:00.000Z",
      lastActiveAt: "2026-12-08T16:00:00.000Z",
    },
  ],
  pendingInvitations: [],
};

const WITH_PRO_ACTIVITY = {
  byUser: {
    [PAT_ID]: [
      {
        at: "2026-12-06T16:00:00.000Z",
        actorUserId: PAT_ID,
        kind: "message",
        text: "sent you a message",
      },
    ],
  },
};

function ParentOverviewGallery({ withProfessional }: { withProfessional: boolean }) {
  return (
    <GalleryHiveChrome
      titleSlug={withProfessional ? "overview-parent-with-pro" : "overview-parent"}
      firmless
      hiveName="Maya's Hive 11/05"
      hiveDescription=""
      workspaceWidth="board"
      documentCount={8}
      assistantPage={GALLERY_ASK_CLIENT_PAGE}
      peoplePage={GALLERY_PEOPLE_CLIENT_PAGE}
      people={withProfessional ? WITH_PRO : OWNER}
      activity={withProfessional ? WITH_PRO_ACTIVITY : undefined}
      account={{ initials: "AR", displayName: "Maya Chen", email: "maya@example.test", startingView: "own" }}
    >
      <PersonalHiveBoard
        hive={{
          ...GALLERY_HIVE,
          name: "Maya's Hive 11/05",
          description: "",
          kind: "own",
          firmId: null,
          isOwner: true,
          membershipRole: "owner",
        }}
        assistantName="HiveForYou"
        summary={{
          hasStudy: true,
          documentsIn: 8,
          paperCount: 8,
          checklistSize: PAPERS.length,
          toReview: 0,
          stillToCome: 14,
          study: { revisionNumber: 4, acceptedLabel: "Dec 6" },
        }}
        missingItems={[]}
        checklist={PAPERS.map((row) => ({ id: row.id ?? row.document, title: row.document, status: "not_in" }))}
        paperFlags={flagsFromDocumentRows(
          PAPERS.map((row) => ({
            document: row.document,
            plainLabel: row.plainLabel,
            aliases: row.aliases,
            mode: row.mode,
          })),
        )}
        paperCatalog={PAPERS}
        customerReport={LEAD_VIEW}
        customerReportSources={LEAD_SOURCES}
        questions={QUESTIONS}
        requests={withProfessional ? [OPEN_REQUEST] : []}
        uploadedDocuments={[]}
        initialPeople={{ ok: true, page: withProfessional ? GALLERY_PEOPLE_CLIENT_PAGE : { ...GALLERY_PEOPLE_CLIENT_PAGE, messages: [] } }}
        initialAsk={{ ok: true, page: GALLERY_ASK_CLIENT_PAGE }}
        currentUserId={GALLERY_CLIENT_ID}
        roster={
          withProfessional
            ? {
                professionalJoined: true,
                professionalName: "Pat Pro",
                ownerName: "Maya Chen",
                pendingEmail: null,
                viewerRole: "owner",
                viewerJoined: true,
              }
            : {
                professionalJoined: false,
                professionalName: null,
                ownerName: "Maya Chen",
                pendingEmail: null,
                viewerRole: "owner",
                viewerJoined: true,
              }
        }
        loadError={null}
        studyLoadError={null}
        view={null}
        sources={null}
        canonicalStudy={null}
        coverageGaps={[]}
      />
    </GalleryHiveChrome>
  );
}

/** Parent Overview as drawn: Maya's Hive 11/05, no professional. */
export function GalleryParentOverview() {
  return <ParentOverviewGallery withProfessional={false} />;
}

/** The same overview with a professional and one open request. */
export function GalleryParentOverviewWithPro() {
  return <ParentOverviewGallery withProfessional={true} />;
}
