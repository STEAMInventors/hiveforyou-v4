"use client";

import { useEffect } from "react";

import { AppShell } from "@/components/app-header";
import { HiveLoader } from "@/components/ui/HiveLoader";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";

import { GALLERY_ASSISTANT_NAME, GALLERY_HIVE } from "../fixtures/board-messages";
import { GalleryFrame } from "./GalleryFrame";

export function GalleryLoader() {
  useEffect(() => {
    document.title = "Development gallery — loader";
  }, []);

  return (
    <GalleryFrame>
      <AppShell
        hiveWorkspace
        account={{
          initials: "PS",
          displayName: "Priya Shah",
          email: "priya@example.com",
          startingView: "clients",
        }}
      >
        <WorkspaceShell
          hive={GALLERY_HIVE}
          startingView="clients"
          counts={{
            toReviewCount: 3,
            documents: 12,
            reports: 2,
            teamNotes: 1,
            unreadMessages: 2,
          }}
          firm={{
            firm: {
              firmId: GALLERY_HIVE.firmId!,
              name: "Example firm",
              assistantName: GALLERY_ASSISTANT_NAME,
            },
            members: [],
            pendingInvitations: [],
          }}
          currentUserId="d0000000-0000-4000-8000-000000000002"
          assigneeLabel="Priya Shah"
          assigneeTitle="Onboarding associate"
          assistantName={GALLERY_ASSISTANT_NAME}
          studyRevision={{ revisionNumber: 2, acceptedAt: "2026-10-20T00:00:00.000Z" }}
          summaryLoaded
          initialAssistant={{
            ok: true,
            page: { messages: [], participantRoleLabels: [], participantCount: 0, viewerLastReadAt: null, nextCursor: null },
          }}
        >
          <HiveLoader label="Opening your hive…" />
        </WorkspaceShell>
      </AppShell>
    </GalleryFrame>
  );
}
