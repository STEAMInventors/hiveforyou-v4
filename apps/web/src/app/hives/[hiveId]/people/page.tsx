import { PeoplePageView } from "@/components/hives/PeopleAccess";
import { loadOwnedHiveOrNotFound } from "@/server/hives/load-owned-hive";
import { requireAuthenticatedUser } from "@/server/supabase/server-client";

export default async function PeoplePage({ params }: { params: Promise<{ hiveId: string }> }) {
  const { hiveId } = await params;
  const hive = await loadOwnedHiveOrNotFound(hiveId, `/hives/${hiveId}/people`);
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return null;
  return <PeoplePageView hive={hive} currentUserId={auth.userId} />;
}
