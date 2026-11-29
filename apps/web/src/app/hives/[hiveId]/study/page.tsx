import Link from "next/link";

import { StudyTabPanel } from "@/components/study/StudyTabPanel";
import { WorkspaceLoadError } from "@/components/workspace/WorkspaceLoadError";
import { hiveDocumentsPath } from "@/lib/hive-routes";
import { documentPageCounts, loadHiveOverview, workspaceStudyView } from "@/server/hives/hive-summary";
import { loadOwnedHiveOrNotFound } from "@/server/hives/load-owned-hive";
import { loadStudyRebuildAssessmentFrom } from "@/server/study-preparation/study-rebuild-reasons";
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
  return <HiveStudyPage hiveId={hive.id} viewerIsOwner={hive.membershipRole === "owner"} />;
}

async function HiveStudyPage({ hiveId, viewerIsOwner }: { hiveId: string; viewerIsOwner: boolean }) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return null;
  const correlationId = crypto.randomUUID();
  let overview;
  try {
    overview = await loadHiveOverview(auth.client, { hiveId, correlationId });
  } catch {
    return (
      <WorkspaceLoadError
        message="We couldn't load the study for this hive."
        correlationId={correlationId}
        retryable
      />
    );
  }
  const revision = overview.preparation.studyRevision;
  const workspace = workspaceStudyView(overview);
  const packVersion = overview.canonicalStudy?.packRef?.version;
  const rebuild = await loadStudyRebuildAssessmentFrom(
    auth.client,
    hiveId,
    packVersion == null ? null : String(packVersion),
  );
  if (!revision || !workspace.view) {
    return (
      <section className="mx-auto flex w-full max-w-prose flex-col gap-3" data-testid="study-page-empty">
        <p className="m-0 text-body text-ink-2">Your study builds once documents are read.</p>
        <Link href={hiveDocumentsPath(hiveId)} className="text-body font-semibold text-blue-deep">
          Go to Documents
        </Link>
      </section>
    );
  }
  return (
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
  );
}
