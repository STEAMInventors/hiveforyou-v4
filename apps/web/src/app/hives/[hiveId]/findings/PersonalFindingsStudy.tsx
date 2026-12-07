import Link from "next/link";

import { formatStudyRevisionProvenance, readStudyRevisionIdentity } from "@hiveforyou/contracts";

import { StudyView } from "@/components/study/StudyView";
import { SectionHead } from "@/components/workspace/SectionHead";
import { WorkspaceLoadError } from "@/components/workspace/WorkspaceLoadError";
import { HIVE_SECTION_LABELS, hiveDocumentsPath } from "@/lib/hive-routes";
import { documentPageCounts, loadHiveOverview, workspaceStudyView } from "@/server/hives/hive-summary";
import { requireAuthenticatedUser } from "@/server/supabase/server-client";
import { loadApprovedDomainPacks } from "@/server/workflow/domain-pack-selection";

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
        <SectionHead title={HIVE_SECTION_LABELS.findings} />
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
        <SectionHead title={HIVE_SECTION_LABELS.findings} />
        <section className="flex w-full max-w-prose flex-col gap-3" data-testid="personal-study-empty">
          <p className="m-0 text-[15px] leading-[1.55] text-ink-2">Your study builds once documents are read.</p>
          <Link href={hiveDocumentsPath(hiveId)} className="text-[15px] font-semibold text-blue-deep">
            Go to Documents
          </Link>
        </section>
      </>
    );
  }
  const workspace = workspaceStudyView(overview);
  let knownInvestigationPack: { packId: string; version: string; compiledDigest: string } | null = null;
  try {
    const loaded = loadApprovedDomainPacks();
    const digest = (overview.canonicalStudy?.questionOrder ?? []).find((item) => item.startsWith("pack-digest:"))?.slice("pack-digest:".length);
    const match = digest ? loaded.packs.find((pack) => pack.compiledDigest === digest) : undefined;
    knownInvestigationPack = match
      ? {
          packId: match.source.identity.packId,
          version: match.source.identity.version,
          compiledDigest: match.compiledDigest,
        }
      : null;
  } catch {
    knownInvestigationPack = null;
  }
  const identityLine = formatStudyRevisionProvenance(
    readStudyRevisionIdentity({ revision, study: overview.canonicalStudy, knownInvestigationPack }),
    revision.revisionNumber,
  );
  return (
    <>
    <SectionHead title={HIVE_SECTION_LABELS.findings} />
    <StudyView
      hiveId={hiveId}
      revisionFormat={revision.format}
      view={workspace.view}
      sources={workspace.sources}
      revisionNumber={revision.revisionNumber}
      coverageGaps={revision.coverageGaps}
      documentPages={documentPageCounts(overview.preparation)}
      identityLine={identityLine}
    />
    </>
  );
}
