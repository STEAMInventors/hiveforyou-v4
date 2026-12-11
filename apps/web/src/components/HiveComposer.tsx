"use client";

import { INTENT_AUDIENCE_MAX_LENGTH, INTENT_TEXT_MAX_LENGTH } from "@hiveforyou/contracts";
import { useEffect, useId, useRef, useState } from "react";

import type { CreateHiveFailure } from "@/components/hives/create-hive-flow";
import { PRIMARY_BUTTON_CLASS } from "@/components/button-classes";
import { WarningIcon } from "@/components/ui/status-marks";
import { AddFilesButton, SelectedFileChips } from "@/components/hives/SourceFilePicker";
import {
  MAX_FILES_PER_BATCH,
  type SelectedSourceFile,
} from "@/components/hives/source-file-upload";
import { COMPOSER_EXAMPLE_INTERVAL_MS, COMPOSER_EXAMPLES, FRONT_PAGE_COPY } from "@/content/front-page";

const EXAMPLE_FADE_MS = 300;

function exampleAt(index: number): string {
  return COMPOSER_EXAMPLES[index] ?? COMPOSER_EXAMPLES[0];
}

/** Rotates the landing example. The server and the first client render stay on index 0. */
function useLandingExample(active: boolean, paused: boolean) {
  const [index, setIndex] = useState(0);
  const [overlayIndex, setOverlayIndex] = useState(0);
  const [fading, setFading] = useState(false);
  const [reduced, setReduced] = useState(false);
  const indexRef = useRef(0);
  const reducedRef = useRef(false);
  reducedRef.current = reduced;

  useEffect(() => {
    if (!active) return;
    const next = Math.floor(Math.random() * COMPOSER_EXAMPLES.length);
    indexRef.current = next;
    setIndex(next);
    setOverlayIndex(next);
  }, [active]);

  useEffect(() => {
    if (!active || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(media.matches);
    onChange();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [active]);

  useEffect(() => {
    if (!active || paused) {
      setFading(false);
      setOverlayIndex(indexRef.current);
      return;
    }
    let interval = 0;
    let fadeTimer = 0;

    const advance = () => {
      if (document.hidden) return;
      const next = (indexRef.current + 1) % COMPOSER_EXAMPLES.length;
      indexRef.current = next;
      setIndex(next);
      if (reducedRef.current) {
        setOverlayIndex(next);
        setFading(false);
        return;
      }
      setFading(true);
      window.clearTimeout(fadeTimer);
      fadeTimer = window.setTimeout(() => {
        setOverlayIndex(next);
        setFading(false);
      }, EXAMPLE_FADE_MS);
    };

    const arm = () => {
      window.clearInterval(interval);
      if (document.hidden) return;
      interval = window.setInterval(advance, COMPOSER_EXAMPLE_INTERVAL_MS);
    };

    const onVisibility = () => {
      if (document.hidden) {
        window.clearInterval(interval);
        window.clearTimeout(fadeTimer);
        setFading(false);
      } else {
        arm();
      }
    };

    arm();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(fadeTimer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [active, paused]);

  return { index, overlayIndex, fading, reduced };
}

const COUNTER_THRESHOLD = INTENT_TEXT_MAX_LENGTH - 200;

export type HiveComposerProps = {
  intentText: string;
  /** Optional: who the result is for, in the owner's words. */
  audience?: string;
  files: SelectedSourceFile[];
  intentError?: string | null;
  filesError?: string | null;
  failure?: CreateHiveFailure | null;
  busy?: boolean;
  /** The intent is already saved with the Hive and can no longer change. */
  intentLocked?: boolean;
  presentation?: "default" | "landing";
  onIntentTextChange: (value: string) => void;
  onAudienceChange?: (value: string) => void;
  onAddFiles: (files: File[]) => void;
  onRemoveFile: (key: string) => void;
  onSubmit: () => void;
  /** Quiet link beside Start on the signed-out composer. Wraps under Start on a narrow row. */
  clientsLink?: { label: string; onClick: () => void } | null;
};

export function HiveComposer({
  intentText,
  audience = "",
  files,
  intentError = null,
  filesError = null,
  failure = null,
  busy = false,
  intentLocked = false,
  presentation = "default",
  onIntentTextChange,
  onAudienceChange,
  onAddFiles,
  onRemoveFile,
  onSubmit,
  clientsLink = null,
}: HiveComposerProps) {
  const inputId = useId();
  const audienceId = useId();
  const hintId = useId();
  const intentErrorId = useId();
  const filesErrorId = useId();
  const [dragActive, setDragActive] = useState(false);
  const [exampleFocused, setExampleFocused] = useState(false);
  const examplePaused = exampleFocused || intentText.length > 0;
  const example = useLandingExample(presentation === "landing", examplePaused);
  const canAddFiles = !busy && files.length < MAX_FILES_PER_BATCH;
  const invalid = Boolean(intentError || filesError);

  const hint = intentLocked
    ? "What you need is saved with your Hive."
    : files.length === 0
      ? "Attach PDF, PNG, JPG or DOCX. Old, partial or out of order is fine."
      : "Old, partial or out of order is fine.";

  const describedBy = [hintId, intentError ? intentErrorId : null, filesError ? filesErrorId : null]
    .filter(Boolean)
    .join(" ");

  if (presentation === "landing") {
    return (
      <form
        noValidate
        aria-label="Start a Hive"
        aria-busy={busy || undefined}
        className="flex w-full flex-col gap-2 text-left"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) {
            void onSubmit();
          }
        }}
      >
        <div
          className={`ring-brand ring-brand-focus w-full ${invalid ? "ring-2 ring-coral-deep ring-offset-0" : ""}`}
          data-front-start
          onDragOver={(event) => {
            if (!canAddFiles) return;
            event.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setDragActive(false);
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragActive(false);
            const dropped = Array.from(event.dataTransfer.files);
            if (canAddFiles && dropped.length > 0) {
              onAddFiles(dropped);
            }
          }}
        >
          <div
            className={`flex flex-col gap-2 rounded-[14px] py-3 ${dragActive ? "bg-blue-wash" : "bg-paper"}`}
          >
            <div className="relative px-[18px]">
              <label htmlFor={inputId} className="sr-only">
                Describe your situation
              </label>
              <textarea
                id={inputId}
                rows={5}
                required
                value={intentText}
                maxLength={INTENT_TEXT_MAX_LENGTH}
                aria-invalid={intentError ? true : undefined}
                aria-describedby={describedBy || undefined}
                className={`min-h-[120px] w-full resize-none border-0 bg-transparent p-0 text-[16px] leading-[1.5] text-ink focus:outline-none focus:ring-0 focus-visible:outline-none ${
                  examplePaused ? "placeholder:text-ink-3" : "placeholder:text-transparent"
                }`}
                placeholder={`e.g. ${exampleAt(example.index)}`}
                onFocus={() => setExampleFocused(true)}
                onBlur={() => setExampleFocused(false)}
                onChange={(event) => onIntentTextChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              {examplePaused ? null : (
                <div
                  aria-hidden
                  data-example-overlay
                  className={`pointer-events-none absolute inset-y-0 left-[18px] right-[18px] overflow-hidden whitespace-pre-wrap break-words text-[16px] leading-[1.5] text-ink-3 ${
                    example.reduced ? "" : "example-fade"
                  } ${example.fading ? "opacity-0" : "opacity-100"}`}
                >
                  {`e.g. ${exampleAt(example.overlayIndex)}`}
                </div>
              )}
            </div>
            {files.length > 0 ? (
              <div className="px-[18px]">
                <SelectedFileChips files={files} onRemove={onRemoveFile} busy={busy} />
              </div>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-2 pl-1.5 pr-1.5">
              <AddFilesButton
                variant="icon"
                label={FRONT_PAGE_COPY.addDocuments}
                disabled={!canAddFiles}
                onAdd={onAddFiles}
              />
              <div className="flex flex-wrap items-center justify-end gap-3">
                {clientsLink ? (
                  <button
                    type="button"
                    className="inline-flex min-h-11 items-center text-[13px] font-medium text-ink-3 hover:underline"
                    onClick={clientsLink.onClick}
                  >
                    {clientsLink.label}
                  </button>
                ) : null}
                <button type="submit" disabled={busy} data-hero-start className={`${PRIMARY_BUTTON_CLASS} shrink-0`}>
                  Start
                </button>
              </div>
            </div>
          </div>
        </div>
        {intentError ? (
          <p id={intentErrorId} className="m-0 flex items-center justify-center gap-1.5 text-center text-[14px] text-error-fg" role="alert">
            <WarningIcon />
            {intentError}
          </p>
        ) : null}
        {filesError ? (
          <p id={filesErrorId} className="m-0 flex items-center justify-center gap-1.5 text-center text-[14px] text-error-fg" role="alert">
            <WarningIcon />
            {filesError}
          </p>
        ) : null}
        <p id={hintId} className="sr-only">
          Attach PDF, PNG, JPG or DOCX. Old, partial or out of order is fine.
        </p>
      </form>
    );
  }

  return (
    <form
      noValidate
      aria-label="Start a Hive"
      aria-busy={busy || undefined}
      className="flex w-full flex-col gap-2 text-left"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) {
          void onSubmit();
        }
      }}
    >
      {failure ? (
        <div
          role="alert"
          className="flex flex-col gap-1 rounded-button bg-error-bg px-3.5 py-2.5 text-[14px] text-error-fg"
        >
          <p className="m-0 flex items-center gap-1.5 font-semibold">
            <WarningIcon />
            {failure.headline}
          </p>
          <p className="m-0">{failure.message}</p>
          {failure.correlationId ? (
            <p className="m-0 font-mono text-[12px] opacity-80">
              Support reference: {failure.correlationId}
            </p>
          ) : null}
        </div>
      ) : null}

      <div
        className={`hive-composer box-border flex w-full flex-col gap-2.5 rounded-input border-2 bg-paper pb-3 pl-5 pr-4 pt-4 transition-colors ${
          dragActive
            ? "border-blue bg-blue-wash"
            : invalid
              ? "border-coral-deep"
              : "border-line"
        }`}
        onDragOver={(event) => {
          if (!canAddFiles) {
            return;
          }
          event.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDragActive(false);
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragActive(false);
          const dropped = Array.from(event.dataTransfer.files);
          if (canAddFiles && dropped.length > 0) {
            onAddFiles(dropped);
          }
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          What are you trying to get done?
        </label>
        <textarea
          id={inputId}
          rows={2}
          required
          readOnly={intentLocked}
          value={intentText}
          maxLength={INTENT_TEXT_MAX_LENGTH}
          aria-invalid={intentError ? true : undefined}
          aria-describedby={describedBy}
          className="w-full resize-none border-0 bg-transparent p-0 text-[18px] leading-[1.5] text-ink placeholder:text-ink-3 read-only:text-ink-2 focus:outline-none focus:ring-0 focus-visible:outline-none"
          placeholder="Describe your situation, then add whatever documents you have…"
          onChange={(event) => onIntentTextChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        {intentText.length > COUNTER_THRESHOLD ? (
          <span className="self-end text-[12.5px] text-ink-3" aria-live="polite">
            {intentText.length} / {INTENT_TEXT_MAX_LENGTH}
          </span>
        ) : null}

        {onAudienceChange ? (
          <div className="flex items-center gap-2 border-t border-line pt-2">
            <label htmlFor={audienceId} className="shrink-0 text-[13px] font-medium text-ink-2">
              For
            </label>
            <input
              id={audienceId}
              type="text"
              readOnly={intentLocked}
              value={audience}
              maxLength={INTENT_AUDIENCE_MAX_LENGTH}
              aria-label="Who is this for? (optional)"
              className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[14px] text-ink placeholder:text-ink-3 read-only:text-ink-2 focus:outline-none focus:ring-0 focus-visible:outline-none"
              placeholder="Who is this for? Optional, for example the vendor team or my accountant"
              onChange={(event) => onAudienceChange(event.target.value)}
            />
          </div>
        ) : null}

        <SelectedFileChips files={files} onRemove={onRemoveFile} busy={busy} />

        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="flex min-w-0 flex-1 basis-[200px] items-center gap-1.5">
            <AddFilesButton
              label="Attach documents"
              disabled={!canAddFiles}
              describedBy={hintId}
              onAdd={onAddFiles}
            />
            <p id={hintId} className="m-0 text-[13px] text-ink-3">
              {hint}
            </p>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="ml-auto inline-flex h-11 min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-button border-0 bg-blue-deep px-4 text-[14px] font-medium text-paper transition-colors hover:bg-blue-press disabled:cursor-not-allowed disabled:opacity-45 max-sm:w-full max-sm:justify-center min-[760px]:h-10 min-[760px]:min-h-10"
          >
            {busy ? "Creating Hive…" : "Create Hive"}
          </button>
        </div>
      </div>

      {intentError ? (
        <p id={intentErrorId} className="m-0 flex items-center gap-1.5 text-[14px] text-error-fg" role="alert">
          <WarningIcon />
          {intentError}
        </p>
      ) : null}
      {filesError ? (
        <p id={filesErrorId} className="m-0 flex items-center gap-1.5 text-[14px] text-error-fg" role="alert">
          <WarningIcon />
          {filesError}
        </p>
      ) : null}
    </form>
  );
}
