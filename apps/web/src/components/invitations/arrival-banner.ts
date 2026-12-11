export type ArrivalBannerFacts = {
  show?: boolean;
  kind?: string;
  role?: string;
  inviterDisplayName?: string | null;
  hiveName?: string | null;
  note?: string | null;
  firmName?: string | null;
  title?: string | null;
  requestedItemCount?: number | null;
  ownerFirstName?: string | null;
  viewerHasDisplayName?: boolean;
};

export type ArrivalBannerCopy = {
  title: string;
  body: string;
  askName: boolean;
};

function clean(value: string | null | undefined): string {
  return value?.trim() ?? "";
}

/** Words come from server facts. A URL value is never a sentence. */
export function arrivalBannerCopy(facts: ArrivalBannerFacts | null | undefined): ArrivalBannerCopy | null {
  if (!facts?.show) return null;
  const askName = facts.viewerHasDisplayName === false;
  if (facts.kind === "invited") {
    const who = clean(facts.firmName) || clean(facts.inviterDisplayName) || "Your firm";
    const count = typeof facts.requestedItemCount === "number" ? facts.requestedItemCount : 0;
    const papers = count === 1 ? "1 paper" : `${count} papers`;
    return {
      title: `${who} asked you for ${papers}.`,
      body: "Old, partial or out of order is fine. You can stop and come back.",
      askName,
    };
  }
  if (facts.kind === "shared") {
    const who = clean(facts.inviterDisplayName) || "Someone";
    const hive = clean(facts.hiveName) || "this hive";
    const note = clean(facts.note);
    const first = clean(facts.ownerFirstName) || "them";
    const rights =
      facts.role === "professional"
        ? `You can read everything and ask ${first} for papers.`
        : "You can see and add everything.";
    return {
      title: `${who} shared ${hive} with you.`,
      body: note ? `"${note}" ${rights}` : rights,
      askName,
    };
  }
  if (facts.kind === "joined") {
    const firm = clean(facts.firmName) || "the firm";
    const title = clean(facts.title) || "a teammate";
    return {
      title: `You joined ${firm} as ${title}.`,
      body: "Take a hive from Unassigned to start. Hand it over with a note when you're done.",
      askName,
    };
  }
  return null;
}

export function parseArrivalBanner(data: unknown): ArrivalBannerFacts | null {
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  if (record.show !== true) return { show: false };
  return {
    show: true,
    kind: typeof record.kind === "string" ? record.kind : undefined,
    role: typeof record.role === "string" ? record.role : undefined,
    inviterDisplayName: typeof record.inviterDisplayName === "string" ? record.inviterDisplayName : null,
    hiveName: typeof record.hiveName === "string" ? record.hiveName : null,
    note: typeof record.note === "string" ? record.note : null,
    firmName: typeof record.firmName === "string" ? record.firmName : null,
    title: typeof record.title === "string" ? record.title : null,
    requestedItemCount: typeof record.requestedItemCount === "number" ? record.requestedItemCount : null,
    ownerFirstName: typeof record.ownerFirstName === "string" ? record.ownerFirstName : null,
    viewerHasDisplayName: record.viewerHasDisplayName === true,
  };
}
