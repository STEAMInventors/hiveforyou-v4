import postcss from "postcss";
import tailwindcss from "tailwindcss";
import { describe, expect, it } from "vitest";

import config from "../tailwind.config";

function rule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`${escaped}\\s*\\{[^}]*\\}`));
  return match?.[0] ?? "";
}

describe("brand colour opacity", () => {
  it("emits color-mix for faded classes, and full colour when alpha is 1", async () => {
    const result = await postcss([
      tailwindcss({
        ...config,
        content: [{ raw: "bg-ink bg-ink/40 bg-paper/90 focus:ring-blue/25", extension: "html" }],
      }),
    ]).process("@tailwind utilities;", { from: undefined });
    const css = result.css;
    for (const selector of [".bg-ink\\/40", ".bg-paper\\/90", ".focus\\:ring-blue\\/25:focus"]) {
      const block = rule(css, selector);
      expect(block, selector).toContain("color-mix");
    }
    const solid = rule(css, ".bg-ink");
    expect(solid).toContain("color-mix");
    expect(solid).toMatch(/--tw-bg-opacity:\s*1|calc\(1 \* 100%\)/);
    expect(rule(css, ".bg-ink\\/40")).toMatch(/0\.4/);
  });

  it("emits a coarse-pointer variant at 44px, after the base height", async () => {
    const result = await postcss([
      tailwindcss({
        ...config,
        content: [{ raw: "touch:min-h-[44px] touch:min-w-[44px] touch:h-[44px] h-10 min-[760px]:h-10", extension: "html" }],
      }),
    ]).process("@tailwind utilities;", { from: undefined });
    const css = result.css;
    const touchAt = css.indexOf("@media (pointer: coarse)");
    expect(touchAt).toBeGreaterThan(-1);
    const touchCss = css.slice(touchAt);
    expect(touchCss).toContain("min-height: 44px");
    expect(touchCss).toContain("min-width: 44px");
    expect(css.indexOf(".h-10")).toBeGreaterThan(-1);
    expect(css.indexOf(".h-10")).toBeLessThan(touchAt);
    expect(css).toContain("@media (min-width: 760px)");
  });
});
