// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LEGAL_CONTACT_EMAIL, LEGAL_UPDATED, PRIVACY_COPY } from "@/content/legal";

import PrivacyPage from "./page";

describe("privacy page", () => {
  it("renders the promise, every section, and the questions fallback", () => {
    render(<PrivacyPage />);
    expect(screen.getByRole("heading", { level: 1, name: PRIVACY_COPY.title })).toBeTruthy();
    expect(screen.getByText(`Last updated ${LEGAL_UPDATED}`)).toBeTruthy();
    expect(screen.getByRole("heading", { name: PRIVACY_COPY.summaryTitle })).toBeTruthy();
    for (const section of PRIVACY_COPY.sections) {
      expect(screen.getByRole("heading", { name: section.title })).toBeTruthy();
    }
    expect(screen.getByRole("heading", { name: PRIVACY_COPY.questionsTitle })).toBeTruthy();
    expect(LEGAL_CONTACT_EMAIL).toBe("");
    expect(screen.getByText(/Reply to any email we send you\./)).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Terms" }).every((link) => link.getAttribute("href") === "/terms")).toBe(true);
    expect(screen.getByRole("link", { name: "Home" }).getAttribute("href")).toBe("/");
  });
});
