import { StudyTabPanel } from "@/components/study/StudyTabPanel";
import { TabEmptyState } from "@/components/tab-empty-state";
import { SectionAskButton } from "@/components/hives/AskDrawer";
import { HiveSectionTitle } from "@/components/workspace/HiveSectionTitle";
import { WorkspaceLoadError } from "@/components/workspace/WorkspaceLoadError";
import { documentPageCounts, loadHiveOverview, workspaceStudyView } from "@/server/hives/hive-summary";
import { loadOwnedHiveOrNotFound } from "@/server/hives/load-owned-hive";
import { canonicalStudyPackRef, loadStudyRebuildAssessmentFrom } from "@/server/study-preparation/study-rebuild-reasons";
import { requireAuthenticatedUser } from "@/server/supabase/server-client";

type StudyPageProps = {
  params: Promise<{ hiveId: string }>;
  /** Older links may carry a query. It stays on this page. */
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function StudyPage({ params, searchParams }: StudyPageProps) {
  const { hiveId } = await params;
  if (searchParams) await searchParams;
  const hive = await loadOwnedHiveOrNotFound(hiveId, `/hives/${hiveId}/study`);
  const audience = hive.firmId == null || hive.membershipRole === "client" ? "parent" : "pro";
  return <HiveStudyPage hiveId={hive.id} viewerIsOwner={hive.membershipRole === "owner"} audience={audience} />;
}

async function HiveStudyPage({
  hiveId,
  viewerIsOwner,
  audience,
}: {
  hiveId: string;
  viewerIsOwner: boolean;
  audience: "parent" | "pro";
}) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return null;
  const correlationId = crypto.randomUUID();
  let overview;
  try {
    overview = await loadHiveOverview(auth.client, { hiveId, correlationId });
  } catch {
    return (
      <>
        <HiveSectionTitle section="study" action={<SectionAskButton />} />
        <WorkspaceLoadError
          message="We couldn't load the study for this hive."
          correlationId={correlationId}
          retryable
        />
      </>
    );
  }
  const revision = overview.preparation.studyRevision;
  const workspace = workspaceStudyView(overview);
  const rebuild = await loadStudyRebuildAssessmentFrom(
    auth.client,
    hiveId,
    canonicalStudyPackRef(overview.canonicalStudy),
  );
  if (!revision || !workspace.view) {
    return (
      <>
        <HiveSectionTitle section="study" action={<SectionAskButton />} />
        <TabEmptyState kind="findings" audience={audience} hiveId={hiveId} testId="study-page-empty" />
      </>
    );
  }
  return (
    <>
      <HiveSectionTitle section="study" action={<SectionAskButton />} />
      <StudyTabPanel
      hiveId={hiveId}
      revisionFormat={revision.format ?? "canonical-study-1"}
      view={workspace.view}
      sources={workspace.sources}
      revisionNumber={revision.revisionNumber}
      coverageGaps={revision.coverageGaps}
      documentPages={documentPageCounts(overview.preparation)}
      initialPreparation={overview.preparation}
      canonicalStudy={overview.canonicalStudy}
      referencedDocuments={overview.referencedDocuments}
      viewerIsOwner={viewerIsOwner}
      rebuildReasons={rebuild?.reasons ?? []}
      documentChangeCount={rebuild?.documentChangeCount ?? 0}
    />
    </>
  );
}
