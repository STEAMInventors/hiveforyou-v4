import { describe, expect, it } from "vitest";

import { activeWhen, activityLead, hiveSubjectPossessive, personActivity, type PersonActivityItem } from "./people-activity";
import { inviteLabel, joinedProfessionals, parsePeopleList, pendingInviteLine, peopleMenuCount, professionalCards, rolePill } from "./people-list";

const PAT = "33333333-3333-4333-8333-333333333333";
const MAYA = "22222222-2222-4222-8222-222222222222";

function event(partial: Partial<PersonActivityItem> & Pick<PersonActivityItem, "at" | "actorUserId" | "kind" | "text">): PersonActivityItem {
  return partial;
}

describe("activityLead", () => {
  it("speaks in the second person when the actor is the viewer", () => {
    expect(
      activityLead(
        { actorUserId: PAT, kind: "message", text: "sent you a message" },
        PAT,
      ),
    ).toEqual({ lead: "You sent a message" });
    expect(
      activityLead(
        { actorUserId: PAT, kind: "request", text: "asked you for", emphasis: "the written plan" },
        PAT,
      ),
    ).toEqual({ lead: "You asked for", emphasis: "the written plan" });
    expect(
      activityLead(
        { actorUserId: PAT, kind: "message", text: "sent you a message" },
        MAYA,
      ).lead,
    ).toBe("Sent you a message");
    expect(
      activityLead(
        { actorUserId: PAT, kind: "request", text: "asked you for", emphasis: "the written plan" },
        MAYA,
      ),
    ).toEqual({ lead: "Asked you for", emphasis: "the written plan" });
  });
});

describe("personActivity", () => {
  const events: PersonActivityItem[] = [
    event({ at: "2026-12-03T12:00:00.000Z", actorUserId: PAT, kind: "document_added", text: "added outside-testing-2025.pdf" }),
    event({ at: "2026-12-04T12:00:00.000Z", actorUserId: PAT, kind: "team_note", text: "added a team note" }),
    event({ at: "2026-12-05T12:00:00.000Z", actorUserId: PAT, kind: "message", text: "sent you a message" }),
    event({ at: "2026-12-05T15:00:00.000Z", actorUserId: MAYA, kind: "message", text: "sent you a message" }),
    event({ at: "2026-12-06T12:00:00.000Z", actorUserId: PAT, kind: "request", text: "asked you for", emphasis: "the written plan" }),
  ];

  it("returns only that person's events, newest first, without team notes", () => {
    const rows = personActivity(events, PAT, { limit: 3, includeTeamNotes: false });
    expect(rows.map((row) => row.actorUserId)).toEqual([PAT, PAT, PAT]);
    expect(rows.map((row) => row.kind)).toEqual(["request", "message", "document_added"]);
    expect(rows.some((row) => row.kind === "team_note")).toBe(false);
  });

  it("includes team notes only for the professional team", () => {
    const rows = personActivity(events, PAT, { limit: 10, includeTeamNotes: true });
    expect(rows.some((row) => row.kind === "team_note")).toBe(true);
    expect(rows.every((row) => row.actorUserId === PAT)).toBe(true);
  });

  it("never returns another actor when the id is a different case", () => {
    const rows = personActivity(events, PAT.toUpperCase(), { limit: 10, includeTeamNotes: true });
    expect(rows.every((row) => row.actorUserId.toLowerCase() === PAT.toLowerCase())).toBe(true);
    expect(rows.some((row) => row.actorUserId === MAYA)).toBe(false);
  });
});

describe("people list shaping", () => {
  const list = parsePeopleList({
    people: [
      { userId: MAYA, role: "owner", displayName: "Maya Chen", email: "maya@example.test", joined: true, joinedAt: "2026-11-05T00:00:00.000Z" },
      { userId: PAT, role: "professional", displayName: "Pat Price", email: "pat@priceadvocacy.com", joined: true, joinedAt: "2026-12-03T00:00:00.000Z", lastActiveAt: "2026-12-08T15:00:00.000Z" },
      { userId: "44444444-4444-4444-8444-444444444444", role: "professional", displayName: "Ada", joined: true, joinedAt: "2026-12-01T00:00:00.000Z" },
      { userId: "55555555-5555-4555-8555-555555555555", role: "professional", displayName: "Lee", joined: true, joinedAt: "2026-12-07T00:00:00.000Z" },
    ],
    pendingInvitations: [
      {
        invitationId: "66666666-6666-4666-8666-666666666666",
        email: "dr.lee@clinic.org",
        role: "professional",
        invitedName: "Dana Chen",
        invitedAt: "2026-12-06T00:00:00.000Z",
      },
    ],
  });

  it("orders joined professionals newest first and caps the overview at two", () => {
    const joined = joinedProfessionals(list);
    expect(joined.map((person) => person.displayName)).toEqual(["Lee", "Pat Price", "Ada"]);
    const cards = professionalCards(joined);
    expect(cards.shown.map((person) => person.displayName)).toEqual(["Lee", "Pat Price"]);
    expect(cards.more).toBe(1);
  });

  it("counts other joined people and open invites, and keeps the pending email line", () => {
    expect(peopleMenuCount(list, MAYA)).toBe(4);
    expect(pendingInviteLine(list)).toEqual({ email: "dr.lee@clinic.org", invitedAt: "2026-12-06T00:00:00.000Z" });
    const pending = list.pendingInvitations[0];
    expect(pending?.invitedName).toBe("Dana Chen");
    expect(inviteLabel(pending!)).toBe("Dana Chen");
    expect(inviteLabel({ ...pending!, invitedName: null })).toBe("dr.lee@clinic.org");
    expect(rolePill("professional")).toBe("Professional");
    expect(rolePill("advocate")).toBe("Advocate");
    expect(rolePill("lawyer")).toBe("Lawyer");
    expect(hiveSubjectPossessive("Maya's Hive 11/05")).toBe("Maya's");
    expect(hiveSubjectPossessive("Records")).toBe("this hive's");
    expect(activeWhen("2026-12-08T15:00:00.000Z", new Date("2026-12-08T20:00:00.000Z"))).toBe("today");
    expect(activeWhen("2026-12-07T15:00:00.000Z", new Date("2026-12-08T20:00:00.000Z"))).toBe("yesterday");
  });
});
