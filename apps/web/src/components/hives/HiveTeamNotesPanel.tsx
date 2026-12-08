"use client";

import type { Hive } from "@hiveforyou/contracts";
import { useState } from "react";

import { Composer } from "@/components/ui/Composer";
import { TabEmptyState } from "@/components/tab-empty-state";
import { HiveSectionTitle } from "@/components/workspace/HiveSectionTitle";
import { useWorkspaceAction } from "@/components/workspace/useWorkspaceAction";
import type { FirmTeamNote } from "@/server/firm/load-firm-board";

const noteTime = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function formatNoteTime(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  return noteTime.format(new Date(parsed));
}

export function HiveTeamNotesPanel({
  hive,
  notes,
}: {
  hive: Hive;
  firmName: string;
  clientName: string;
  notes: readonly FirmTeamNote[];
}) {
  const path = `/hives/${hive.id}/notes`;
  const action = useWorkspaceAction(path);
  const [draft, setDraft] = useState("");
  const ordered = [...notes].sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));

  async function save() {
    const body = draft.trim();
    if (!body || action.pending) return;
    const result = await action.run({
      url: `/api/v1/hives/${hive.id}/team-notes`,
      body: { body, itemRef: null },
      failureMessage: "Could not save the note.",
    });
    if (result) setDraft("");
  }

  const composer = (
    <div className="flex flex-col gap-2">
        {action.inlineError ? (
          <p role="alert" className="m-0 text-meta text-coral-deep">
            {action.inlineError.message}
            {action.inlineError.reference ? ` Reference ${action.inlineError.reference}.` : ""}
            {action.inlineError.retryable ? (
              <button
                type="button"
                className="ml-1 border-0 bg-transparent p-0 font-semibold text-blue-deep"
                onClick={() =>
                  void action.retrySameKey({
                    url: `/api/v1/hives/${hive.id}/team-notes`,
                    body: { body: draft.trim(), itemRef: null },
                    failureMessage: "Could not save the note.",
                  })
                }
              >
                Try again
              </button>
            ) : null}
          </p>
        ) : null}
        <Composer
          textareaId="team-note-input"
          textareaLabel="Team note"
          hint="Staff only"
          lock
          primaryLabel={action.pending ? "Adding…" : "Add note"}
          onPrimary={() => void save()}
          primaryDisabled={action.pending || !draft.trim()}
          textareaProps={{
            value: draft,
            onChange: (event) => setDraft(event.target.value),
            rows: 4,
            placeholder: "Write a note only your team will see…",
          }}
        />
      </div>
  );

  return (
    <div className="flex w-full flex-col gap-6" data-testid="team-notes-panel">
      <HiveSectionTitle section="notes" meta="Notes here are seen only by your team." />
      {ordered.length > 0 ? composer : null}
      {ordered.length === 0 ? (
        <TabEmptyState kind="notes" testId="team-notes-list" />
      ) : (
        <ul className="m-0 flex list-none flex-col gap-0 p-0" data-testid="team-notes-list">
          {ordered.map((note) => (
            <li key={note.teamNoteId} className="border-b border-line py-4 first:pt-0">
              <p className="m-0 text-meta text-ink-3">
                <span className="font-semibold text-ink">{note.authorDisplayName ?? "Team member"}</span>
                {" · "}
                {formatNoteTime(note.createdAt)}
              </p>
              <p className="m-0 mt-1.5 max-w-col-read text-body text-ink">{note.body}</p>
            </li>
          ))}
        </ul>
      )}
      {ordered.length === 0 ? composer : null}
    </div>
  );
}