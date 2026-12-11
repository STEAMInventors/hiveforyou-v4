import {
  buildFindingsOpenItems,
  buildFindingsTopics,
} from "@hiveforyou/contracts";

import { ArrivalBanner } from "@/components/invitations/ArrivalBanner";
import { DocumentsPanel } from "@/components/hives/DocumentsPanel";
import { personFirstName } from "@/lib/hives/firm-board";
import { StudyDependentAlerts } from "@/components/hives/StudyDependentAlerts";
import { studyDocumentMeta } from "@/components/study/study-summary";
import { loadHiveBoard } from "@/server/hives/hive-board-loader";
import { type HiveOverview, loadHiveOverview } from "@/server/hives/hive-summary";
import { createLiveHiveVaultUploadAdapterDeps } from "@/server/source-documents/hive-vault-upload-adapter";
import { listHiveSourceDocumentsWithV3Vault } from "@/server/source-documents/hive-vault-upload-adapter";
import { loadOwnedHiveOrNotFound } from "@/server/hives/load-owned-hive";
import { loadPackById } from "@/server/pipeline/pack-loader";
import { canonicalStudyPackRef, loadStudyRebuildAssessmentFrom } from "@/server/study-preparation/study-rebuild-reasons";
import { loadArrivalBanner } from "@/server/hives/load-arrival-banner";
import { requireAuthenticatedUser } from "@/server/supabase/server-client";

type DocumentsPageProps = {
  params: Promise<{ hiveId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function DocumentsPage({ params, searchParams }: DocumentsPageProps) {
  const { hiveId } = await params;
  const hive = await loadOwnedHiveOrNotFound(hiveId, `/hives/${hiveId}/documents`);

  let initialDocuments: Awaited<
    ReturnType<typeof listHiveSourceDocumentsWithV3Vault>
  >["sourceDocuments"] = [];
  let initialError: { message: string; correlationId: string | null } | null = null;
  let overview: HiveOverview | null = null;
  let checklist: Awaited<ReturnType<typeof loadHiveBoard>>["board"]["checklist"] = [];

  const auth = await requireAuthenticatedUser();
  const query = await searchParams;
  const welcome = typeof query.welcome === "string" ? query.welcome : "";
  const banner = auth.ok ? await loadArrivalBanner(auth.client, welcome, hive.id) : null;
  if (auth.ok) {
    const correlationId = crypto.randomUUID();
    try {
      const deps = createLiveHiveVaultUploadAdapterDeps(auth.client, correlationId);
      const listed = await listHiveSourceDocumentsWithV3Vault(deps, {
        ownerUserId: auth.userId,
        hiveId: hive.id,
        correlationId,
      });
      initialDocuments = listed.sourceDocuments;
    } catch {
      initialError = {
        message: "Could not load your documents.",
        correlationId: null,
      };
    }

    try {
      const boardLoad = await loadHiveBoard(auth.client, { hive, correlationId, userId: auth.userId });
      overview = boardLoad.overview;
      checklist = boardLoad.board.checklist;
    } catch {
      overview = await loadHiveOverview(auth.client, { hiveId: hive.id, correlationId }).catch(() => null);
    }
  }

  const view = overview?.studyTab?.view ?? overview?.studyView?.view ?? null;
  const sources = overview?.studyTab?.sources ?? null;
  const canonicalStudy = overview?.canonicalStudy ?? null;
  const pack =
    canonicalStudy?.packRef != null
      ? loadPackById(canonicalStudy.packRef.id, canonicalStudy.packRef.version)
      : null;
  const openItems = view ? buildFindingsOpenItems(view, canonicalStudy) : [];
  const topics = view ? buildFindingsTopics({ view, canonicalStudy, pack, openItems }).topics : [];
  const rebuild =
    auth.ok && canonicalStudy
      ? await loadStudyRebuildAssessmentFrom(auth.client, hive.id, canonicalStudyPackRef(canonicalStudy))
      : null;

  return (
    <>
      <ArrivalBanner facts={banner} />
      <StudyDependentAlerts
        hiveId={hive.id}
        overview={overview}
        viewerIsClient={hive.membershipRole === "client"}
        staffDisplayName={hive.assigneeDisplayName?.trim() || null}
      />
      <DocumentsPanel
      hiveId={hive.id}
      initialDocuments={initialDocuments}
      initialError={initialError}
      documentMeta={
        overview?.studyTab?.view
          ? studyDocumentMeta(overview.studyTab.view)
          : overview?.studyView
            ? studyDocumentMeta(overview.studyView.view)
            : undefined
      }
      studyView={view}
      sources={sources}
      canonicalStudy={canonicalStudy}
      referencedDocuments={overview?.referencedDocuments ?? []}
      coverageGaps={overview?.preparation?.studyRevision?.coverageGaps ?? []}
      checklist={checklist}
      openItems={openItems}
      topics={topics}
      initialPreparation={overview?.preparation}
      showLegacyRebuild={hive.membershipRole !== "client"}
      viewerIsOwner={hive.isOwner === true}
      rebuildReasonLine={rebuild && rebuild.reasons.length > 0 ? rebuild.line : ""}
      clientFirstName={hive.kind === "client" ? personFirstName(hive.name) : null}
    />
    </>
  );
}