import { redirect } from "next/navigation";

import { ProfessionalSetupForm } from "@/components/auth/ProfessionalSetupForm";
import { suggestedFirstNameFromEmail } from "@/lib/hives/suggested-first-name";
import { fetchMyProfile } from "@/lib/auth/profile";
import { readCatalogExamples, landingPathForPracticeAreas } from "@/server/examples/catalog-examples";
import { loadFirm } from "@/server/firm/load-firm";
import { loadPracticeAreaSetupOptions } from "@/server/firm/practice-area-options";
import { createServerSupabaseClient, requireAuthenticatedUser } from "@/server/supabase/server-client";

export default async function SetupPage() {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) {
    redirect(`/sign-in?start=clients&next=${encodeURIComponent("/setup")}`);
  }

  const firm = await loadFirm(auth.client);
  if (firm?.firm) {
    redirect(landingPathForPracticeAreas(firm.firm.practiceAreas ?? []));
  }

  const { profile } = await fetchMyProfile(auth.client);
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email ?? "";
  const meta = data.user?.user_metadata as Record<string, unknown> | undefined;
  const providerName =
    typeof meta?.full_name === "string" && meta.full_name.trim()
      ? meta.full_name.trim()
      : typeof meta?.name === "string" && meta.name.trim()
        ? meta.name.trim()
        : "";
  const defaultName = profile?.displayName?.trim() || providerName || suggestedFirstNameFromEmail(email);

  const options = loadPracticeAreaSetupOptions();

  return (
    <ProfessionalSetupForm defaultName={defaultName} practiceAreaOptions={options} editions={readCatalogExamples()} />
  );
}
