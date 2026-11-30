import { describe, expect, it, vi } from "vitest";

import { resumeGuestHive } from "@/components/hives/resume-guest-hive";
import { professionalLandingPath, exampleIdForPracticeAreas } from "@/lib/examples/example-landing";
import { validateProfessionalSetup } from "@/lib/auth/professional-setup";
import { entitlement } from "@/server/entitlements/entitlement";
import { refuseUnlessSynthetic } from "@/server/examples/synthetic-guard";
import { loadExampleSnapshot } from "@/server/examples/load-example";

vi.mock("@/server/observability/logger", () => ({
  emitStructuredEvent: vi.fn(),
}));

import { emitStructuredEvent } from "@/server/observability/logger";

describe("professional setup", () => {
  it("requires a firm name and a practice area or other text", () => {
    expect(validateProfessionalSetup({ name: "Ada", firmName: "", practiceAreas: [], otherText: "" })).toBe(
      "Enter your firm name.",
    );
    expect(validateProfessionalSetup({ name: "Ada", firmName: "North", practiceAreas: [], otherText: "" })).toBe(
      "Choose at least one practice area, or describe it under Other.",
    );
    expect(validateProfessionalSetup({ name: "Ada", firmName: "North", practiceAreas: ["area-one"], otherText: "" })).toBeNull();
    expect(validateProfessionalSetup({ name: "Ada", firmName: "North", practiceAreas: [], otherText: "Something else" })).toBeNull();
  });

  it("lands on the example of the first chosen area that has one", () => {
    const editions = [{ packId: "pack-a", example: "sample-pack", practiceAreas: ["area-one"] }];
    expect(professionalLandingPath(exampleIdForPracticeAreas(["area-one"], editions))).toBe("/examples/sample-pack");
    expect(professionalLandingPath(exampleIdForPracticeAreas(["area-two"], editions))).toBe("/hives/new-client");
  });
});

describe("example snapshots", () => {
  it("refuses a hive that is not synthetic", () => {
    expect(() => refuseUnlessSynthetic("real")).toThrow(/synthetic/);
    expect(() => refuseUnlessSynthetic(null)).toThrow(/synthetic/);
    expect(() => refuseUnlessSynthetic("synthetic")).not.toThrow();
  });

  it("uses the gallery stand-in when no snapshot has been exported", () => {
    const loaded = loadExampleSnapshot("sample-pack");
    expect(loaded.status).toBe("ready");
  });
});

describe("guest resume", () => {
  it("starts the analysis after the hive is created", async () => {
    const startAnalysis = vi.fn().mockResolvedValue(undefined);
    const result = await resumeGuestHive(
      {
        createHive: vi.fn().mockResolvedValue({ hive: { id: "hive-1" }, created: true }),
        createIntentRequest: vi.fn().mockResolvedValue({}),
        uploadFiles: vi.fn().mockResolvedValue({ allSettled: true }),
        startAnalysis,
      },
      {
        intentText: "Reconcile the statements",
        hiveRequestId: "11111111-1111-4111-8111-111111111111",
        intentRequestId: "22222222-2222-4222-8222-222222222222",
        files: [],
        onFileUpdate: () => undefined,
      },
    );
    expect(result).toEqual({ ok: true, hiveId: "hive-1", analysisStarted: true });
    expect(startAnalysis).toHaveBeenCalledWith("hive-1");
  });
});

describe("entitlement seam", () => {
  it("allows every feature and logs the check without a person", async () => {
    const features = [
      "second_hive",
      "export_pdf",
      "pro_report",
      "client_invite",
      "team_seat",
      "custom_pack",
      "pages_over_free_limit",
    ] as const;
    for (const feature of features) {
      await expect(entitlement({ id: "person-1" }, feature)).resolves.toEqual({ allowed: true });
    }
    const events = vi.mocked(emitStructuredEvent).mock.calls.map((call) => call[0]);
    expect(events).toHaveLength(features.length);
    for (const event of events) {
      expect(event.eventName).toBe("entitlement.check");
      expect(JSON.stringify(event)).not.toContain("person-1");
    }
  });
});
