"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { HiveMarkGraphic } from "@/components/HiveMarkGraphic";
import { createHive } from "@/lib/hives-client";
import { hiveHomePath, MY_HIVES_PATH } from "@/lib/hive-routes";
import { OPENING_COOKIE } from "@/lib/auth/opening-hive";
import { clearGuestDraft, loadGuestDraft } from "@/lib/guest-draft";
import { createIntentRequest } from "@/lib/source-documents-client";
import { startStudyPreparation } from "@/lib/study-preparation-client";

import { resumeGuestHive } from "./resume-guest-hive";
import { toSelectedSourceFiles, uploadSelectedSourceFiles, type SelectedSourceFile } from "./source-file-upload";

/** After sign-in, turn the saved draft into a hive and open its board. */
export function ResumeGuestDraft() {
  const router = useRouter();
  const [message, setMessage] = useState("Opening your hive…");
  const [files, setFiles] = useState<SelectedSourceFile[]>([]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const draft = await loadGuestDraft();
      if (!draft || !draft.intentText.trim()) {
        router.replace(MY_HIVES_PATH);
        return;
      }
      const selected = toSelectedSourceFiles(draft.files);
      if (!cancelled) setFiles(selected);
      if (!cancelled) setMessage(selected.length > 0 ? "Uploading your documents…" : "Starting your hive…");
      const result = await resumeGuestHive(
        {
          createHive,
          createIntentRequest,
          uploadFiles: uploadSelectedSourceFiles,
          startAnalysis: async (hiveId) => {
            await startStudyPreparation(hiveId, { clientRequestId: crypto.randomUUID() });
          },
        },
        {
          intentText: draft.intentText,
          audience: draft.audience,
          hiveRequestId: crypto.randomUUID(),
          intentRequestId: crypto.randomUUID(),
          files: selected,
          onFileUpdate: (key, patch) => {
            if (cancelled) return;
            setFiles((current) => current.map((file) => (file.key === key ? { ...file, ...patch } : file)));
          },
        },
      );
      if (cancelled) return;
      if (!result.ok) {
        setMessage(result.message);
        return;
      }
      try {
        await clearGuestDraft();
      } catch {
        // The hive exists. A leftover draft can be ignored.
      }
      document.cookie = `${OPENING_COOKIE}=1; path=/; max-age=120`;
      router.push(hiveHomePath(result.hiveId));
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <div className="mx-auto flex min-h-[50vh] w-full max-w-[560px] flex-col items-center gap-4 px-5 py-16 text-center" role="status">
      <HiveMarkGraphic animate heightPx={40} />
      <p className="m-0 font-brand text-[20px] font-semibold text-ink">{message}</p>
      {files.length > 0 ? (
        <ul className="m-0 flex w-full list-none flex-col gap-2 p-0 text-left text-[14px] text-ink-2">
          {files.map((file) => (
            <li key={file.key} className="flex items-center justify-between gap-3">
              <span className="truncate">{file.file.name}</span>
              <span>{file.state === "registered" ? "Uploaded" : file.state === "failed" ? "Failed" : "Uploading"}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
