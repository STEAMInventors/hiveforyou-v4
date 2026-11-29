import { describe, expect, it } from "vitest";

import { studyDocumentChangeCount, studyRebuildReasonLine, studyRebuildReasons } from "./study-rebuild-reasons";

const DOC = { id: "doc-1", sha256: "sha256:aa" };

describe("studyRebuildReasons", () => {
  it("returns NO_STUDY when nothing has been accepted", () => {
    expect(studyRebuildReasons({ hasAcceptedStudy: false })).toEqual(["NO_STUDY"]);
  });

  it("names a replaced, added, or removed document", () => {
    expect(studyDocumentChangeCount([DOC], [{ ...DOC, sha256: "sha256:bb" }])).toBe(1);
    expect(studyDocumentChangeCount([DOC], [...[DOC], { id: "doc-2", sha256: "sha256:cc" }])).toBe(1);
    expect(studyDocumentChangeCount([DOC], [])).toBe(1);
    const reasons = studyRebuildReasons({
      hasAcceptedStudy: true,
      revision: { documents: [DOC] },
      current: { documents: [] },
    });
    expect(reasons).toEqual(["DOCUMENTS_CHANGED"]);
    expect(studyRebuildReasonLine(reasons, 2)).toBe("2 documents changed since this study");
  });

  it("names a changed request, a newer pack, a newer reading, and a failed attempt", () => {
    expect(
      studyRebuildReasons({
        hasAcceptedStudy: true,
        revision: { intentSnapshotDigest: "sha256:a", packVersion: "0.5.2", promptDigest: "sha256:old" },
        current: { intentSnapshotDigest: "sha256:b", newestPackVersion: "0.5.3", promptDigest: "sha256:new" },
      }),
    ).toEqual(["REQUEST_CHANGED", "PACK_UPDATED", "ENGINE_UPDATED"]);
    expect(studyRebuildReasonLine(["PACK_UPDATED"])).toBe("A newer version of the review guide is available");
    expect(studyRebuildReasonLine(["ENGINE_UPDATED"])).toBe("HiveForYou's reading has improved since this study");
    expect(studyRebuildReasonLine(["REQUEST_CHANGED"])).toBe("The request changed since this study");
    expect(studyRebuildReasons({ hasAcceptedStudy: true, latestAttemptFailed: true })).toEqual(["LAST_FAILED"]);
    expect(studyRebuildReasonLine(["LAST_FAILED"])).toBe("The last reading did not finish");
  });

  it("leaves out a reason whose stored value is missing", () => {
    expect(
      studyRebuildReasons({
        hasAcceptedStudy: true,
        revision: { promptDigest: null, intentSnapshotDigest: "", packVersion: null, documents: null },
        current: { promptDigest: "sha256:new", intentSnapshotDigest: "sha256:b", newestPackVersion: "0.5.3", documents: [DOC] },
      }),
    ).toEqual([]);
    expect(studyRebuildReasonLine([])).toBe("This study is up to date with your documents.");
  });
});
