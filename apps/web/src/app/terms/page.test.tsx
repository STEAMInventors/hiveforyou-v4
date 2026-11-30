// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LEGAL_UPDATED, TERMS_COPY } from "@/content/legal";

import TermsPage from "./page";

describe("terms page", () => {
  it("renders the terms, every section, and the questions fallback", () => {
    render(<TermsPage />);
    expect(screen.getByRole("heading", { level: 1, name: TERMS_COPY.title })).toBeTruthy();
    expect(screen.getByText(`Last updated ${LEGAL_UPDATED}`)).toBeTruthy();
    expect(screen.getByRole("heading", { name: TERMS_COPY.importantTitle })).toBeTruthy();
    for (const section of TERMS_COPY.sections) {
      expect(screen.getByRole("heading", { name: section.title })).toBeTruthy();
    }
    expect(screen.getByRole("heading", { name: TERMS_COPY.questionsTitle })).toBeTruthy();
    expect(screen.getByText(/Reply to any email we send you\./)).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Privacy" }).every((link) => link.getAttribute("href") === "/privacy")).toBe(true);
    expect(screen.getByRole("link", { name: "Home" }).getAttribute("href")).toBe("/");
  });
});
