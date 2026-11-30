// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PROFESSIONAL_SAVINGS_METRIC, professionalSavingsSentence } from "@/content/front-page";

import { ProfessionalSavingsLine } from "./ProfessionalSavingsLine";

describe("ProfessionalSavingsLine", () => {
  it("renders nothing while the metric is null", () => {
    const { container } = render(<ProfessionalSavingsLine metric={PROFESSIONAL_SAVINGS_METRIC} />);
    expect(container.textContent).toBe("");
    expect(screen.queryByText(/measured across/)).toBeNull();
  });

  it("renders the measured sentence when a metric is set", () => {
    const metric = { minutes: 12, hours: 4, cases: 30 };
    render(<ProfessionalSavingsLine metric={metric} />);
    expect(screen.getByText(professionalSavingsSentence(metric)!)).toBeTruthy();
  });
});
