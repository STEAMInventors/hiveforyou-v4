/**
 * Signed-out home page copy. Domain words live in this file.
 * Hive Core stays domain-agnostic.
 */

export type HomeDomainFallback = "coming" | "any";

/** Brand colour of a home card. The word for the area stays in this file. */
export type HomeCardTone = "blue" | "coral" | "honey" | "leaf";

export type HomeDomain = {
  id: string;
  title: string;
  text: string;
  /** The sentence a click puts in the composer. */
  prompt: string;
  packIds: readonly string[];
  fallbackStatus: HomeDomainFallback;
  tone: HomeCardTone;
  /** Letter in the coloured square. */
  mark: string;
};

export type HomeDomainStatus = "ready" | "coming" | "any";

export type ResolvedHomeDomain = HomeDomain & { status: HomeDomainStatus };

export type HeroPreviewTone = "coral" | "leaf" | "blue";

export type HeroPreviewPoint = {
  label: string;
  tone: HeroPreviewTone;
  text: string;
  sources: readonly string[];
  rules?: readonly string[];
};

export type ProfessionalSavingsMetric = {
  minutes: number;
  hours: number;
  cases: number;
};

/** Shown only when a measured figure exists. Null renders nothing. */
export const PROFESSIONAL_SAVINGS_METRIC: ProfessionalSavingsMetric | null = null;

export const EXAMPLE_CASE_PACK_ID = "iep-us-federal";

export const EXAMPLE_CASE_HREF = `/examples/${EXAMPLE_CASE_PACK_ID}`;

export const DOMAIN_BADGE_LABEL: Record<HomeDomainStatus, string> = {
  ready: "Ready now",
  coming: "Coming soon",
  any: "Any document",
};

export const HOME_DOMAINS: readonly HomeDomain[] = [
  {
    id: "iep",
    title: "IEP reviews",
    text: "Your child's special-education plan, checked against US federal law (IDEA Part B). Find gaps before you sign.",
    prompt: "I want to review my child's IEP before the meeting.",
    packIds: [EXAMPLE_CASE_PACK_ID],
    fallbackStatus: "coming",
    tone: "blue",
    mark: "I",
  },
  {
    id: "bankruptcy",
    title: "Bankruptcy",
    text: "See what your filing needs and what is still missing.",
    prompt: "I'm getting my papers ready to file for bankruptcy.",
    packIds: ["bankruptcy-us-federal"],
    fallbackStatus: "coming",
    tone: "coral",
    mark: "B",
  },
  {
    id: "medicaid",
    title: "Medicaid for an aging parent",
    text: "Long-term care applications and letters. Know what the state is asking for, and what to send.",
    prompt: "I'm applying for Medicaid long-term care for my mom.",
    packIds: [],
    fallbackStatus: "coming",
    tone: "honey",
    mark: "M",
  },
  {
    id: "everything",
    title: "Everything else",
    text: "Leases, insurance letters, medical bills, school notices. A plain read, what's missing, and what to ask.",
    prompt: "I got a letter and I want to know what it means and what to do.",
    packIds: [],
    fallbackStatus: "any",
    tone: "leaf",
    mark: "+",
  },
];

/** "ready" when a listed pack is published. "any" stays "any". Otherwise the fallback. */
export function homeDomainStatus(
  domain: Pick<HomeDomain, "packIds" | "fallbackStatus">,
  publishedPackIds: ReadonlySet<string>,
): HomeDomainStatus {
  if (domain.fallbackStatus === "any") return "any";
  if (domain.packIds.some((id) => publishedPackIds.has(id))) return "ready";
  return domain.fallbackStatus;
}

export function resolveHomeDomains(publishedPackIds: ReadonlySet<string>): ResolvedHomeDomain[] {
  return HOME_DOMAINS.map((domain) => ({
    ...domain,
    status: homeDomainStatus(domain, publishedPackIds),
  }));
}

/** The first sentence, kept whole. Used on the cards under the composer. */
export function firstSentence(text: string): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  const match = trimmed.match(/^[\s\S]*?[.!?](?=\s|$)/);
  return (match?.[0] ?? trimmed).trim();
}

/**
 * Card title for a pack, when the pack has no short practice-area label.
 * Null when none of the home cards names that pack.
 */
export function homeDomainTitleForPack(packId: string): string | null {
  const domain = HOME_DOMAINS.find((item) => item.packIds.includes(packId));
  return domain?.title ?? null;
}

export type WhoChoice = "family" | "clients";

export type WhoSuggestion = {
  choice: WhoChoice;
  reason: string;
};

/** Whole phrases. Client phrases win. "me" and "my" are the generic self words. */
export const WHO_HINTS = {
  clients: [
    "my clients",
    "my client",
    "our client",
    "our firm",
    "a client",
    "debtor",
    "on behalf of",
    "attorney",
    "paralegal",
    "advocate for",
  ],
  family: [
    "my son",
    "my daughter",
    "my child",
    "my kid",
    "my mom",
    "my mother",
    "my dad",
    "my father",
    "my wife",
    "my husband",
    "my partner",
    "my parent",
  ],
  self: ["me", "my"],
} as const;

export const WHO_CLIENT_REASON = "Chosen from what you wrote: it mentions a client.";
export const WHO_FAMILY_REASON = "Chosen from what you wrote: it's about your family.";
export const WHO_WRITING_REASON = "Chosen from what you wrote.";
export const WHO_PRACTICE_REASON = "You chose to set up your practice.";

function containsWholePhrase(text: string, phrase: string): boolean {
  const body = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, "iu").test(text);
}

/** A plain guess from the composer text. Empty text chooses nothing. */
export function suggestWho(text: string): WhoSuggestion | null {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (!trimmed) return null;
  if (WHO_HINTS.clients.some((phrase) => containsWholePhrase(trimmed, phrase))) {
    return { choice: "clients", reason: WHO_CLIENT_REASON };
  }
  if (WHO_HINTS.family.some((phrase) => containsWholePhrase(trimmed, phrase))) {
    return { choice: "family", reason: WHO_FAMILY_REASON };
  }
  if (WHO_HINTS.self.some((phrase) => containsWholePhrase(trimmed, phrase))) {
    return { choice: "family", reason: WHO_WRITING_REASON };
  }
  return null;
}

/** Shown when the example loader can render the case. */
export function exampleCaseIsListed(status: "ready" | "refused" | "invalid"): boolean {
  return status === "ready";
}

export function professionalSavingsSentence(metric: ProfessionalSavingsMetric | null): string | null {
  if (metric == null) return null;
  return `First review in ${metric.minutes} minutes instead of ${metric.hours} hours · measured across ${metric.cases} cases`;
}

export const HERO_PREVIEW = {
  title: "Maya's IEP review",
  sub: "Example hive · made-up student · 3 documents",
  footer: "Same documents, two reports. Tap a yellow tag to open that page.",
  tabs: [
    { id: "parent", label: "For the parent" },
    { id: "professional", label: "For the professional" },
  ],
  parent: [
    {
      label: "What's missing",
      tone: "coral",
      text: "The plan says Maya gets speech help, but it never says how often.",
      sources: ["IEP draft · page 4"],
    },
    {
      label: "What to ask",
      tone: "leaf",
      text: '"How many minutes of speech help will Maya get each week, and who gives it?"',
      sources: ["IEP draft · page 4", "Speech evaluation · page 2"],
    },
  ] satisfies readonly HeroPreviewPoint[],
  professional: [
    {
      label: "Service gap",
      tone: "blue",
      text: "Speech-language services are listed without frequency, location or duration. IDEA requires all three for each related service.",
      sources: ["IEP draft · page 4"],
      rules: ["34 CFR 300.320(a)(4), (a)(7)"],
    },
    {
      label: "Suggested next step",
      tone: "blue",
      text: "Request a written amendment stating minutes per week before consent is signed.",
      sources: [],
    },
  ] satisfies readonly HeroPreviewPoint[],
} as const;

/** How long each example request stays in the landing composer before the next one. */
export const COMPOSER_EXAMPLE_INTERVAL_MS = 35_000;

/** Example requests. The landing composer shows one at a time. None of these is submitted. */
export const COMPOSER_EXAMPLES = [
  "My son's IEP meeting is next Tuesday. I want to know if his speech services are written down the way the law says, and what to ask.",
  "We're thinking about filing Chapter 7 bankruptcy. Here are my pay stubs and bank statements. What's missing before we see a lawyer?",
  "My mom needs nursing home care and we're applying for Medicaid. What does the state want from us, and what haven't we sent yet?",
  "My landlord sent a notice about my lease. What does it mean, and what are my options?",
  "My insurance denied my daughter's therapy. Why did they say no, and how do I appeal?",
  "I got a hospital bill that looks too high. What am I being charged for, and what should I ask?",
] as const;

export const FRONT_PAGE_COPY = {
  signIn: "Sign in",
  signUp: "Sign up",
  navDomains: "What you can hive",
  navPros: "For professionals",
  eyebrowLead: "Got paperwork? ",
  eyebrowMark: "Hive it.",
  heroTitle: "What are you working on?",
  heroLede: "We read your papers, find what's missing, and tell you what to ask.",
  forYouLine: "For you: understand your own papers",
  forProsLine: "For professionals: get every client's papers in and checked",
  returnTitle: "What you get back",
  addDocuments: "Add documents",
  clientsPrompt: "Setting this up for clients?",
  trust: "Private by default · Every answer shows where it came from",
  howTitle: "What it does",
  how: [
    {
      title: "Reads every page",
      text: "Add letters, plans, forms or reports. HiveForYou reads all of them together, not one at a time.",
    },
    {
      title: "Finds what's missing",
      text: "It checks what should be there and tells you what isn't, in plain words.",
    },
    {
      title: "Tells you what to ask",
      text: "You get the questions to bring to your meeting, call or appointment.",
    },
    {
      title: "Shows where it came from",
      text: "Each answer has a tag. Tap it to open the exact page it came from.",
    },
    {
      title: "Shares it with your professional",
      text: "Invite the expert helping you. They get a detailed report from the same pages.",
    },
  ],
  whoTitle: "Who's a professional?",
  whoText:
    "Anyone you trust to help with your paperwork. That could be an advocate, a lawyer, a social worker or a case manager.",
  reportsTitle: "Same documents. Two reports.",
  reportsSub: "You and your professional see the same facts. Each of you gets them written the way you need.",
  forYouTitle: "For you",
  forYouSub: "Plain words. No jargon.",
  forYou: [
    "What your papers say, at a 7th-grade reading level",
    "What's missing, and why it matters to you",
    "The questions to ask next",
  ],
  forProTitle: "For your professional",
  forProSub: "Detailed. Checked against the rules.",
  forPro: [
    "Findings tied to the rule or standard they meet or miss",
    "Gaps, conflicts and dates in one place",
    "Every point linked to its source page",
  ],
  domainsTitle: "Hive any paperwork.",
  domainsSub:
    "Some kinds of paperwork get a full check against the rules that apply. Everything else still gets a careful, plain read.",
  shareTitle: "Hive it. Then share it with your pro.",
  shareText:
    "Invite your advocate, attorney or case manager into your hive. They see the same documents and get the detailed report. No more emailing files back and forth.",
  shareSteps: [
    { title: "Add your papers.", text: "Your hive reads them and writes your report." },
    { title: "Invite your pro.", text: "Send an invite by email. You choose who joins, and you can remove them." },
    { title: "Work from the same facts.", text: "You get plain words. They get the detail." },
  ],
  prosEyebrow: "Are you the professional?",
  prosTitle: "Hive your cases. Review every one the same careful way.",
  prosText:
    "For advocates, attorneys, bankruptcy and elder-law practices, social workers and case managers. Your client adds the papers. You start from a finished first review instead of a pile of files.",
  prosCards: [
    { title: "Checked against the rules", text: "Each finding names the rule or standard it meets or misses." },
    { title: "Every point has its page", text: "Jump straight to the source line before you rely on it." },
    {
      title: "A report your client can read",
      text: "They get plain words from the same facts, so you spend less time explaining.",
    },
    { title: "Your judgment stays in charge", text: "HiveForYou does the first read. You decide what to advise." },
  ],
  savingsTitle: "What you save on every case",
  savings: [
    { title: "The first read", text: "No more hours reading every page to find out where the case stands." },
    { title: "Chasing documents", text: "You see what's missing on day one, so you ask for it once." },
    {
      title: "Explaining it twice",
      text: "Your client already has the plain version, so your calls start further along.",
    },
    { title: "Missed items", text: "The same checklist runs on every case, so nothing depends on a tired Friday." },
  ],
  exampleCase: "See the example case",
  setupPractice: "Set up your practice",
  privateTitle: "Private by default",
  privateText: "Your hive is yours. Only the people you invite can see it. We never sell your information.",
  privacyLink: "Read our privacy promise",
  termsLink: "Terms of use",
  closingTitle: "Got paperwork? Hive it.",
  closingSub: "Start with one document. It's fine if it's messy.",
  startAHive: "Start a hive",
  disclaimer: "We are not lawyers or doctors, and this is not advice.",
  footerHome: "What you can hive",
  footerPrivacy: "Privacy",
  footerTerms: "Terms",
} as const;
