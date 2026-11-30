import { redirect } from "next/navigation";

import { SignInFlow } from "@/components/auth/SignInFlow";
import { authLinkErrorMessage } from "@/server/auth/messages";
import { isNextNavigationError, safeNextPath } from "@/server/auth/redirects";
import { ensureSelfProfile } from "@/lib/auth/ensure-self-profile";
import { fetchMyProfile } from "@/lib/auth/profile";
import { isPlausibleEmail, normalizeEmail } from "@/lib/auth/validation";
import { createServerSupabaseClient } from "@/lib/supabase/server";

type PageProps = {
  searchParams: Promise<{
    next?: string;
    start?: string;
    new?: string;
    error?: string;
    email?: string;
    prefill?: string;
    provider?: string;
  }>;
};

export default async function SignInPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const next = safeNextPath(params.next, "/hives");
  const startClients = params.start === "clients";
  const createAccount = params.new === "1";
  const linkError = authLinkErrorMessage(params.error, params.provider);

  try {
    const supabase = await createServerSupabaseClient();
    const { data: userData } = await supabase.auth.getUser();
    if (userData.user) {
      const { profile } = await fetchMyProfile(supabase);
      if (startClients && profile?.startingView !== "clients") {
        redirect(`/setup?next=${encodeURIComponent(next)}`);
      }
      if (!profile && !startClients) {
        await ensureSelfProfile(supabase);
      }
      redirect(next);
    }
  } catch (error) {
    if (isNextNavigationError(error)) {
      throw error;
    }
    // Misconfigured local env — still render sign-in UI.
  }

  const inviteEmail =
    typeof params.email === "string" && params.email.includes("@")
      ? params.email.trim().toLowerCase()
      : undefined;

  // `prefill` suggests an address (front page) and stays editable; an invitation's `email` locks and wins.
  const suggested = typeof params.prefill === "string" ? normalizeEmail(params.prefill) : "";
  const prefillEmail = isPlausibleEmail(suggested) ? suggested : undefined;

  return (
    <SignInFlow
      nextPath={next}
      startClients={startClients}
      createAccount={createAccount}
      linkError={linkError}
      initialEmail={inviteEmail}
      lockEmail={Boolean(inviteEmail)}
      prefillEmail={prefillEmail}
    />
  );
}