import { normalizeInvitationLookup } from "@hiveforyou/contracts";
import { redirect } from "next/navigation";

import { InviteAcceptPanel } from "@/components/invitations/InviteAcceptPanel";
import { usedInviteOpensHive } from "./used-invite";
import { hashInviteToken } from "@/server/hives/invite-token";
import { acceptHiveInvitation, InvitationJoinFailed, invitationLandingPath } from "@/server/hives/accept-hive-invitation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { requireAuthenticatedUser } from "@/server/supabase/server-client";

type PageProps = {
  params: Promise<{ token: string }>;
};

export default async function InvitePage({ params }: PageProps) {
  const { token } = await params;
  const trimmed = token?.trim() ?? "";
  if (trimmed.length !== 64) {
    return <InviteAcceptPanel mode="invalid" />;
  }

  const supabase = await createServerSupabaseClient();
  const { data: lookupRaw } = await supabase.rpc("lookup_invitation", {
    p_token_hash: hashInviteToken(trimmed),
  });
  const lookup = normalizeInvitationLookup(lookupRaw);
  if (!lookup || !lookup.email || !lookup.role || !lookup.hiveId) {
    const mode =
      lookup?.status === "used"
        ? "used"
        : lookup?.status === "revoked"
          ? "revoked"
          : lookup?.status === "expired"
            ? "expired"
            : "invalid";
    return <InviteAcceptPanel mode={mode} invitedEmail={lookup?.email} />;
  }

  const auth = await requireAuthenticatedUser();
  if (!auth.ok) {
    if (lookup.status !== "valid") {
      return <InviteAcceptPanel mode={lookup.status === "used" ? "used" : "invalid"} />;
    }
    redirect(`/sign-in?next=${encodeURIComponent(`/invite/${trimmed}`)}&email=${encodeURIComponent(lookup.email)}`);
  }

  if (lookup.status === "used") {
    if (usedInviteOpensHive(lookup)) {
      redirect(invitationLandingPath(lookup.role, lookup.hiveId));
    }
    return <InviteAcceptPanel mode="used" />;
  }

  if (lookup.status !== "valid") {
    return <InviteAcceptPanel mode="invalid" />;
  }

  const { data: userData } = await auth.client.auth.getUser();
  const sessionEmail = userData.user?.email?.trim().toLowerCase() ?? "";
  if (sessionEmail && sessionEmail !== lookup.email) {
    return (
      <InviteAcceptPanel
        mode="wrong_email"
        invitedEmail={lookup.email}
        sessionEmail={sessionEmail}
        token={trimmed}
        lookup={lookup}
      />
    );
  }

  let accepted: Awaited<ReturnType<typeof acceptHiveInvitation>>;
  try {
    accepted = await acceptHiveInvitation(auth.client, trimmed);
  } catch (error) {
    if (error instanceof InvitationJoinFailed) {
      return <InviteAcceptPanel mode="join_failed" />;
    }
    return <InviteAcceptPanel mode="invalid" />;
  }
  redirect(invitationLandingPath(accepted.role, accepted.hiveId));
}
