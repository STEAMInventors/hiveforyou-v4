import { provisionalHiveName, runCreateHiveFlow, type CreateHiveFlowDeps } from "./create-hive-flow";
import type { SelectedSourceFile } from "./source-file-upload";

export type ResumeGuestHiveDeps = CreateHiveFlowDeps & {
  startAnalysis: (hiveId: string) => Promise<void>;
};

export type ResumeGuestHiveInput = {
  intentText: string;
  audience?: string;
  hiveRequestId: string;
  intentRequestId: string;
  files: SelectedSourceFile[];
  onFileUpdate: (key: string, patch: Partial<SelectedSourceFile>) => void;
};

export type ResumeGuestHiveResult =
  | { ok: true; hiveId: string; analysisStarted: boolean }
  | { ok: false; message: string };

/** Create the hive from a guest draft, upload, then start the analysis. No second Start click. */
export async function resumeGuestHive(
  deps: ResumeGuestHiveDeps,
  input: ResumeGuestHiveInput,
): Promise<ResumeGuestHiveResult> {
  const flow = await runCreateHiveFlow(deps, {
    progress: { hive: null, intentSaved: false },
    hiveName: provisionalHiveName(input.intentText),
    intentText: input.intentText,
    audience: input.audience?.trim() || "self",
    hiveRequestId: input.hiveRequestId,
    intentRequestId: input.intentRequestId,
    files: input.files,
    onProgress: () => undefined,
    onFileUpdate: input.onFileUpdate,
  });
  if (!flow.ok) return { ok: false, message: flow.failure.message };

  let analysisStarted = false;
  try {
    await deps.startAnalysis(flow.hive.id);
    analysisStarted = true;
  } catch {
    analysisStarted = false;
  }
  return { ok: true, hiveId: flow.hive.id, analysisStarted };
}
