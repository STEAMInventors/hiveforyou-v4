"use client";

import { PeoplePageView } from "@/components/hives/PeopleAccess";
import { GALLERY_CLIENT_ID, GALLERY_HIVE, GALLERY_HIVE_ID } from "@/dev/gallery/fixtures/board-messages";

import { GalleryHiveChrome } from "../gallery-hive-chrome";

const PAT_ID = "33333333-3333-4333-8333-333333333333";
const INVITE_ID = "44444444-4444-4444-8444-444444444444";

const JOINED = {
  userId: PAT_ID,
  role: "professional",
  displayName: "Pat Price",
  email: "pat.price@example.test",
  state: "active",
  joined: true,
  joinedAt: "2026-11-20T16:00:00.000Z",
  lastActiveAt: "2026-12-08T16:00:00.000Z",
};

const OWNER = {
  userId: GALLERY_CLIENT_ID,
  role: "owner",
  displayName: "Maya Chen",
  email: "maya@example.test",
  state: "active",
  joined: true,
  joinedAt: "2026-11-05T16:00:00.000Z",
  lastActiveAt: "2026-12-08T16:00:00.000Z",
};

function peoplePayload(inviteEmail: string | null) {
  return {
    people: [OWNER, JOINED],
    pendingInvitations: [
      {
        invitationId: INVITE_ID,
        email: inviteEmail,
        role: "professional",
        invitedAt: "2026-12-01T16:00:00.000Z",
        expiresAt: "2026-12-15T16:00:00.000Z",
      },
    ],
  };
}

const ACTIVITY = {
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

const HIVE = {
  ...GALLERY_HIVE,
  id: GALLERY_HIVE_ID,
  hiveId: GALLERY_HIVE_ID,
  name: "Maya's Hive 11/05",
  description: "",
  kind: "own" as const,
  firmId: null,
};

export function GalleryPeople() {
  return (
    <GalleryHiveChrome
      titleSlug="people"
      firmless
      section="people"
      peopleCount={2}
      hiveName="Maya's Hive 11/05"
      hiveDescription=""
      people={peoplePayload("dr.lee@clinic.org")}
      activity={ACTIVITY}
      account={{ initials: "MC", displayName: "Maya Chen", email: "maya@example.test", startingView: "own" }}
    >
      <PeoplePageView hive={{ ...HIVE, isOwner: true, membershipRole: "owner" }} currentUserId={GALLERY_CLIENT_ID} />
    </GalleryHiveChrome>
  );
}

export function GalleryPeopleProView() {
  return (
    <GalleryHiveChrome
      titleSlug="people-pro-view"
      firmless
      viewerProfessional
      section="people"
      peopleCount={2}
      hiveName="Maya's Hive 11/05"
      hiveDescription=""
      people={peoplePayload(null)}
      activity={ACTIVITY}
      account={{ initials: "PP", displayName: "Pat Price", email: "pat.price@example.test", startingView: "clients" }}
    >
      <PeoplePageView hive={{ ...HIVE, isOwner: false, membershipRole: "professional" }} currentUserId={PAT_ID} />
    </GalleryHiveChrome>
  );
}
