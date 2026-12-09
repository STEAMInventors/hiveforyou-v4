"use client";

import type { Hive } from "@hiveforyou/contracts";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";

import { HiveBoardPeople } from "@/components/hives/HiveBoardPeople";
import { Button } from "@/components/ui/Button";
import { Toast } from "@/components/ui/Toast";
import { HiveSectionTitle } from "@/components/workspace/HiveSectionTitle";
import { SectionPrimary } from "@/components/workspace/phone-primary";
import { useHiveChat } from "@/lib/hive-chat-context";
import { hiveAuditPath, hivePeoplePath } from "@/lib/hive-routes";
import {
  activitySentence,
  hiveSubjectPossessive,
  initialsFrom,
  monD,
  personFirst,
  type PersonActivityItem,
} from "@/lib/people-activity";
import {
  inviteLabel,
  inviteMeta,
  joinedMeta,
  joinedOthers,
  joinedProfessionals,
  keepFirstName,
  ownerRow,
  parsePeopleList,
  pendingInviteLine,
  professionalCards,
  rolePill,
  youMeta,
  type ListedInvite,
  type ListedPerson,
  type PeopleList,
} from "@/lib/people-list";

const EMPTY_LIST: PeopleList = { people: [], pendingInvitations: [] };

function ActivityList({
  items,
  loaded,
}: {
  items: readonly PersonActivityItem[] | undefined;
  loaded: boolean;
}) {
  if (!loaded) return null;
  if (!items || items.length === 0) {
    return <p className="m-0 mt-3 text-[13px] text-ink-3">No activity yet.</p>;
  }
  return (
    <ul className="m-0 mt-3 list-none border-t border-line p-0 pl-0 min-[760px]:ml-[54px]">
      {items.map((item) => (
        <li key={`${item.at}-${item.kind}-${item.text}`} className="flex justify-between gap-3 border-b border-line py-[9px] text-[14px] text-ink last:border-b-0">
          <span>
            {item.emphasis ? (
              <>
                Asked you for <b className="font-medium">{item.emphasis}</b>
              </>
            ) : (
              activitySentence(item)
            )}
          </span>
          <time className="shrink-0 text-[13px] tabular-nums text-ink-3" dateTime={item.at}>
            {monD(item.at)}
          </time>
        </li>
      ))}
    </ul>
  );
}

function Initials({ name, muted = false }: { name: string; muted?: boolean }) {
  return (
    <span
      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[14px] font-semibold ${
        muted ? "bg-mist text-ink-2" : "bg-blue-wash text-blue-deep"
      }`}
      aria-hidden
    >
      {initialsFrom(name)}
    </span>
  );
}

export function InviteSentLine({ hiveId, list }: { hiveId: string; list: PeopleList }) {
  const pending = pendingInviteLine(list);
  if (!pending) return null;
  const when = monD(pending.invitedAt);
  return (
    <span className="mt-1 block text-[13px] text-ink-3" data-testid="overview-invite-sent">
      {`Invite sent to ${pending.email}${when ? ` · ${when}` : ""}`}
      {" · "}
      <Link href={hivePeoplePath(hiveId)} className="inline-flex min-h-11 items-center text-blue-deep no-underline hover:underline">
        See people
      </Link>
    </span>
  );
}

export function ProfessionalOverview({
  hiveId,
  list,
}: {
  hiveId: string;
  list: PeopleList;
}) {
  const chat = useHiveChat();
  const router = useRouter();
  const [activity, setActivity] = useState<Record<string, PersonActivityItem[]>>({});
  const [activityLoaded, setActivityLoaded] = useState(false);
  const professionals = joinedProfessionals(list);
  const cards = professionalCards(professionals);

  useEffect(() => {
    if (professionals.length === 0) {
      setActivityLoaded(true);
      return;
    }
    let cancelled = false;
    void fetch(`/api/v1/hives/${hiveId}/people/activity?limit=3`)
      .then(async (res) => {
        if (!res.ok || cancelled) return;
        const body = (await res.json()) as { byUser?: Record<string, PersonActivityItem[]> };
        if (!cancelled) setActivity(body.byUser ?? {});
      })
      .finally(() => {
        if (!cancelled) setActivityLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [hiveId, professionals.length]);

  if (professionals.length === 0) return null;

  return (
    <div className="mt-4 flex flex-col gap-3" data-testid="overview-professionals">
      {cards.shown.map((person) => (
        <article key={person.userId} className="rounded-[12px] border border-line-strong px-5 py-[18px]">
          <div className="flex flex-wrap items-center gap-3.5">
            <Initials name={person.displayName ?? "Professional"} />
            <div className="min-w-0 flex-1">
              <p className="m-0 text-[16px] font-semibold text-ink">
                {person.displayName ?? "Professional"}
                <span className="ms-2 font-medium text-ink-2">· {rolePill(person.role)}</span>
              </p>
              <p className="m-0 mt-px text-[13px] text-ink-3">{joinedMeta({ ...person, email: null })}</p>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => chat?.openMessages()}>
                Message
              </Button>
              <Button variant="secondary" onClick={() => router.push(`${hivePeoplePath(hiveId)}#person-${person.userId}`)}>
                Manage
              </Button>
            </div>
          </div>
          <ActivityList items={activity[person.userId]} loaded={activityLoaded} />
        </article>
      ))}
      {cards.more > 0 ? (
        <p className="m-0 text-[14px] text-ink-2">
          {`and ${cards.more} more · `}
          <Link href={hivePeoplePath(hiveId)} className="inline-flex min-h-11 items-center text-blue-deep no-underline hover:underline">
            See people
          </Link>
        </p>
      ) : null}
    </div>
  );
}

function ConfirmDialog({
  title,
  paragraphs,
  keep,
  confirm,
  busy,
  onKeep,
  onConfirm,
}: {
  title: string;
  paragraphs: readonly string[];
  keep: string;
  confirm: string;
  busy: boolean;
  onKeep: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/35 px-6">
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="w-full max-w-[440px] rounded-[14px] bg-paper p-6 shadow-pop">
        <h2 id={titleId} className="m-0 mb-2 font-brand text-[18px] font-semibold text-ink">
          {title}
        </h2>
        {paragraphs.map((paragraph) => (
          <p key={paragraph} className="m-0 mb-2 text-[14.5px] text-ink-2">
            {paragraph}
          </p>
        ))}
        <div className="mt-[18px] flex justify-end gap-2">
          <Button variant="secondary" autoFocus disabled={busy} onClick={onKeep}>
            {keep}
          </Button>
          <button
            type="button"
            className="inline-flex h-10 min-h-10 items-center justify-center rounded-button border border-coral-deep bg-coral-deep px-[13px] text-[13.5px] font-semibold text-paper max-[759px]:h-11 max-[759px]:min-h-11 disabled:opacity-50"
            disabled={busy}
            onClick={onConfirm}
          >
            {confirm}
          </button>
        </div>
      </div>
    </div>
  );
}

export function PeoplePageView({ hive, currentUserId }: { hive: Hive; currentUserId: string }) {
  const chat = useHiveChat();
  const canManage = Boolean(hive.isOwner || hive.membershipRole === "owner");
  const [list, setList] = useState<PeopleList>(EMPTY_LIST);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activity, setActivity] = useState<Record<string, PersonActivityItem[]>>({});
  const [activityLoaded, setActivityLoaded] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<ListedPerson | null>(null);
  const [cancelTarget, setCancelTarget] = useState<ListedInvite | null>(null);
  const possessive = hiveSubjectPossessive(hive.name);

  const load = useCallback(async () => {
    const res = await fetch(`/api/v1/hives/${hive.id}/people`);
    if (!res.ok) {
      setError("We couldn't load the people in this hive.");
      setLoaded(true);
      return;
    }
    setError(null);
    setList(parsePeopleList(await res.json()));
    setLoaded(true);
  }, [hive.id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/v1/hives/${hive.id}/people/activity?limit=3`)
      .then(async (res) => {
        if (!res.ok || cancelled) return;
        const body = (await res.json()) as { byUser?: Record<string, PersonActivityItem[]> };
        if (!cancelled) setActivity(body.byUser ?? {});
      })
      .finally(() => {
        if (!cancelled) setActivityLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [hive.id, list.people.length]);

  useEffect(() => {
    if (!loaded) return;
    const id = window.location.hash.replace(/^#/, "");
    if (!id) return;
    document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, [loaded, list.people.length]);

  const owner = ownerRow(list);
  const others = joinedOthers(list, owner?.userId ?? null);

  const removePerson = async (person: ListedPerson) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/hives/${hive.id}/people/${person.userId}/remove`, { method: "POST" });
      if (!res.ok) {
        setError("Could not remove this person.");
        return;
      }
      const name = person.displayName ?? "They";
      setRemoveTarget(null);
      setToast(`${name} no longer has access.`);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const cancelInvite = async (invite: ListedInvite) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/hives/${hive.id}/invitations/${invite.invitationId}/revoke`, { method: "POST" });
      if (!res.ok) {
        setError("Could not cancel this invite.");
        return;
      }
      setCancelTarget(null);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const sendAgain = async (invite: ListedInvite) => {
    if (!invite.email) return;
    setBusy(true);
    setError(null);
    try {
      const revoked = await fetch(`/api/v1/hives/${hive.id}/invitations/${invite.invitationId}/revoke`, { method: "POST" });
      if (!revoked.ok) {
        setError("We couldn't send the invitation. Try again.");
        return;
      }
      const inviter = owner?.displayName ?? "";
      const res = await fetch(`/api/v1/hives/${hive.id}/invitations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: invite.email.toLowerCase(),
          role: invite.role === "client" ? "client" : "professional",
          hiveName: hive.name,
          inviterName: inviter,
        }),
      });
      if (!res.ok) {
        setError("We couldn't send the invitation. Try again.");
        return;
      }
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="people-page">
      <HiveSectionTitle
        section="people"
        meta={`Everyone here can see all of ${possessive} papers, the report and messages.`}
        action={
          canManage ? (
            <SectionPrimary label="Invite a professional">
              <Button onClick={() => setInviteOpen(true)}>Invite a professional</Button>
            </SectionPrimary>
          ) : null
        }
      />
      {error ? (
        <p className="mt-4 text-body text-coral-deep" role="alert">
          {error}{" "}
          <button type="button" className="inline-flex min-h-11 items-center text-blue-deep underline" onClick={() => void load()}>
            Try again
          </button>
        </p>
      ) : null}
      <div className="mt-5">
        {others.map((person) => {
          const name = person.displayName ?? person.email ?? "Member";
          const self = person.userId.toLowerCase() === currentUserId.toLowerCase();
          return (
            <article key={person.userId} id={`person-${person.userId}`} className="scroll-mt-6 border-t border-line py-5">
              <div className="flex flex-wrap items-center gap-3.5">
                <Initials name={name} />
                <div className="min-w-0 flex-1">
                  <p className="m-0 text-[16px] font-semibold text-ink">
                    {self ? "You" : name}
                    <span className="ms-2 inline-flex h-[22px] items-center rounded-full bg-mist px-2 align-middle text-[12px] font-medium text-ink-2">
                      {rolePill(person.role)}
                    </span>
                  </p>
                  <p className="m-0 text-[13px] text-ink-3">{joinedMeta(person)}</p>
                </div>
                {self ? null : (
                  <div className="flex w-full gap-2 min-[760px]:w-auto">
                    <Button variant="secondary" onClick={() => chat?.openMessages()}>
                      Message
                    </Button>
                    {canManage ? (
                      <button
                        type="button"
                        className="inline-flex min-h-11 items-center px-1 text-[14px] font-medium text-coral-deep"
                        onClick={() => setRemoveTarget(person)}
                      >
                        Remove access
                      </button>
                    ) : null}
                  </div>
                )}
              </div>
              <ActivityList items={activity[person.userId]} loaded={activityLoaded} />
              <Link
                href={`${hiveAuditPath(hive.id)}?actor=${person.userId}`}
                className="mt-1.5 inline-flex min-h-11 items-center text-[14px] text-blue-deep no-underline hover:underline min-[760px]:ml-[54px]"
              >
                {`See all of ${personFirst(self ? name : name)}'s activity`}
              </Link>
            </article>
          );
        })}
        {list.pendingInvitations.map((invite) => {
          const label = inviteLabel(invite);
          return (
            <article key={invite.invitationId} className="border-t border-line py-5">
              <div className="flex flex-wrap items-center gap-3.5">
                <Initials name={label} muted />
                <div className="min-w-0 flex-1">
                  <p className="m-0 text-[16px] font-semibold text-ink">
                    {label}
                    <span className="ms-2 inline-flex h-[22px] items-center rounded-full bg-honey-wash px-2 align-middle text-[12px] font-medium text-honey-deep">
                      Invited
                    </span>
                  </p>
                  <p className="m-0 text-[13px] text-ink-3">{inviteMeta(invite)}</p>
                </div>
                {canManage ? (
                  <div className="flex w-full gap-3 min-[760px]:w-auto">
                    {invite.email ? (
                      <button
                        type="button"
                        className="inline-flex min-h-11 items-center px-1 text-[14px] font-medium text-blue-deep"
                        disabled={busy}
                        onClick={() => void sendAgain(invite)}
                      >
                        Send again
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="inline-flex min-h-11 items-center px-1 text-[14px] font-medium text-coral-deep"
                      disabled={busy}
                      onClick={() => setCancelTarget(invite)}
                    >
                      Cancel invite
                    </button>
                  </div>
                ) : null}
              </div>
            </article>
          );
        })}
        {owner ? (
          <article className="border-t border-line py-5">
            <div className="flex items-center gap-3.5">
              <Initials name={canManage ? "You" : owner.displayName ?? "Owner"} />
              <div className="min-w-0 flex-1">
                <p className="m-0 text-[16px] font-semibold text-ink">
                  {canManage ? "You" : owner.displayName ?? "Owner"}
                  <span className="ms-2 inline-flex h-[22px] items-center rounded-full bg-mist px-2 align-middle text-[12px] font-medium text-ink-2">
                    Owner
                  </span>
                </p>
                <p className="m-0 text-[13px] text-ink-3">{youMeta(canManage ? owner : { ...owner, email: null })}</p>
              </div>
              {canManage ? null : (
                <Button variant="secondary" onClick={() => chat?.openMessages()}>
                  Message
                </Button>
              )}
            </div>
          </article>
        ) : null}
      </div>
      {canManage ? (
        <HiveBoardPeople
          hive={hive}
          currentUserId={currentUserId}
          canInvite
          viewerRole="owner"
          appearance="dialog"
          showInviteButton={false}
          inviteOpen={inviteOpen}
          onInviteOpenChange={(open) => {
            setInviteOpen(open);
            if (!open) void load();
          }}
        />
      ) : null}
      {removeTarget ? (
        <ConfirmDialog
          title={`Remove ${removeTarget.displayName ?? "this person"}?`}
          paragraphs={[
            `${personFirst(removeTarget.displayName ?? "They")} will no longer see ${possessive} papers, the report or messages, and can't add anything new.`,
            `What ${personFirst(removeTarget.displayName ?? "they")} already added stays in the hive. You can invite ${personFirst(removeTarget.displayName ?? "them")} again later.`,
          ]}
          keep={`Keep ${keepFirstName(removeTarget.displayName ?? "them")}`}
          confirm="Remove access"
          busy={busy}
          onKeep={() => setRemoveTarget(null)}
          onConfirm={() => void removePerson(removeTarget)}
        />
      ) : null}
      {cancelTarget ? (
        <ConfirmDialog
          title={cancelTarget.email ? `Cancel the invite to ${cancelTarget.email}?` : "Cancel this invite?"}
          paragraphs={["The link in their email will stop working."]}
          keep="Keep invite"
          confirm="Cancel invite"
          busy={busy}
          onKeep={() => setCancelTarget(null)}
          onConfirm={() => void cancelInvite(cancelTarget)}
        />
      ) : null}
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
