// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { HiveBoardModel } from "@hiveforyou/contracts";

import { AuditTrailPageView } from "./AuditTrailPageView";

const HIVE = "11111111-1111-4111-8111-111111111111";

const board = {
  kicker: "",
  headline: "",
  progress: null,
  needs: [],
  next: null,
  checklist: [],
  activity: [{ at: "2026-12-01T16:00:00.000Z", atLabel: "Dec 1", actor: "You", text: "added a file" }],
  readiness: [],
  checklistNote: "",
} satisfies HiveBoardModel;

afterEach(cleanup);

describe("Audit trail actor filter", () => {
  it("shows that person's activity and not You", () => {
    render(
      <AuditTrailPageView
        hiveId={HIVE}
        entries={[]}
        revisions={[]}
        board={board}
        assistantName="HiveForYou"
        actorFilter={{ name: "Pat Price", clearHref: `/hives/${HIVE}/audit` }}
        personActivity={[{ at: "2026-12-06T16:00:00.000Z", atLabel: "Dec 6", actor: "Pat Price", text: "sent you a message" }]}
      />,
    );
    const filter = screen.getByTestId("audit-actor-filter");
    expect(filter.textContent).toMatch(/Showing Pat Price's activity/);
    expect(screen.getByRole("link", { name: "Show everyone" }).getAttribute("href")).toBe(`/hives/${HIVE}/audit`);
    const activity = screen.getByTestId("audit-activity");
    expect(activity.textContent).toMatch(/Pat Price sent you a message/);
    expect(activity.textContent).not.toMatch(/\bYou\b/);
  });
});
