"use client";

import { PersonalHiveBoard } from "@/components/hives/PersonalHiveBoard";
import {
  GALLERY_ASK_CLIENT_PAGE,
  GALLERY_CLIENT_ID,
  GALLERY_HIVE,
  GALLERY_PEOPLE_CLIENT_PAGE,
} from "@/dev/gallery/fixtures/board-messages";

import { GalleryHiveChrome } from "../gallery-hive-chrome";

const PEOPLE = {
  people: [
    { userId: GALLERY_CLIENT_ID, role: "owner", displayName: "Maya Chen", state: "active", joined: true },
    {
      userId: "33333333-3333-4333-8333-333333333333",
      role: "professional",
      displayName: "Pat Pro",
      state: "active",
      joined: true,
    },
  ],
  pendingInvitations: [],
};

/** Owner whose hive card omits the owner role, with an active Pro. Layout review only. */
export function GalleryPersonalBoard() {
  return (
    <GalleryHiveChrome
      titleSlug="personal-board"
      firmless
      hiveName="Maya"
      hiveDescription="Personal file"
      workspaceWidth="board"
      assistantPage={GALLERY_ASK_CLIENT_PAGE}
      peoplePage={GALLERY_PEOPLE_CLIENT_PAGE}
      people={PEOPLE}
      account={{ initials: "MC", displayName: "Maya Chen", email: "maya@example.test", startingView: "own" }}
    >
      <PersonalHiveBoard
        hive={{
          ...GALLERY_HIVE,
          name: "Maya",
          description: "Personal file",
          kind: "own",
          firmId: null,
          isOwner: false,
          membershipRole: "firm",
        }}
        assistantName="HiveForYou"
        summary={{
          hasStudy: true,
          documentsIn: 8,
          paperCount: 8,
          checklistSize: 11,
          toReview: 1,
          stillToCome: 2,
          study: { revisionNumber: 4, acceptedLabel: "Nov 5" },
        }}
        missingItems={[
          { id: "gap-paper-1", title: "Progress report", chip: null, gapKind: "REQUESTABLE_DOCUMENT" },
          { id: "gap-paper-2", title: "Meeting notes", chip: null, gapKind: "REQUESTABLE_DOCUMENT" },
          { id: "gap-paper-3", title: "Consent form", chip: null, gapKind: "REQUESTABLE_DOCUMENT" },
          {
            id: "request-added",
            title: "A paper the professional added",
            chip: null,
            fromRequestList: true,
            requestMode: "ask",
          },
          { id: "gap-later", title: "A record due later", chip: null, gapKind: "FUTURE_RECORD", when: "(later)" },
          { id: "gap-never", title: "A record left out", chip: null, requestMode: "never" },
          { id: "gap-opt", title: "Old report", chip: null, requestMode: "ifYouHaveIt" },
        ]}
        checklist={[
          { id: "paper-1", title: "Progress report", status: "not_in" },
          { id: "paper-2", title: "Meeting notes", status: "not_in" },
          { id: "paper-3", title: "Consent form", status: "not_in" },
          { id: "opt-1", title: "Old report", status: "not_in" },
        ]}
        paperFlags={{ byKey: { "old report": "optional", "a record left out": "skip" } }}
        questions={["Is this record still current?", "What should we ask for next?", "Who has the missing pages?"]}
        requests={[]}
        uploadedDocuments={[{ id: "doc-1", fileName: "maya-lease.pdf", createdAt: "2026-11-02T00:00:00.000Z" }]}
        initialPeople={{ ok: true, page: GALLERY_PEOPLE_CLIENT_PAGE }}
        initialAsk={{ ok: true, page: GALLERY_ASK_CLIENT_PAGE }}
        currentUserId={GALLERY_CLIENT_ID}
        roster={{
          professionalJoined: true,
          professionalName: "Pat Pro",
          ownerName: "Maya Chen",
          pendingEmail: null,
          viewerRole: "owner",
          viewerJoined: true,
        }}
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

/** A person's hive before the first study: the looks-like line and the usual papers. */
export function GalleryFirstHive() {
  return (
    <GalleryHiveChrome
      titleSlug="first-hive"
      firmless
      hiveName="Arjun"
      hiveDescription="Getting ready"
      workspaceWidth="board"
      documentCount={0}
      assistantPage={GALLERY_ASK_CLIENT_PAGE}
      peoplePage={GALLERY_PEOPLE_CLIENT_PAGE}
      people={{
        people: [{ userId: GALLERY_CLIENT_ID, role: "owner", displayName: "Priya Raman", state: "active", joined: true }],
        pendingInvitations: [],
      }}
      account={{ initials: "PR", displayName: "Priya Raman", email: "priya@example.test", startingView: "own" }}
    >
      <PersonalHiveBoard
        hive={{
          ...GALLERY_HIVE,
          name: "Arjun",
          description: "Getting ready",
          kind: "own",
          firmId: null,
          isOwner: true,
          membershipRole: "owner",
        }}
        assistantName="HiveForYou"
        summary={{
          hasStudy: false,
          documentsIn: 0,
          paperCount: 0,
          checklistSize: null,
          toReview: 0,
          stillToCome: 0,
          study: null,
        }}
        starter={{
          label: "records",
          papers: [
            { id: "notice", label: "The written notice", why: "It explains the decision in writing." },
            { id: "plan", label: "The current plan", why: "It says what happens next." },
          ],
        }}
        requests={[]}
        uploadedDocuments={[]}
        initialPeople={{ ok: true, page: GALLERY_PEOPLE_CLIENT_PAGE }}
        initialAsk={{ ok: true, page: GALLERY_ASK_CLIENT_PAGE }}
        currentUserId={GALLERY_CLIENT_ID}
        roster={{
          professionalJoined: false,
          professionalName: null,
          ownerName: "Priya Raman",
          pendingEmail: null,
          viewerRole: "owner",
          viewerJoined: true,
        }}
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
