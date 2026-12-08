import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  buildFindingsOpenItems,
  buildHiveBoard,
  buildStudyView,
  CANONICAL_STUDY_SCHEMA,
  type CanonicalStudy,
  domainPackToLegacyPack,
  type Pack,
  reconcilePackDocumentGaps,
} from "@hiveforyou/contracts";

import { loadApprovedEdition } from "@/server/workflow/domain-pack-selection";

import { flagsFromDocumentRows, normalizePaperTitle, parentGaps, parentGapSteps, parentOverviewSentence } from "./parent-overview";

const ROOT = resolve(import.meta.dirname, "../../../..");
const PACK_ID = `${"i"}ep-us-federal`;
const PACK_VERSION = "0.6.2";

function unsettledStudy(pack: Pack): CanonicalStudy {
  return {
    schema: CANONICAL_STUDY_SCHEMA,
    domainLabel: "case",
    spineSource: null,
    documents: [],
    spine: [],
    outsideSpine: [],
    conflicts: [],
    timeline: [],
    gaps: [],
    checklist: pack.checks.map((check) => ({
      checkId: check.id,
      verdict: "NOT_SHOWN" as const,
      factIds: [] as string[],
      note: "",
    })),
  };
}

describe("parent overview on a published pack study", () => {
  it("classifies every missing open item and leaves nothing inside the papers", () => {
    const loaded = loadApprovedEdition(PACK_ID, PACK_VERSION, ROOT);
    if (!loaded) throw new Error(`published pack ${PACK_VERSION} missing`);
    const pack = domainPackToLegacyPack(loaded.source);
    const { study } = reconcilePackDocumentGaps(unsettledStudy(pack), pack);
    const { view } = buildStudyView(study, { sections: [], blocks: [], components: [] }, [], {}, {
      pack,
      reportAudience: "customer",
    });
    const openItems = buildFindingsOpenItems(view, study);
    const board = buildHiveBoard(
      {
        hiveName: "Case file",
        hiveKind: "own",
        documentsPath: "/hives/x/documents",
        studyPath: "/hives/x/study",
        reportsPath: "/hives/x/reports",
        documentCount: 1,
        documentsReadCount: 1,
        documentsNotInStudyCount: 0,
        readingInProgress: false,
        readingProgressText: null,
        unreadableDocuments: [],
        canonicalStudy: study,
        studyRevisionNumber: 1,
        hasSucceededReport: true,
        latestReportAudience: "CUSTOMER",
        latestReportFinishedAt: "2026-12-08T12:00:00.000Z",
        storedEvents: [],
      },
      "2026-12-08",
    );
    const requestList = view.components.find((entry) => entry.name === "DocumentRequestList");
    const steps = parentGapSteps(
      openItems
        .filter((item) => item.kind === "missing")
        .map((item) => ({ id: item.id, kind: item.kind, title: item.title })),
      {
        gaps: study.gaps.map((gap) => ({
          id: gap.id,
          title: gap.title,
          kind: gap.kind,
          holderType: gap.holderType,
          when: gap.when,
        })),
        requests: (requestList?.items ?? []).map((item) => ({
          id: item.id,
          title: item.title,
          kind: item.kind,
          holderType: item.holderType,
          when: item.when ?? null,
          requestMode: item.customerRequest?.mode ?? null,
        })),
        packRows: pack.documentsUsuallyNeeded.map((row) => ({
          document: row.document,
          plainLabel: row.plainLabel,
          aliases: row.aliases,
          gapKind: row.gapKind,
          holderType: row.holderType,
          when: row.when,
          mode: row.customerRequest?.mode ?? null,
        })),
      },
    );
    const flags = flagsFromDocumentRows(
      pack.documentsUsuallyNeeded.map((row) => ({
        document: row.document,
        plainLabel: row.plainLabel,
        aliases: row.aliases,
        mode: row.customerRequest?.mode ?? null,
      })),
    );
    const gaps = parentGaps(
      steps,
      board.checklist.map((item) => ({ id: item.gapId, title: item.title, status: item.status })),
      flags,
    );
    const trace = gaps.trace;
    const accounted =
      trace.matchedChecklist +
      trace.futureOrNotDue +
      trace.courtOrNever +
      trace.requestAdded +
      trace.knownPaper +
      trace.optional +
      trace.unknown;
    expect(accounted).toBe(trace.missingOpenItems);
    expect(gaps.missingInside).toEqual([]);
    const sentence = parentOverviewSentence({
      reading: false,
      documentsDone: 0,
      documentsTotal: 0,
      paperCount: 1,
      missingInside: gaps.missingInside.length,
      toReview: openItems.filter((item) => item.kind === "needs").length,
      papersToCome: gaps.papersToCome.length,
    });
    const checklist = board.checklist.map((item) => ({ id: item.gapId, title: item.title, status: item.status }));
    const flagOf = (title: string) => flags?.byKey[normalizePaperTitle(title)];
    const notIn = checklist.filter((item) => item.status === "not_in");
    expect({
      trace,
      papersToCome: gaps.papersToCome.length,
      mightHelp: gaps.mightHelp.length,
      sentence,
      checklist: checklist.length,
      notIn: notIn.length,
      notInRequired: notIn.filter((item) => flagOf(item.title) !== "optional" && flagOf(item.title) !== "skip").length,
      notInOptional: notIn.filter((item) => flagOf(item.title) === "optional").length,
      notInSkip: notIn.filter((item) => flagOf(item.title) === "skip").length,
      gapCount: study.gaps.length,
      requestCount: requestList?.items.length ?? 0,
    }).toEqual({
      trace: {
        missingOpenItems: 68,
        matchedChecklist: 68,
        futureOrNotDue: 0,
        courtOrNever: 0,
        requestAdded: 0,
        knownPaper: 0,
        optional: 0,
        unknown: 0,
      },
      papersToCome: 24,
      mightHelp: 6,
      sentence: "Your papers are read. 24 papers we'd expect aren't here yet.",
      checklist: 34,
      notIn: 34,
      notInRequired: 24,
      notInOptional: 6,
      notInSkip: 4,
      gapCount: 34,
      requestCount: 34,
    });
  });
});
