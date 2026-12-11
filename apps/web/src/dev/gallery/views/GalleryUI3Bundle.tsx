"use client";

import { Suspense, useEffect, useId, type ReactNode } from "react";

import { PRIMARY_BUTTON_CLASS, QUIET_LINK_CLASS } from "@/components/button-classes";
import { type FrontPanelStart } from "@/components/home/FrontSignInProvider";
import { SignedOutHome } from "@/components/home/SignedOutHome";
import { ProfessionalSetupForm } from "@/components/auth/ProfessionalSetupForm";
import { SignInFlow } from "@/components/auth/SignInFlow";
import { ExampleHive } from "@/components/examples/ExampleHive";
import { SignInCodeInput } from "@/components/auth/SignInCodeInput";
import { SIGN_IN_CODE_TTL_MINUTES } from "@/components/auth/SignInFlow";
import { SignInHeading, SignInShell } from "@/components/auth/SignInShell";
import { AppShell } from "@/components/app-header";
import { HiveHome } from "@/components/home/HiveHome";
import { ClientHome } from "@/components/home/ClientHome";
import { MyHivesPanel } from "@/components/hives/MyHivesPanel";
import { ClientsHomeProvider } from "@/lib/hives/clients-home-context";
import { HOME_DOMAINS, PROFESSIONAL_SAVINGS_METRIC, resolveHomeDomains } from "@/content/front-page";

import { GalleryHiveChrome, useGalleryTitle } from "../gallery-hive-chrome";
import { galleryStaffHome } from "../gallery-home-props";
import {
  GALLERY_ASSISTANT_NAME,
  GALLERY_ASK_CLIENT_PAGE,
  GALLERY_ASK_EMPTY_PAGE,
  GALLERY_ASK_STAFF_PAGE,
  GALLERY_ASK_STAFF_READONLY_PAGE,
  GALLERY_CLIENT_ID,
  GALLERY_HIVE,
  GALLERY_HIVE_ID,
  GALLERY_PEOPLE_CLIENT_PAGE,
  GALLERY_PEOPLE_PAGE,
  GALLERY_STAFF_ID,
} from "../fixtures/board-messages";
import { MEDICAID_FINDINGS } from "../fixtures/findings-gallery";
import {
  GALLERY_FIRM_HIVES,
  GALLERY_FIRM_SUMMARIES,
  GALLERY_MIXED_HIVES,
  GALLERY_MIXED_SUMMARIES,
  GALLERY_OWN_HIVES,
  GALLERY_OWN_SUMMARIES,
} from "../fixtures/hives-list-gallery";
import { GalleryFrame } from "./GalleryFrame";

const GALLERY_HOME_DOMAINS = resolveHomeDomains(new Set(HOME_DOMAINS.flatMap((domain) => [...domain.packIds])));

const FIRM_ACCOUNT = {
  initials: "PS",
  displayName: "Priya Shah",
  email: "priya@example.com",
  startingView: "clients" as const,
  firmName: "Example firm",
};

const OWN_ACCOUNT = {
  initials: "DE",
  displayName: "Dana Ellis",
  email: "dana@example.com",
  startingView: "own" as const,
};

function GalleryQuerySync({ query }: { query: string }) {
  useEffect(() => {
    const url = new URL(window.location.href);
    const incoming = new URLSearchParams(query);
    for (const [key, value] of incoming.entries()) {
      url.searchParams.set(key, value);
    }
    window.history.replaceState(null, "", url.toString());
  }, [query]);
  return null;
}

function GalleryClickOnMount({ testId }: { testId: string }) {
  useEffect(() => {
    const node = document.querySelector(`[data-testid="${testId}"]`);
    if (node instanceof HTMLElement) {
      node.click();
    }
  }, [testId]);
  return null;
}

function GalleryReadClientQuestions() {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const row = document.querySelector('[data-testid="ask-client-questions-row"]');
      const button = row?.querySelector("button");
      if (button instanceof HTMLElement) button.click();
    }, 600);
    return () => window.clearTimeout(timer);
  }, []);
  return null;
}

function GalleryHivesShell({
  titleSlug,
  children,
  account = FIRM_ACCOUNT,
  initialQuery = "",
}: {
  titleSlug: string;
  children: ReactNode;
  account?: typeof FIRM_ACCOUNT | typeof OWN_ACCOUNT;
  initialQuery?: string;
}) {
  useGalleryTitle(titleSlug);
  return (
    <GalleryFrame>
      <ClientsHomeProvider enabled initialQuery={initialQuery}>
        <AppShell account={account}>
          <Suspense fallback={null}>{children}</Suspense>
        </AppShell>
      </ClientsHomeProvider>
    </GalleryFrame>
  );
}

function GallerySignInCodeStep() {
  const codeId = useId();
  const email = "priya@example.com";
  return (
    <SignInShell>
      <SignInHeading
        title="Check your email"
        lede={
          <>
            Check <b className="font-semibold text-ink">{email}</b>. The code works for {SIGN_IN_CODE_TTL_MINUTES}{" "}
            minutes.
          </>
        }
      />
      <form className="flex flex-col gap-4" onSubmit={(event) => event.preventDefault()}>
        <SignInCodeInput id={codeId} />
        <button type="submit" className={`${PRIMARY_BUTTON_CLASS} w-full`}>
          Sign in
        </button>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <button type="button" className={QUIET_LINK_CLASS}>
          Use a different email
        </button>
        <button type="button" className={QUIET_LINK_CLASS}>
          Send a new code
        </button>
      </div>
    </SignInShell>
  );
}

const CLIENT_CHECKLIST = [
  {
    gapId: "g1",
    title: "Checking statements Apr–Jun 2023",
    status: "not_in" as const,
    statusText: "Not in yet",
    action: { kind: "link" as const, label: "Add it", href: "#" },
  },
];

function medicaidDocuments() {
  return (MEDICAID_FINDINGS.canonicalStudy?.documents ?? []).map((document, index) => ({
    sourceDocumentId: document.sourceDocumentId,
    id: document.sourceDocumentId,
    hiveId: GALLERY_HIVE_ID,
    clientRequestId: GALLERY_HIVE.clientRequestId,
    fileName: `statement-${index + 1}.pdf`,
    mimeType: "application/pdf",
    byteSize: 204800,
    sha256: `sha256:${"a".repeat(64)}`,
    storageBucket: "hive-source-documents",
    storagePath: `owner/gallery/${index}.pdf`,
    status: "ACTIVE",
    failureReason: null,
    lifecycleStatus: "ACTIVE",
    uploadStatus: "UPLOADED",
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    ownerUserId: GALLERY_CLIENT_ID,
    role: document.role,
    typeInPlainWords: document.typeInPlainWords,
    unreadablePageCount: 0,
    pageCount: MEDICAID_FINDINGS.documentPages?.[document.sourceDocumentId] ?? 12,
    readPercent: 100,
    duplicateOfSourceDocumentId: null,
    coverageStatus: "INCLUDED",
    readStatus: "READ",
    registeredAt: "2026-10-01T00:00:00.000Z",
    scanStatus: "UNKNOWN_TO_SCANNER",
  }));
}

function GalleryHome({ initialPanel = "closed" }: { initialPanel?: FrontPanelStart }) {
  return (
    <SignedOutHome
      domains={GALLERY_HOME_DOMAINS}
      showExampleCase
      savingsMetric={PROFESSIONAL_SAVINGS_METRIC}
      initialPanel={initialPanel}
    />
  );
}

export function GalleryFront() {
  useGalleryTitle("front");
  return <GalleryHome />;
}

export function GalleryFrontSelf() {
  useGalleryTitle("front-self");
  return (
    <>
      <GalleryQuerySync query="for=self" />
      <GalleryHome />
    </>
  );
}

export function GalleryFrontPanel() {
  useGalleryTitle("front-panel");
  return <GalleryHome initialPanel="email" />;
}

export function GalleryFrontPanelCode() {
  useGalleryTitle("front-panel-code");
  return <GalleryHome initialPanel="code" />;
}

export function GalleryFrontWhoFamily() {
  useGalleryTitle("front-who-family");
  return <GalleryHome initialPanel="who-family" />;
}

export function GalleryFrontWhoClients() {
  useGalleryTitle("front-who-clients");
  return <GalleryHome initialPanel="who-clients" />;
}

export function GalleryProfessionalSetup() {
  useGalleryTitle("professional-setup");
  return (
    <div className="min-h-dvh bg-paper px-4 py-12">
      <div className="mx-auto w-full max-w-[560px]">
        <ProfessionalSetupForm
          defaultName="Maya"
          practiceAreaOptions={[{ packId: "area-one", label: "Area one", description: "A practice area." }]}
          editions={[{ packId: "area-one", example: "sample-pack", practiceAreas: ["area-one"] }]}
        />
      </div>
    </div>
  );
}

export function GalleryExampleHive() {
  useGalleryTitle("example-hive");
  return <ExampleHive packId="sample-pack" title="Example" pages={[]} />;
}

export function GallerySignInEmail() {
  useGalleryTitle("sign-in-email");
  return (
    <GalleryFrame>
      <SignInFlow nextPath="/hives" startClients={false} createAccount={false} />
    </GalleryFrame>
  );
}

export function GallerySignInPrefill() {
  useGalleryTitle("sign-in-prefill");
  return (
    <GalleryFrame>
      <SignInFlow
        nextPath="/hives"
        startClients
        createAccount
        prefillEmail="Dana@Firm.example"
      />
    </GalleryFrame>
  );
}

export function GallerySignInCode() {
  useGalleryTitle("sign-in-code");
  return (
    <GalleryFrame>
      <GallerySignInCodeStep />
    </GalleryFrame>
  );
}

export function GallerySignInError() {
  useGalleryTitle("sign-in-error");
  return (
    <GalleryFrame>
      <SignInFlow
        nextPath="/hives"
        startClients={false}
        createAccount={false}
        linkError="That sign-in link has expired. Request a new code."
      />
    </GalleryFrame>
  );
}

export function GalleryHivesFirm() {
  return (
    <GalleryHivesShell titleSlug="hives-firm">
      <MyHivesPanel
        initialHives={GALLERY_FIRM_HIVES}
        summaries={GALLERY_FIRM_SUMMARIES}
        startingView="clients"
        showFirmRail
        viewerUserId={GALLERY_STAFF_ID}
      />
    </GalleryHivesShell>
  );
}

export function GalleryHivesMine() {
  return (
    <GalleryHivesShell titleSlug="hives-mine">
      <GalleryQuerySync query="queue=mine" />
      <MyHivesPanel
        initialHives={GALLERY_FIRM_HIVES}
        summaries={GALLERY_FIRM_SUMMARIES}
        startingView="clients"
        showFirmRail
        viewerUserId={GALLERY_STAFF_ID}
      />
    </GalleryHivesShell>
  );
}

export function GalleryHivesFindNone() {
  return (
    <GalleryHivesShell titleSlug="hives-find-none" initialQuery="Zelda">
      <MyHivesPanel
        initialHives={GALLERY_FIRM_HIVES}
        summaries={GALLERY_FIRM_SUMMARIES}
        startingView="clients"
        showFirmRail
        viewerUserId={GALLERY_STAFF_ID}
      />
    </GalleryHivesShell>
  );
}

export function GalleryHivesFirstVisit() {
  return (
    <GalleryHivesShell titleSlug="hives-first-visit">
      <MyHivesPanel initialHives={[]} summaries={{}} startingView="clients" showFirmRail viewerUserId={GALLERY_STAFF_ID} />
    </GalleryHivesShell>
  );
}

export function GalleryHivesMixed() {
  return (
    <GalleryHivesShell titleSlug="hives-mixed">
      <MyHivesPanel
        initialHives={GALLERY_MIXED_HIVES}
        summaries={GALLERY_MIXED_SUMMARIES}
        startingView="clients"
        showFirmRail
        viewerUserId={GALLERY_STAFF_ID}
        firmName="Example firm"
        personLine="Priya Shah"
      />
    </GalleryHivesShell>
  );
}

export function GalleryHivesOwn() {
  return (
    <GalleryHivesShell titleSlug="hives-own" account={OWN_ACCOUNT}>
      <MyHivesPanel
        initialHives={GALLERY_OWN_HIVES}
        summaries={GALLERY_OWN_SUMMARIES}
        startingView="own"
        viewerUserId={GALLERY_CLIENT_ID}
      />
    </GalleryHivesShell>
  );
}

export function GalleryHivesError() {
  return (
    <GalleryHivesShell titleSlug="hives-error">
      <MyHivesPanel
        initialHives={[]}
        initialError={{ message: "Could not load your hives.", correlationId: "abcd1234-0000-4000-8000-000000000000" }}
        summaries={{}}
        startingView="clients"
        showFirmRail
        viewerUserId={GALLERY_STAFF_ID}
      />
    </GalleryHivesShell>
  );
}

export function GalleryHomeStaffChat() {
  return (
    <GalleryHiveChrome titleSlug="home-staff-chat" assistantPage={GALLERY_ASK_STAFF_PAGE}>
      <HiveHome {...galleryStaffHome()} />
    </GalleryHiveChrome>
  );
}

export function GalleryHomeStaffPeople() {
  return (
    <GalleryHiveChrome titleSlug="home-staff-people">
      <GalleryQuerySync query="side=people" />
      <HiveHome {...galleryStaffHome()} />
    </GalleryHiveChrome>
  );
}

export function GalleryHomeStaffClientQuestions() {
  return (
    <GalleryHiveChrome
      titleSlug="home-staff-client-questions"
      assistantPage={GALLERY_ASK_STAFF_READONLY_PAGE}
      initialClientAssistant={{ ok: true, page: GALLERY_ASK_CLIENT_PAGE }}
    >
      <GalleryReadClientQuestions />
      <HiveHome {...galleryStaffHome()} />
    </GalleryHiveChrome>
  );
}

export function GalleryHomeNarrowAskbar() {
  return (
    <GalleryHiveChrome titleSlug="home-narrow-askbar" assistantPage={GALLERY_ASK_EMPTY_PAGE}>
      <HiveHome {...galleryStaffHome()} />
    </GalleryHiveChrome>
  );
}

export function GalleryChatSheetClient() {
  return (
    <GalleryHiveChrome
      titleSlug="chat-sheet-client"
      clientViewer
      assistantPage={GALLERY_ASK_CLIENT_PAGE}
      account={OWN_ACCOUNT}
    >
      <GalleryClickOnMount testId="client-home-ask" />
      <ClientHome
        hiveId={GALLERY_HIVE_ID}
        hiveTitle={GALLERY_HIVE.name}
        staffDisplayName="Priya Shah"
        staffTitle="Onboarding associate"
        assistantName={GALLERY_ASSISTANT_NAME}
        checklist={CLIENT_CHECKLIST}
        progress={{ in: 6, total: 9 }}
        openItems={MEDICAID_FINDINGS.otherOpenItems}
        initialDocuments={medicaidDocuments() as never}
        acceptedStudyRevisionId="rev-gallery"
        initialPeople={{ ok: true, page: GALLERY_PEOPLE_CLIENT_PAGE }}
        currentUserId={GALLERY_CLIENT_ID}
        hiveFirmId={GALLERY_HIVE.firmId ?? null}
        loadError={null}
        view={MEDICAID_FINDINGS.view}
        sources={MEDICAID_FINDINGS.sources}
        canonicalStudy={MEDICAID_FINDINGS.canonicalStudy}
        coverageGaps={MEDICAID_FINDINGS.coverageGaps}
        topics={MEDICAID_FINDINGS.topics}
        documentPages={MEDICAID_FINDINGS.documentPages}
      />
    </GalleryHiveChrome>
  );
}

function EvidenceAskGallery() {
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("source", "f1@m1:1");
    window.history.replaceState(null, "", url.toString());
  }, []);

  useEffect(() => {
    const openTimer = window.setTimeout(() => {
      document.querySelector<HTMLElement>('[data-testid="source-ref"]')?.click();
    }, 700);
    const askTimer = window.setTimeout(() => {
      document.querySelector<HTMLElement>('[data-testid="evidence-ask-assistant"]')?.click();
    }, 1300);
    return () => {
      window.clearTimeout(openTimer);
      window.clearTimeout(askTimer);
    };
  }, []);

  return (
    <GalleryHiveChrome titleSlug="evidence-ask-page">
      <HiveHome {...galleryStaffHome()} />
    </GalleryHiveChrome>
  );
}

export function GalleryEvidenceAskPage() {
  return <EvidenceAskGallery />;
}

export function GalleryHomeAssistantOff() {
  return (
    <GalleryHiveChrome titleSlug="home-assistant-off" assistantRepliesOn={false}>
      <HiveHome {...galleryStaffHome()} />
    </GalleryHiveChrome>
  );
}