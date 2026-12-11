"use client";

import type { Hive } from "@hiveforyou/contracts";
import { useCallback, useEffect, useId, useState } from "react";

import { CallNameField } from "@/components/account/CallNameField";
import { PRIMARY_BUTTON_CLASS, QUIET_BUTTON_CLASS } from "@/components/button-classes";
import { Button } from "@/components/ui/Button";
import { isPersonalHiveShare, ShareHiveDialog } from "@/components/hives/ShareHiveDialog";
import { readBrowserNamePending } from "@/lib/auth/call-name";

type PersonRow = {
  userId?: string;
  role?: string;
  state?: string;
  displayName?: string | null;
  joined?: boolean;
  invitationId?: string;
  email?: string;
  note?: string | null;
  invitedName?: string | null;
  removeUserId?: string;
};

const INVITE_SEND_FAILED = "We couldn't send the invitation. Try again.";

type PeopleResponse = {
  people: PersonRow[];
  pendingInvitations: PersonRow[];
};

type HiveBoardPeopleProps = {
  hive: Hive;
  currentUserId: string | null;
  /** When set, invite and remove follow this flag instead of the hive card. */
  canInvite?: boolean;
  /** Used for the empty "You · …" line before the people list returns. */
  viewerRole?: "owner" | "professional" | "client";
  onRoster?: (data: unknown) => void;
  /** Hide the quiet invite button when the conversation empty state owns that action. */
  showInviteButton?: boolean;
  /** Opens the existing invitation dialog from the conversation empty state. */
  inviteOpen?: boolean;
  onInviteOpenChange?: (open: boolean) => void;
  /** Avatars and Invite replace the people list on the parent Overview. */
  appearance?: "list" | "avatars" | "dialog";
};

function personAvatarName(person: { displayName?: string | null; email?: string | null }): string {
  const display = person.displayName?.trim();
  if (display && display.toLowerCase() !== "you") return display;
  const email = person.email?.trim();
  if (email) return email.split("@")[0] ?? email;
  return "";
}

/** Header avatar initials. One word uses two letters; two words use the first and last. */
export function boardPersonInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0] ?? "";
  if (parts.length === 1) return first.slice(0, 2).toUpperCase();
  const last = parts[parts.length - 1] ?? "";
  return `${first.slice(0, 1)}${last.slice(0, 1)}`.toUpperCase();
}

function memberRoleLabel(role: string | undefined): string {
  const normalized = role?.trim().toLowerCase();
  if (normalized === "owner" || normalized === "client" || normalized === "professional") {
    return normalized;
  }
  return "member";
}

function avatarMembers(
  people: readonly PersonRow[],
  currentUserId: string | null,
): { key: string; name: string }[] {
  const viewerId = currentUserId?.toLowerCase() ?? "";
  const named = people
    .filter((person) => person.userId && person.joined !== false)
    .map((person) => ({
      key: person.userId ?? person.email ?? person.displayName ?? "member",
      name: personAvatarName(person),
      viewer: Boolean(viewerId) && person.userId?.toLowerCase() === viewerId,
    }))
    .filter((person) => person.name.trim() !== "");
  if (named.length < 2) return [];
  return [...named.filter((person) => !person.viewer), ...named.filter((person) => person.viewer)].map(
    ({ key, name }) => ({ key, name }),
  );
}

function personPrimaryName(person: PersonRow, currentUserId: string | null): string {
  if (person.userId && currentUserId && person.userId.toLowerCase() === currentUserId.toLowerCase()) {
    return "You";
  }
  const display = person.displayName?.trim();
  if (display) return display;
  const email = person.email?.trim();
  if (email) return email;
  return "Member";
}

export function HiveBoardPeople({
  hive,
  currentUserId,
  canInvite,
  viewerRole,
  onRoster,
  showInviteButton = true,
  inviteOpen = false,
  onInviteOpenChange,
  appearance = "list",
}: HiveBoardPeopleProps) {
  const [people, setPeople] = useState<PersonRow[]>([]);
  const [pending, setPending] = useState<PersonRow[]>([]);
  const [open, setOpenState] = useState(false);
  const setOpen = (next: boolean) => {
    setOpenState(next);
    onInviteOpenChange?.(next);
  };
  const dialogOpen = open || inviteOpen;
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [askName, setAskName] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<{ userId: string; label: string } | null>(null);
  const nameId = useId();
  const emailId = useId();
  const isOwner = canInvite ?? Boolean(hive.isOwner ?? hive.membershipRole === "owner");
  const personalShare = isPersonalHiveShare(hive);
  const inviteRole = hive.kind === "client" ? "client" : "professional";
  const inviteTitle = hive.kind === "client" ? "Invite your client" : "Share with a professional";

  const load = useCallback(async () => {
    const res = await fetch(`/api/v1/hives/${hive.id}/people`);
    if (!res.ok) return;
    const data = (await res.json()) as PeopleResponse;
    setPeople(data.people ?? []);
    setPending(data.pendingInvitations ?? []);
    onRoster?.(data);
  }, [hive.id, onRoster]);

  useEffect(() => {
    void load();
  }, [load]);

  const readInviteError = async (res: Response): Promise<string> => {
    try {
      const body = (await res.json()) as { error?: { message?: unknown } };
      if (typeof body.error?.message === "string" && body.error.message.trim()) {
        return body.error.message;
      }
    } catch {
      // The response was not the public error JSON.
    }
    return INVITE_SEND_FAILED;
  };

  const inviterDisplayName = (): string => {
    const self = people.find(
      (person) =>
        person.userId &&
        currentUserId &&
        person.userId.toLowerCase() === currentUserId.toLowerCase(),
    );
    return self?.displayName?.trim() ?? "";
  };

  const sendInvite = async () => {
    if (readBrowserNamePending()) {
      setAskName(true);
      return;
    }
    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedName || !trimmedEmail.includes("@")) {
      setErr("Enter a name and an email address.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(`/api/v1/hives/${hive.id}/invitations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmedEmail,
          role: inviteRole,
          hiveName: hive.name,
          inviterName: trimmedName,
        }),
      });
      if (!res.ok) {
        setErr(await readInviteError(res));
        return;
      }
      setOpen(false);
      setName("");
      setEmail("");
      await load();
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (invitationId: string) => {
    await fetch(`/api/v1/hives/${hive.id}/invitations/${invitationId}/revoke`, { method: "POST" });
    await load();
  };

  const sendAgain = async (
    invitationId: string,
    invitedEmail: string,
    invitedRole: string | undefined,
    invitedNote?: string | null,
    invitedName?: string | null,
  ) => {
    const role =
      invitedRole === "client" || invitedRole === "professional" || invitedRole === "member" ? invitedRole : inviteRole;
    setBusy(true);
    setErr(null);
    try {
      const revoked = await fetch(`/api/v1/hives/${hive.id}/invitations/${invitationId}/revoke`, {
        method: "POST",
      });
      if (!revoked.ok) {
        setErr(INVITE_SEND_FAILED);
        return;
      }
      const res = await fetch(`/api/v1/hives/${hive.id}/invitations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: invitedEmail,
          role,
          hiveName: hive.name,
          inviterName: inviterDisplayName(),
          note: invitedNote ?? undefined,
          inviteeName: invitedName ?? undefined,
        }),
      });
      if (!res.ok) {
        setErr(await readInviteError(res));
        return;
      }
      await load();
    } finally {
      setBusy(false);
    }
  };

  const removeMember = async (userId: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/hives/${hive.id}/people/${userId}/remove`, { method: "POST" });
      if (!res.ok) {
        setErr("Could not remove this person.");
        return;
      }
      setRemoveTarget(null);
      await load();
    } finally {
      setBusy(false);
    }
  };

  type PeopleRow = {
    key: string;
    line: string;
    invitationId?: string;
    email?: string;
    role?: string;
    note?: string | null;
    invitedName?: string | null;
    removeUserId?: string;
    removeLabel: string;
    avatarName: string;
  };

  const viewerRoleLabel = memberRoleLabel(viewerRole ?? hive.membershipRole ?? (hive.isOwner ? "owner" : undefined));

  const rows: PeopleRow[] = [
    ...people.map((p) => {
      const name = personPrimaryName(p, currentUserId);
      const role = memberRoleLabel(p.role);
      const line =
        p.role === "professional" && p.state === "pending"
          ? `${name} · accepted the invite, not joined yet`
          : role === "professional"
            ? `${name} · professional · accepted`
            : `${name} · ${role}`;
      return {
        key: p.userId ?? p.email ?? "member",
        line,
        removeUserId: p.role !== "owner" && p.userId ? p.userId : undefined,
        removeLabel: name,
        avatarName: personAvatarName(p),
      };
    }),
    ...pending.map((p) => {
      const inviteEmail = p.email?.trim() || "";
      const inviteName = p.invitedName?.trim() || "";
      const inviteLabel = inviteName || inviteEmail || "Invited person";
      return {
        key: p.invitationId ?? (inviteEmail || inviteName || "pending"),
        line: `${inviteLabel} · invited, not joined yet`,
        invitationId: p.invitationId,
        email: inviteEmail ? inviteEmail.toLowerCase() : undefined,
        role: p.role,
        note: p.note,
        invitedName: inviteName || null,
        removeLabel: inviteLabel,
        avatarName: inviteName || (inviteEmail ? personAvatarName(p) : inviteLabel),
      };
    }),
  ];

  const memberAvatars = avatarMembers(people, currentUserId);
  const avatarShown = memberAvatars.slice(0, 4);
  const avatarExtra = memberAvatars.length > 4 ? memberAvatars.length - 4 : 0;

  const showChrome = appearance !== "dialog";
  const showAvatars = showChrome && appearance === "avatars" && avatarShown.length > 0;
  const showList = showChrome && appearance === "list";
  const showInvite = showChrome && isOwner && showInviteButton && appearance !== "avatars";
  const showAvatarInvite = showAvatars && isOwner && showInviteButton;

  if (!showAvatars && !showList && !showInvite && !showAvatarInvite && !dialogOpen && !removeTarget && !(showChrome && err)) {
    return null;
  }

  return (
    <div className={appearance === "avatars" ? "flex flex-wrap items-center gap-2" : showList ? "border-t border-line pt-4" : ""}>
      {showAvatars ? (
        <div className="flex items-center" data-testid="hive-people-avatars">
          {avatarShown.map((person, index) => (
            <span
              key={person.key}
              title={person.name}
              aria-label={person.name}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-line bg-paper text-[11px] font-semibold text-ink"
              style={{ marginLeft: index === 0 ? 0 : -6 }}
            >
              {boardPersonInitials(person.name)}
            </span>
          ))}
          {avatarExtra > 0 ? (
            <span className="ml-1.5 text-[13px] tabular-nums text-ink-3">+{avatarExtra}</span>
          ) : null}
        </div>
      ) : null}
      {showList ? (
        <>
      <p className="m-0 text-caption text-ink-2">People in this hive</p>
      <ul className="m-0 mt-2 flex list-none flex-col gap-2 p-0">
        {rows.length === 0 ? (
          <li className="text-body text-ink-2">{`You · ${viewerRoleLabel}`}</li>
        ) : (
          rows.map((row) => (
            <li key={row.key} className="flex items-center justify-between gap-2 text-body text-ink-2">
              <span className="text-body">{row.line}</span>
              {isOwner && row.invitationId ? (
                <span className="flex shrink-0 items-center gap-3">
                  {row.email ? (
                    <button
                      type="button"
                      className="min-h-11 text-small text-blue-deep underline"
                      disabled={busy}
                      onClick={() => void sendAgain(row.invitationId!, row.email!, row.role, row.note, row.invitedName)}
                    >
                      Send again
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="min-h-11 text-small text-blue-deep underline"
                    disabled={busy}
                    onClick={() => void revoke(row.invitationId!)}
                  >
                    Revoke
                  </button>
                </span>
              ) : isOwner && row.removeUserId ? (
                <button
                  type="button"
                  className="min-h-11 text-small text-coral-deep underline"
                  onClick={() => setRemoveTarget({ userId: row.removeUserId!, label: row.removeLabel })}
                >
                  Remove
                </button>
              ) : null}
            </li>
          ))
        )}
        </ul>
        </>
      ) : null}
      {showChrome && err && !open && !removeTarget ? (
        <p className="mt-2 text-small text-coral-deep" role="alert">
          {err}
        </p>
      ) : null}
      {showAvatarInvite ? (
        <Button
          variant="secondary"
          onClick={() => {
            setErr(null);
            setOpen(true);
          }}
        >
          {personalShare ? "Share" : "Invite"}
        </Button>
      ) : null}
      {showInvite ? (
        <button
          type="button"
          className={`${QUIET_BUTTON_CLASS} mt-3 min-h-11`}
          onClick={() => {
            setErr(null);
            setOpen(true);
          }}
        >
          {personalShare ? "Share" : hive.kind === "client" ? "Invite your client" : "Share with a professional"}
        </button>
      ) : null}
      {showChrome && removeTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-paper/80 px-5"
        >
          <div className="w-full max-w-[400px] rounded-input border border-line bg-paper p-6 shadow-pop">
            <h2 className="m-0 font-brand text-[22px] font-semibold text-ink">Remove from this hive?</h2>
            <p className="mt-2 text-small text-ink-2">
              <strong>{removeTarget.label}</strong> will lose access immediately. You can invite them again later.
            </p>
            {err ? (
              <p className="mt-2 text-small text-coral-deep" role="alert">
                {err}
              </p>
            ) : null}
            <div className="mt-5 flex flex-wrap gap-3">
              <button
                type="button"
                className={PRIMARY_BUTTON_CLASS}
                disabled={busy}
                onClick={() => void removeMember(removeTarget.userId)}
              >
                Remove person
              </button>
              <button type="button" className={QUIET_BUTTON_CLASS} disabled={busy} onClick={() => setRemoveTarget(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {dialogOpen && personalShare ? (
        <ShareHiveDialog
          hiveId={hive.id}
          hiveName={hive.name}
          inviterName={inviterDisplayName()}
          onClose={() => setOpen(false)}
          onSent={() => void load()}
        />
      ) : null}
      {dialogOpen && !personalShare ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-paper/80 px-5"
        >
          <div className="w-full max-w-[400px] rounded-input border border-line bg-paper p-6 shadow-pop">
            <h2 className="m-0 font-brand text-[22px] font-semibold text-ink">{inviteTitle}</h2>
            <p className="mt-2 text-small text-ink-2">
              {hive.kind === "client"
                ? "They get a sign-in link by email and see what you ask for. No password."
                : "They get a link to join this hive. Once they accept, you can write to each other and they can ask you for documents."}
            </p>
            <label htmlFor={nameId} className="mt-4 flex flex-col gap-1 text-[14px] font-medium">
              Name
              <input
                id={nameId}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="min-h-11 rounded-control border border-line-strong bg-paper px-3 text-[16px] text-ink outline-none transition-[border-color,box-shadow] focus:border-blue focus:shadow-focus"
              />
            </label>
            <label htmlFor={emailId} className="mt-3 flex flex-col gap-1 text-[14px] font-medium">
              Email
              <input
                id={emailId}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="min-h-11 rounded-control border border-line-strong bg-paper px-3 text-[16px] text-ink outline-none transition-[border-color,box-shadow] focus:border-blue focus:shadow-focus"
              />
            </label>
            {err ? (
              <p className="mt-2 text-small text-coral-deep" role="alert">
                {err}
              </p>
            ) : null}
            {askName ? (
              <div className="mt-4">
                <CallNameField
                  onSaved={() => {
                    setAskName(false);
                    void sendInvite();
                  }}
                />
              </div>
            ) : null}
            <div className="mt-5 flex flex-wrap gap-3">
              <button type="button" className={PRIMARY_BUTTON_CLASS} disabled={busy} onClick={() => void sendInvite()}>
                Send invitation
              </button>
              <button type="button" className={QUIET_BUTTON_CLASS} onClick={() => setOpen(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}