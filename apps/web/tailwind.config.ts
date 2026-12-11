import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";

/** Alpha 1 is 100%, so a class with no slash stays the same colour. */
const tone = (v: string) => `color-mix(in srgb, var(${v}) calc(<alpha-value> * 100%), transparent)`;

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          DEFAULT: tone("--color-ink"),
          "2": tone("--color-ink-2"),
          "3": tone("--color-ink-3"),
        },
        line: {
          DEFAULT: tone("--color-line"),
          strong: tone("--color-line-strong"),
        },
        paper: tone("--color-paper"),
        hover: tone("--color-hover"),
        "page-warm": tone("--color-page-warm"),
        cite: {
          DEFAULT: tone("--color-cite"),
          ring: tone("--color-cite-ring"),
        },
        blue: {
          DEFAULT: tone("--color-blue"),
          deep: tone("--color-blue-deep"),
          "deep-muted": tone("--color-blue-deep-muted"),
          wash: tone("--color-blue-wash"),
          press: tone("--color-blue-press"),
        },
        coral: {
          DEFAULT: tone("--color-coral"),
          deep: tone("--color-coral-deep"),
          wash: tone("--color-coral-wash"),
          border: tone("--color-coral-border"),
        },
        honey: {
          DEFAULT: tone("--color-honey"),
          deep: tone("--color-honey-deep"),
          wash: tone("--color-honey-wash"),
          chip: tone("--color-honey-chip"),
          "chip-border": tone("--color-honey-chip-border"),
          "chip-hover": tone("--color-honey-chip-hover"),
        },
        leaf: {
          DEFAULT: tone("--color-leaf"),
          deep: tone("--color-leaf-deep"),
          wash: tone("--color-leaf-wash"),
        },
        mist: tone("--color-mist"),
        field: tone("--color-field"),
        canvas: tone("--color-canvas"),
        review: { bg: "var(--review-bg)", fg: "var(--review-fg)", dot: "var(--review-dot)" },
        todo: { bg: "var(--todo-bg)", fg: "var(--todo-fg)" },
        error: { bg: "var(--error-bg)", fg: "var(--error-fg)" },
        needs: { bg: "var(--needs-bg)", fg: "var(--needs-fg)" },
        changed: { bg: "var(--changed-bg)", fg: "var(--changed-fg)" },
        missing: { bg: "var(--missing-bg)", fg: "var(--missing-fg)" },
        checked: { bg: "var(--checked-bg)", fg: "var(--checked-fg)" },
      },
      fontFamily: {
        sans: ["var(--font-dm-sans)", "var(--font-ui)"],
        brand: ["var(--font-outfit)", "var(--font-brand)"],
        quote: ["var(--font-source-serif)", "var(--font-quote)"],
        mono: ["var(--font-jetbrains-mono)", "var(--font-ref)"],
      },
      fontSize: {
        title: ["28px", { lineHeight: "1.15", letterSpacing: "-0.02em" }],
        "title-sm": ["24px", { lineHeight: "1.15", letterSpacing: "-0.02em" }],
        state: ["23px", { lineHeight: "1.35", letterSpacing: "-0.02em" }],
        evidence: ["21px", { lineHeight: "1.4" }],
        section: ["17px", { lineHeight: "1.3", letterSpacing: "-0.015em" }],
        topic: ["13.5px", { lineHeight: "1.4" }],
        item: ["14.5px", { lineHeight: "1.45" }],
        body: ["14.5px", { lineHeight: "1.55" }],
        message: ["14px", { lineHeight: "1.55" }],
        meta: ["12.5px", { lineHeight: "1.5" }],
        label: ["12.5px", { lineHeight: "1.4" }],
        small: ["14px", { lineHeight: "1.55" }],
        caption: ["12.5px", { lineHeight: "1.4" }],
      },
      borderRadius: {
        control: "var(--r-control)",
        button: "var(--r-button)",
        surface: "var(--r-surface)",
        input: "var(--r-input)",
        popover: "var(--r-popover)",
        chip: "var(--r-chip)",
        ref: "var(--r-ref)",
        tag: "var(--r-tag)",
        sheet: "var(--r-sheet)",
        paper: "var(--r-paper)",
        page: "var(--r-page)",
        pill: "var(--r-pill)",
      },
      boxShadow: {
        lift: "var(--shadow-lift)",
        pop: "var(--shadow-pop)",
        popover: "var(--shadow-pop)",
        focus: "var(--shadow-focus)",
        rest: "var(--shadow-rest)",
        paper: "var(--shadow-paper)",
      },
      maxWidth: {
        content: "1240px",
        "col-read": "760px",
        "col-wide": "1040px",
        convo: "400px",
        prose: "68ch",
      },
      width: {
        convo: "400px",
      },
      height: {
        top: "var(--top-h)",
        "top-sm": "var(--top-h-sm)",
      },
    },
  },
  // A screen value that is an object turns off Tailwind's min-* and max-* variants.
  plugins: [
    plugin(({ addVariant }) => {
      addVariant("touch", "@media (pointer: coarse)");
    }),
  ],
};

export default config;