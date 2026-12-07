import { StudyView } from "@/components/study/StudyView";
import { TabEmptyState } from "@/components/tab-empty-state";
import { SectionAskButton } from "@/components/hives/AskDrawer";
import { HiveSectionTitle } from "@/components/workspace/HiveSectionTitle";
import { WorkspaceLoadError } from "@/components/workspace/WorkspaceLoadError";
import { documentPageCounts, loadHiveOverview, workspaceStudyView } from "@/server/hives/hive-summary";
import { requireAuthenticatedUser } from "@/server/supabase/server-client";

/** The accepted study for a personal Hive. Firm hives keep this content on Home. */
export async function PersonalFindingsStudy({ hiveId }: { hiveId: string }) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return null;
  const correlationId = crypto.randomUUID();
  let overview;
  try {
    overview = await loadHiveOverview(auth.client, { hiveId, correlationId });
  } catch {
    return (
      <>
        <HiveSectionTitle section="findings" action={<SectionAskButton />} />
        <WorkspaceLoadError
          message="We couldn't load the study for this hive."
          correlationId={correlationId}
          retryable
        />
      </>
    );
  }
  const revision = overview.preparation.studyRevision;
  if (!revision) {
    return (
      <>
        <HiveSectionTitle section="findings" action={<SectionAskButton />} />
        <TabEmptyState kind="findings" audience="parent" hiveId={hiveId} testId="personal-study-empty" />
      </>
    );
  }
  const workspace = workspaceStudyView(overview);
  return (
    <>
    <HiveSectionTitle section="findings" action={<SectionAskButton />} />
    <StudyView
      hiveId={hiveId}
      revisionFormat={revision.format}
      view={workspace.view}
      sources={workspace.sources}
      revisionNumber={revision.revisionNumber}
      coverageGaps={revision.coverageGaps}
      documentPages={documentPageCounts(overview.preparation)}
    />
    </>
  );
}
