import type { Hive } from "@hiveforyou/contracts";
import { redirect } from "next/navigation";

import { ArrivalBanner } from "@/components/invitations/ArrivalBanner";
import { MyHivesPanel } from "@/components/hives/MyHivesPanel";
import { ResumeGuestDraft } from "@/components/hives/ResumeGuestDraft";
import { ensureSelfProfile } from "@/lib/auth/ensure-self-profile";
import { fetchMyProfile, type UserProfile } from "@/lib/auth/profile";
import { CREATE_HIVE_PARAM, hiveHomePath } from "@/lib/hive-routes";
import { isHiveDeletionPending } from "@/lib/hives/hive-deletion-state";
import { requestCorrelationId } from "@/server/auth/action-support";
import { landingPathForPracticeAreas } from "@/server/examples/catalog-examples";
import { loadFirm } from "@/server/firm/load-firm";
import { listHivesViaEdge } from "@/server/hives/hive-edge-gateway";
import { loadArrivalBanner } from "@/server/hives/load-arrival-banner";
import { type HiveSummary, loadHiveOverview } from "@/server/hives/hive-summary";
import { requireAuthenticatedUser } from "@/server/supabase/server-client";

type MyHivesPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function MyHivesPage({ searchParams }: MyHivesPageProps) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) {
    redirect("/sign-in?next=%2Fhives");
  }

  const loaded = await fetchMyProfile(auth.client);
  if (loaded.error) {
    redirect("/sign-in?next=%2Fhives");
  }
  let profile: UserProfile | null = loaded.profile;
  if (!profile) {
    const created = await ensureSelfProfile(auth.client);
    if (created.status === "failed") redirect("/sign-in?next=%2Fhives");
    const again = await fetchMyProfile(auth.client);
    profile = again.profile;
    if (!profile) redirect("/sign-in?next=%2Fhives");
  }

  const params = await searchParams;
  const welcome = typeof params.welcome === "string" ? params.welcome : "";
  const queue = typeof params.queue === "string" ? params.queue : "";
  const keepList = welcome === "joined" || queue === "unassigned";
  if (params[CREATE_HIVE_PARAM] === "1") {
    return <ResumeGuestDraft />;
  }
  const correlationId = await requestCorrelationId();
  let hives: Hive[] = [];
  let initialError: { message: string; correlationId: string } | null = null;

  try {
    const result = await listHivesViaEdge(auth.client, correlationId);
    hives = result.hives;
  } catch (error) {
    initialError = {
      message:
        error && typeof error === "object" && "safeMessage" in error
          ? String((error as { safeMessage: string }).safeMessage)
          : "Could not load your hives.",
      correlationId,
    };
  }

  const summaries: Record<string, HiveSummary> = Object.fromEntries(
    (
      await Promise.all(
        hives
          .filter((hive) => !isHiveDeletionPending(hive))
          .map((hive) =>
            loadHiveOverview(auth.client, { hiveId: hive.id, correlationId })
              .then((overview) => [hive.id, overview.summary] as const)
              .catch(() => null),
          ),
      )
    ).filter((entry): entry is readonly [string, HiveSummary] => entry !== null),
  );

  const firm = profile.startingView === "clients" ? await loadFirm(auth.client) : null;
  const live = hives.filter((hive) => !isHiveDeletionPending(hive));
  if (profile.startingView === "clients" && live.length === 0 && !initialError && !keepList) {
    redirect(landingPathForPracticeAreas(firm?.firm?.practiceAreas ?? []));
  }

  // One person, one own hive, no firm: the list adds nothing, so open the hive. `?all=1` shows the list.
  const onlyHive = hives.length === 1 ? hives[0] : null;
  if (
    onlyHive &&
    !initialError &&
    !firm?.firm &&
    onlyHive.kind === "own" &&
    !isHiveDeletionPending(onlyHive) &&
    params.all !== "1" &&
    !keepList
  ) {
    redirect(hiveHomePath(onlyHive.id));
  }

  const banner = await loadArrivalBanner(auth.client, welcome, null);
  return (
    <>
    <ArrivalBanner facts={banner} />
    <MyHivesPanel
      initialHives={hives}
      initialError={initialError}
      summaries={summaries}
      openCreateOnLoad={params[CREATE_HIVE_PARAM] === "1"}
      startingView={profile.startingView}
      showFirmRail={(firm?.members.filter((member) => member.joined).length ?? 0) > 1}
      viewerUserId={auth.userId}
      firmName={firm?.firm?.name?.trim() ?? null}
      personLine={profile.displayName?.trim().split(/\s+/)[0] ?? null}
    />
    </>
  );
}