// @vitest-environment jsdom
import { SOURCE_FILE_ACCEPT } from "@hiveforyou/contracts";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { COMPOSER_EXAMPLE_INTERVAL_MS, COMPOSER_EXAMPLES } from "@/content/front-page";

import { HiveComposer, type HiveComposerProps } from "./HiveComposer";
import { MAX_FILES_PER_BATCH, toSelectedSourceFiles, type SelectedSourceFile } from "./hives/source-file-upload";

function nextPlaceholder(placeholder: string): string {
  const index = COMPOSER_EXAMPLES.findIndex((item) => placeholder === `e.g. ${item}`);
  if (index < 0) throw new Error(`Unexpected placeholder: ${placeholder}`);
  const next = COMPOSER_EXAMPLES[(index + 1) % COMPOSER_EXAMPLES.length]!;
  return `e.g. ${next}`;
}

function Harness({
  presentation = "landing",
  busy = false,
  intentError = null,
  onSubmit = () => {},
}: {
  presentation?: HiveComposerProps["presentation"];
  busy?: boolean;
  intentError?: string | null;
  onSubmit?: () => void;
}) {
  const [intentText, setIntentText] = useState("");
  const [files, setFiles] = useState<SelectedSourceFile[]>([]);
  return (
    <HiveComposer
      presentation={presentation}
      intentText={intentText}
      files={files}
      busy={busy}
      intentError={intentError}
      onIntentTextChange={setIntentText}
      onAddFiles={(picked) => {
        setFiles((current) => [...current, ...toSelectedSourceFiles(picked)].slice(0, MAX_FILES_PER_BATCH));
      }}
      onRemoveFile={(key) => setFiles((current) => current.filter((item) => item.key !== key))}
      onSubmit={onSubmit}
    />
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("landing composer", () => {
  it("adds files from the + button inside the box", () => {
    render(<Harness />);
    const add = screen.getByRole("button", { name: "Add documents" });
    expect(add.getAttribute("title")).toBe("Add documents");
    expect(add.className).toContain("h-[44px]");
    expect(add.className).toContain("w-[44px]");
    expect(add.className).toContain("rounded-full");
    expect(add.className).toContain("border-line");
    expect(add.className).toContain("bg-paper");
    expect(add.querySelector("svg")?.getAttribute("width")).toBe("20");
    expect(add.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    const box = add.closest("[data-front-start]");
    if (!box) throw new Error("Add documents is outside the composer");
    const input = box.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.multiple).toBe(true);
    expect(input.accept).toBe(SOURCE_FILE_ACCEPT);
    const file = new File(["%PDF"], "notice.pdf", { type: "application/pdf" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(input.value).toBe("");
    const chips = screen.getByRole("list", { name: "Attached documents" });
    expect(box.contains(chips)).toBe(true);
    expect(screen.getByText("notice.pdf")).toBeTruthy();
  });

  it("turns the box blue while a file is dragged over it", () => {
    const onAddFiles = vi.fn();
    render(
      <HiveComposer
        presentation="landing"
        intentText=""
        files={[]}
        onIntentTextChange={() => {}}
        onAddFiles={onAddFiles}
        onRemoveFile={() => {}}
        onSubmit={() => {}}
      />,
    );
    const box = document.querySelector("[data-front-start]") as HTMLElement;
    const file = new File(["%PDF"], "drop.pdf", { type: "application/pdf" });
    fireEvent.dragOver(box);
    expect(box.querySelector(".bg-blue-wash")).toBeTruthy();
    fireEvent.drop(box, { dataTransfer: { files: [file] } });
    expect(onAddFiles).toHaveBeenCalledWith([file]);
    fireEvent.dragLeave(box, { relatedTarget: document.body });
    expect(box.querySelector(".bg-blue-wash")).toBeNull();
  });

  it("keeps the four-colour ring on, and uses coral when the intent is refused", () => {
    const { rerender } = render(<Harness />);
    expect(document.querySelector(".ring-brand")).toBeTruthy();
    expect(document.querySelector(".ring-brand-focus")).toBeNull();
    expect(document.querySelector(".ring-brand-on")).toBeNull();
    rerender(<Harness intentError="Describe what you're trying to get done." />);
    expect(document.querySelector(".ring-brand-on")).toBeNull();
    expect(document.querySelector(".ring-brand-invalid")).toBeTruthy();
  });

  it("disables add when the batch is full or the composer is busy", () => {
    const files = Array.from({ length: MAX_FILES_PER_BATCH }, (_, index) => ({
      key: `k${index}`,
      file: new File(["x"], `f${index}.pdf`, { type: "application/pdf" }),
      clientRequestId: `c${index}`,
      state: "ready" as const,
      message: null,
    }));
    const props = {
      presentation: "landing" as const,
      intentText: "",
      onIntentTextChange: () => {},
      onAddFiles: () => {},
      onRemoveFile: () => {},
      onSubmit: () => {},
    };
    const { rerender } = render(<HiveComposer {...props} files={files} />);
    expect((screen.getByRole("button", { name: "Add documents" }) as HTMLButtonElement).disabled).toBe(true);
    rerender(<HiveComposer {...props} files={[]} busy />);
    expect((screen.getByRole("button", { name: "Add documents" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("submits on Enter and keeps Shift+Enter as a new line", () => {
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);
    const input = screen.getByLabelText("Describe your situation");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("lines the example overlay up with the textarea text", () => {
    render(<Harness />);
    const overlay = document.querySelector("[data-example-overlay]");
    expect(overlay?.classList.contains("left-[18px]")).toBe(true);
    expect(overlay?.classList.contains("right-[18px]")).toBe(true);
    expect(overlay?.classList.contains("inset-0")).toBe(false);
  });

  it("rotates the example after 35 seconds, and pauses while focused or filled", () => {
    vi.useFakeTimers();
    render(<Harness />);
    const input = screen.getByLabelText("Describe your situation") as HTMLTextAreaElement;
    const first = input.placeholder;
    expect(first.startsWith("e.g. ")).toBe(true);
    expect(document.querySelector("[data-example-overlay]")?.getAttribute("aria-hidden")).toBe("true");
    expect(document.querySelector("[data-example-overlay]")?.getAttribute("aria-live")).toBeNull();
    expect(document.querySelector("[data-example-overlay]")?.className).toContain("pointer-events-none");
    expect(document.querySelector("[data-example-overlay]")?.className).toContain("example-fade");

    act(() => {
      vi.advanceTimersByTime(COMPOSER_EXAMPLE_INTERVAL_MS - 1);
    });
    expect(input.placeholder).toBe(first);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    const second = nextPlaceholder(first);
    expect(input.placeholder).toBe(second);

    fireEvent.focus(input);
    act(() => {
      vi.advanceTimersByTime(COMPOSER_EXAMPLE_INTERVAL_MS);
    });
    expect(input.placeholder).toBe(second);

    fireEvent.change(input, { target: { value: "A letter from my landlord." } });
    fireEvent.blur(input);
    act(() => {
      vi.advanceTimersByTime(COMPOSER_EXAMPLE_INTERVAL_MS * 2);
    });
    expect(input.placeholder).toBe(second);

    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    act(() => {
      vi.advanceTimersByTime(COMPOSER_EXAMPLE_INTERVAL_MS);
    });
    expect(input.placeholder).toBe(nextPlaceholder(second));
  });

  it("changes the example without a fade when motion is reduced", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        matches: String(query).includes("prefers-reduced-motion"),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    vi.useFakeTimers();
    render(<Harness />);
    const input = screen.getByLabelText("Describe your situation") as HTMLTextAreaElement;
    const first = input.placeholder;
    expect(document.querySelector(".example-fade")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(COMPOSER_EXAMPLE_INTERVAL_MS);
    });
    expect(input.placeholder).toBe(nextPlaceholder(first));
    expect(document.querySelector(".example-fade")).toBeNull();
    expect(document.querySelector("[aria-live]")).toBeNull();
  });
});

describe("signed-in composer", () => {
  it("keeps its own add button and shows the ring only as part of the hive composer", () => {
    render(
      <HiveComposer
        intentText=""
        files={[]}
        onIntentTextChange={() => {}}
        onAddFiles={() => {}}
        onRemoveFile={() => {}}
        onSubmit={() => {}}
      />,
    );
    const attach = screen.getByRole("button", { name: "Attach documents" });
    expect(attach.className).not.toContain("rounded-full");
    expect(screen.queryByRole("button", { name: "Add documents" })).toBeNull();
    expect(document.querySelector(".ring-brand-on")).toBeNull();
    expect(document.querySelector(".hive-composer")).toBeTruthy();
    expect(document.querySelector(".ring-brand")).toBeNull();
    const input = screen.getByLabelText("What are you trying to get done?") as HTMLTextAreaElement;
    expect(input.placeholder).toBe("Describe your situation, then add whatever documents you have…");
    expect(screen.getByRole("button", { name: "Create Hive" })).toBeTruthy();
  });
});
