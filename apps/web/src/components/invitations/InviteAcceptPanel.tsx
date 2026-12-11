import type { InvitationLookup } from "@hiveforyou/contracts";
import Link from "next/link";

import { PRIMARY_BUTTON_CLASS, QUIET_LINK_CLASS } from "@/components/button-classes";
import { signOutAction } from "@/server/auth/auth-actions";

type InviteAcceptPanelProps =
  | {
      mode: "invalid" | "used" | "revoked" | "expired" | "join_failed";
      invitedEmail?: string;
    }
  | {
      mode: "wrong_email";
      invitedEmail: string;
      sessionEmail: string;
      token: string;
      lookup: InvitationLookup;
    };

export function InviteAcceptPanel(props: InviteAcceptPanelProps) {
  if (props.mode === "wrong_email") {
    return (
      <div className="mx-auto flex max-w-[480px] flex-col gap-4 px-5 py-16 text-center" data-testid="invite-wrong-email">
        <h1 className="m-0 font-brand text-[28px] font-semibold text-ink">Wrong account</h1>
        <p className="m-0 text-body text-ink-2">
          This invitation is for <strong>{props.invitedEmail}</strong>. You are signed in as {props.sessionEmail}.
        </p>
        <form action={signOutAction} className="m-0">
          <button type="submit" className={PRIMARY_BUTTON_CLASS}>
            Sign out
          </button>
        </form>
      </div>
    );
  }

  const failed = props.mode === "join_failed";
  return (
    <div className="mx-auto flex max-w-[480px] flex-col gap-4 px-5 py-16 text-center" data-testid={`invite-${props.mode}`}>
      <h1 className="m-0 font-brand text-[28px] font-semibold text-ink">
        {failed ? "Joining the hive failed" : "This link cannot be used"}
      </h1>
      <p className="m-0 text-body text-ink-2">
        {failed
          ? "The invitation was saved, but joining the hive failed. Try again from Your hives."
          : "Ask the person who sent it to send you a new invitation."}
      </p>
      <Link href={failed ? "/hives" : "/"} className={QUIET_LINK_CLASS}>
        {failed ? "Your hives" : "Back to HiveForYou"}
      </Link>
    </div>
  );
}
