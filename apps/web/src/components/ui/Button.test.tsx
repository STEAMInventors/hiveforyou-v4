// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Button } from "./Button";

afterEach(cleanup);

describe("Button", () => {
  it("renders primary", () => {
    render(<Button>Send</Button>);
    expect(screen.getByRole("button", { name: "Send" }).className).toContain("bg-blue-deep");
  });

  it("renders an outline button in blue-deep on white", () => {
    render(<Button variant="outline">Invite a professional</Button>);
    const button = screen.getByRole("button", { name: "Invite a professional" });
    expect(button.className).toContain("border-blue-deep");
    expect(button.className).toContain("bg-paper");
    expect(button.className).toContain("text-blue-deep");
  });
});