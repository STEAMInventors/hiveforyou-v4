// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { AssistantReplyBody, parentReadableDates } from "./assistant-reply-body";

afterEach(() => cleanup());

describe("parentReadableDates", () => {
  it("writes a parent date and leaves a professional answer unchanged", () => {
    const text = "The IEP expired on 2025-11-11";
    expect(parentReadableDates(text)).toBe("The IEP expired on Nov 11, 2025");
    render(<AssistantReplyBody text={text} audience="parent" />);
    expect(screen.getByText("The IEP expired on Nov 11, 2025")).toBeTruthy();
    cleanup();
    render(<AssistantReplyBody text={text} audience="pro" />);
    expect(screen.getByText(text)).toBeTruthy();
  });

  it("formats a date-time and leaves an impossible date alone", () => {
    expect(parentReadableDates("Seen 2025-11-11T15:04:00Z")).toBe("Seen Nov 11, 2025");
    expect(parentReadableDates("Not a day: 2025-02-31")).toBe("Not a day: 2025-02-31");
  });
});
