import { AuditTrailPageView } from "@/components/audit/AuditTrailPageView";
import { buildAuditTrailEntries, isValidUuid, valuesToSourceRefs } from "@hiveforyou/contracts";
import { monD } from "@/lib/people-activity";
import { parsePeopleList } from "@/lib/people-list";
import { hiveAuditPath } from "@/lib/hive-routes";
import { loadPersonActivity, viewerSeesTeamNotes } from "@/server/hives/load-person-activity";
import { requestCorrelationId } from "@/server/auth/action-support";
import { loadFirm } from "@/server/firm/load-firm";
import { loadHiveBoardResilient } from "@/server/hives/hive-board-loader";
import { documentPageCounts, hiveWorkspaceDocuments, workspaceStudyView } from "@/server/hives/hive-summary";
import { loadStudyRevisionHistory } from "@/server/hives/load-study-revision-history";
import { loadOwnedHiveOrNotFound } from "@/server/hives/load-owned-hive";
import { loadPackById } from "@/server/pipeline/pack-loader";
import { requireAuthenticatedUser } from "@/server/supabase/server-client";

export default async function AuditPage({
  params,
  searchParams,
}: {
  params: Promise<{ hiveId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { hiveId } = await params;
  const search = searchParams ? await searchParams : {};
  const actorRaw = Array.isArray(search.actor) ? search.actor[0] : search.actor;
  const actorId = actorRaw?.trim().toLowerCase() ?? "";
  const hive = await loadOwnedHiveOrNotFound(hiveId, `/hives/${hiveId}/audit`);
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return null;
  const correlationId = await requestCorrelationId();
  const loaded = await loadHiveBoardResilient(auth.client, { hive, correlationId, userId: auth.userId });
  const firm = await loadFirm(auth.client);
  const assistantName = firm?.firm?.assistantName?.trim() || "HiveForYou";
  const { overview } = loaded;
  const workspaceView = workspaceStudyView(overview);
  const pack =
    overview.canonicalStudy?.packRef != null
      ? loadPackById(overview.canonicalStudy.packRef.id, overview.canonicalStudy.packRef.version)
      : null;

  const firstPageChips =
    workspaceView.view && workspaceView.sources
      ? (overview.canonicalStudy?.documents ?? [])
          .slice(0, 8)
          .flatMap((doc) =>
            valuesToSourceRefs(
              [
                {
                  factId: `page-${doc.sourceDocumentId}`,
                  valueAsWritten: doc.typeInPlainWords,
                  sourceRef: { sourceDocumentId: doc.sourceDocumentId, pageNumber: 1, quote: "" },
                },
              ],
              workspaceView.sources,
            ),
          )
      : [];

  const totalPages = Object.values(documentPageCounts(overview.preparation)).reduce((sum, value) => sum + value, 0);
  const readPages = Object.values(documentPageCounts(overview.preparation)).reduce((sum, value) => sum + value, 0);

  const entries =
    workspaceView.view && overview.canonicalStudy
      ? buildAuditTrailEntries({
          view: workspaceView.view,
          sources: workspaceView.sources!,
          canonicalStudy: overview.canonicalStudy,
          pack,
          documentTotal:
            overview.preparation.eligibility.documents.length + overview.preparation.eligibility.excluded.length,
          pagesRead: overview.preparation.eligibility.documents.length > 0 ? readPages : 0,
          pagesTotal: totalPages || overview.preparation.eligibility.documents.length,
          unreadableLabels: overview.preparation.eligibility.excluded
            .filter((item) => item.reason === "UNREADABLE" || item.reason === "READ_FAILED")
            .map((item) => `${item.fileName} · p.unreadable`),
          duplicatePairs: [],
          documentFirstPageChips: firstPageChips,
        })
      : [];

  const revisions = await loadStudyRevisionHistory(auth.client, hive.id);

  let actorFilter: { name: string; clearHref: string } | null = null;
  let personRows: { at: string; atLabel: string; actor: string; text: string }[] | null = null;
  if (isValidUuid(actorId)) {
    const includeTeamNotes = viewerSeesTeamNotes(hive.membershipRole, hive);
    const events = await loadPersonActivity(auth.client, hive.id, actorId, 50, { includeTeamNotes });
    const { data } = await auth.client.rpc("list_hive_people", { p_hive_id: hive.id });
    const match = parsePeopleList(data).people.find((person) => person.userId.toLowerCase() === actorId);
    const name = match?.displayName?.trim() || "This person";
    actorFilter = { name, clearHref: hiveAuditPath(hive.id) };
    personRows = events.map((event) => ({
      at: event.at,
      atLabel: monD(event.at) ?? "",
      actor: name,
      text: event.emphasis ? `${event.text} ${event.emphasis}` : event.text,
    }));
  }

  return (
    <>
      <p className="m-0 mb-6 text-meta text-ink-3">
        How HiveForYou reached its findings: each check, its method and result.
      </p>
      <AuditTrailPageView
        hiveId={hive.id}
        entries={entries}
        revisions={revisions}
        board={loaded.board}
        assistantName={assistantName}
        view={workspaceView.view}
        sources={workspaceView.sources}
        canonicalStudy={overview.canonicalStudy}
        workspaceDocuments={hiveWorkspaceDocuments(overview.preparation)}
        studyDocumentRows={workspaceView.view?.blocks.find((block) => block.name === "documents")?.rows}
        documentPages={documentPageCounts(overview.preparation)}
        sourcesDocuments={workspaceView.sources?.documents}
        actorFilter={actorFilter}
        personActivity={personRows}
      />
    </>
  );
}