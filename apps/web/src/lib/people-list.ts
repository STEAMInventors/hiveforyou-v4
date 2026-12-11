import { activeWhen, monD, personFirst } from "@/lib/people-activity";

export type ListedPerson = {
  userId: string;
  role: string;
  state: string;
  displayName: string | null;
  email: string | null;
  joined: boolean;
  joinedAt: string | null;
  lastActiveAt: string | null;
};

export type ListedInvite = {
  invitationId: string;
  email: string | null;
  role: string;
  note: string | null;
  invitedName?: string | null;
  invitedAt: string | null;
  expiresAt: string | null;
};

export type PeopleList = {
  people: ListedPerson[];
  pendingInvitations: ListedInvite[];
};

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function row(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export function parsePeopleList(data: unknown): PeopleList {
  const record = row(data) ?? {};
  const people = Array.isArray(record.people) ? record.people : [];
  const pending = Array.isArray(record.pendingInvitations) ? record.pendingInvitations : [];
  return {
    people: people.flatMap((item) => {
      const person = row(item);
      const userId = text(person?.userId);
      if (!person || !userId) return [];
      return [
        {
          userId,
          role: text(person.role) ?? "member",
          state: text(person.state) ?? "",
          displayName: text(person.displayName),
          email: text(person.email),
          joined: person.joined !== false && person.state !== "pending",
          joinedAt: text(person.joinedAt),
          lastActiveAt: text(person.lastActiveAt),
        },
      ];
    }),
    pendingInvitations: pending.flatMap((item) => {
      const invite = row(item);
      const invitationId = text(invite?.invitationId);
      if (!invite || !invitationId) return [];
      return [
        {
          invitationId,
          email: text(invite.email),
          role: text(invite.role) ?? "professional",
          note: text(invite.note),
          invitedName: text(invite.invitedName),
          invitedAt: text(invite.invitedAt) ?? text(invite.createdAt),
          expiresAt: text(invite.expiresAt),
        },
      ];
    }),
  };
}

const ROLE_PILL: Record<string, string> = {
  owner: "Owner",
  professional: "Professional",
  client: "Client",
  member: "Shared with",
};

/** Membership and invite roles. A stored title such as "advocate" is shown as written. */
export function rolePill(role: string): string {
  const normalized = role.trim().toLowerCase();
  const known = ROLE_PILL[normalized];
  if (known) return known;
  if (!normalized) return "Member";
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

/** Joined people other than the viewer, newest first. The owner row is separate. */
export function joinedOthers(list: PeopleList, viewerId: string | null): ListedPerson[] {
  return list.people
    .filter((person) => person.joined && person.role !== "owner")
    .filter((person) => !viewerId || person.userId.toLowerCase() !== viewerId.toLowerCase())
    .sort((left, right) => Date.parse(right.joinedAt ?? "") - Date.parse(left.joinedAt ?? ""));
}

export function ownerRow(list: PeopleList): ListedPerson | null {
  return list.people.find((person) => person.role === "owner") ?? null;
}

/** Joined professionals, newest first. */
export function joinedProfessionals(list: PeopleList): ListedPerson[] {
  return joinedOthers(list, null).filter((person) => person.role === "professional");
}

export function professionalCards(people: readonly ListedPerson[]): { shown: ListedPerson[]; more: number } {
  const sorted = [...people].sort((left, right) => Date.parse(right.joinedAt ?? "") - Date.parse(left.joinedAt ?? ""));
  return { shown: sorted.slice(0, 2), more: Math.max(0, sorted.length - 2) };
}

/** The invite line on the overview card. Newest open invite. */
export function pendingInviteLine(list: PeopleList): { email: string; invitedAt: string | null } | null {
  const invites = [...list.pendingInvitations].sort(
    (left, right) => Date.parse(right.invitedAt ?? "") - Date.parse(left.invitedAt ?? ""),
  );
  const invite = invites[0];
  if (!invite?.email) return null;
  return { email: invite.email, invitedAt: invite.invitedAt };
}

/** Joined people plus open invites, excluding the viewer. */
export function peopleMenuCount(list: PeopleList, viewerId: string | null): number {
  const joined = list.people.filter((person) => {
    if (!person.joined) return false;
    if (viewerId && person.userId.toLowerCase() === viewerId.toLowerCase()) return false;
    return true;
  }).length;
  return joined + list.pendingInvitations.length;
}

export function joinedMeta(person: ListedPerson, now = new Date()): string {
  const joined = monD(person.joinedAt, now);
  const active = activeWhen(person.lastActiveAt, now);
  const parts = [person.email, joined ? `Joined ${joined}` : null, active ? `Active ${active}` : null].filter(
    (part): part is string => Boolean(part),
  );
  return parts.join(" · ");
}

export function youMeta(person: ListedPerson, now = new Date()): string {
  const started = monD(person.joinedAt, now);
  const when = started ? `Started this hive ${started}` : "Started this hive";
  return person.email ? `${person.email} · ${when}` : when;
}

export function inviteMeta(invite: ListedInvite, now = new Date()): string {
  const invited = monD(invite.invitedAt, now);
  const ends = monD(invite.expiresAt, now);
  const start = invited ? `Invited ${invited}` : "Invited";
  const end = ends ? `invite ends ${ends}` : null;
  return [start, "hasn't joined yet", end].filter(Boolean).join(" · ");
}

export function inviteLabel(invite: ListedInvite): string {
  return invite.invitedName ?? invite.email ?? "Invited person";
}

export function keepFirstName(name: string): string {
  return personFirst(name) || "them";
}
