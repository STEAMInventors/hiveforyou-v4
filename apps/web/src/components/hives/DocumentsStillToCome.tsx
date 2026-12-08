"use client";

import type { FindingsOpenItem, HiveBoardChecklistItem, SourceDocument, StudyViewSources } from "@hiveforyou/contracts";

import { requestComposerText } from "@/components/home/home-model";
import { Button } from "@/components/ui/Button";
import { useUiAudience } from "@/components/workspace/workspace-context";
import { useHiveChat } from "@/lib/hive-chat-context";
import { CHECKLIST_ANCHOR_ID } from "@/lib/hive-routes";

import { stillToComeCount } from "./documents-page-model";

type DocumentsStillToComeProps = {
  hiveId: string;
  checklist: readonly HiveBoardChecklistItem[];
  openItems: readonly FindingsOpenItem[];
  sources: StudyViewSources | null;
  documents: readonly SourceDocument[];
  acceptedStudyRevisionId: string | null;
  onDocumentsChange: (documents: SourceDocument[]) => void;
  onAddFiles: () => void;
  clientFirstName?: string | null;
};

export function DocumentsStillToCome({ checklist, clientFirstName = null }: DocumentsStillToComeProps) {
  const audience = useUiAudience();
  const chat = useHiveChat();
  const waiting = checklist.filter((item) => item.status === "not_in");
  const count = stillToComeCount(checklist);
  if (count === 0) return null;
  const line = waiting.map((item) => item.title.trim()).filter(Boolean).join(" · ");
  const who = clientFirstName?.trim() || null;

  return (
    <div
      id={CHECKLIST_ANCHOR_ID}
      data-testid="documents-still-to-come"
      className="scroll-mt-4 rounded-[12px] border border-dashed border-line-strong px-4 py-4"
    >
      <p className="m-0 text-[15px] font-semibold text-ink">
        Still to come: {count} {count === 1 ? "record" : "records"}
      </p>
      {line ? <p className="m-0 mt-1 text-[15px] text-ink-2">{line}</p> : null}
      {audience === "pro" ? (
        <Button
          variant="secondary"
          className="mt-3"
          data-testid="documents-remind"
          onClick={() => chat?.openMessages({ prefill: requestComposerText(waiting.map((item) => item.title)) })}
        >
          {who ? `Remind ${who}` : "Remind"}
        </Button>
      ) : null}
    </div>
  );
}
