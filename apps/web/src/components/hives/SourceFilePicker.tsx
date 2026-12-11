"use client";

import { SOURCE_FILE_ACCEPT } from "@hiveforyou/contracts";
import { useRef } from "react";

import { WarningIcon } from "@/components/ui/status-marks";
import { useImageCapture } from "@/lib/use-image-capture";

import type { SelectedSourceFile, SourceFileState } from "./source-file-upload";

const STATE_LABELS: Record<SourceFileState, string> = {
  ready: "Ready",
  invalid: "Not supported",
  uploading: "Uploading…",
  checking: "Checking…",
  registered: "Added",
  rejected: "Not accepted",
  failed: "Didn't upload",
};

const STATE_CLASSES: Record<SourceFileState, string> = {
  ready: "bg-mist text-ink-2",
  invalid: "bg-error-bg text-error-fg",
  uploading: "bg-mist text-ink-2",
  checking: "bg-mist text-ink-2",
  registered: "text-ink-2",
  rejected: "bg-error-bg text-error-fg",
  failed: "bg-error-bg text-error-fg",
};

const ERROR_FILE_STATE = new Set<SourceFileState>(["invalid", "rejected", "failed"]);

function PaperclipIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M21.44 11.05 12.25 20.24a6 6 0 0 1-8.49-8.49l9.2-9.19a4 4 0 0 1 5.65 5.66l-9.2 9.19a2 2 0 0 1-2.82-2.83l8.48-8.48" />
    </svg>
  );
}

export function UploadIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" x2="12" y1="3" y2="15" />
    </svg>
  );
}

function ComposerPlusIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type AddFilesButtonProps = {
  onAdd: (files: File[]) => void;
  disabled?: boolean;
  label?: string;
  showLabel?: boolean;
  describedBy?: string;
  /** Replaces the labelled button's styling. Ignored for the icon variant. */
  className?: string;
  /** Round + control. Same file input as the labelled button. */
  variant?: "icon";
  "data-documents-add"?: string;
};

export function AddFilesButton({
  onAdd,
  disabled = false,
  label = "Add documents",
  showLabel = false,
  describedBy,
  className,
  variant,
  "data-documents-add": dataDocumentsAdd,
}: AddFilesButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const capture = useImageCapture();
  const icon = variant === "icon";
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={SOURCE_FILE_ACCEPT}
        {...(capture ? { capture } : {})}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          const picked = event.target.files ? Array.from(event.target.files) : [];
          event.target.value = "";
          if (picked.length > 0) {
            onAdd(picked);
          }
        }}
      />
      <button
        type="button"
        disabled={disabled}
        data-documents-add={dataDocumentsAdd}
        aria-label={icon || !showLabel ? label : undefined}
        title={icon ? label : undefined}
        aria-describedby={describedBy}
        className={
          icon
            ? "flex h-[44px] w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-line bg-paper text-ink transition-colors hover:bg-mist disabled:cursor-not-allowed disabled:opacity-45"
            : className
              ? className
              : showLabel
                ? "inline-flex h-10 min-h-10 cursor-pointer items-center gap-2 rounded-button border border-line bg-paper px-4 text-[14px] font-medium text-ink transition-colors hover:bg-mist disabled:cursor-not-allowed disabled:opacity-45 max-[759px]:h-11 max-[759px]:min-h-11 touch:h-[44px] touch:min-h-[44px]"
                : "flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-button border-0 bg-transparent text-ink-3 transition-colors hover:bg-mist hover:text-ink disabled:cursor-not-allowed disabled:opacity-45 max-[759px]:h-11 max-[759px]:w-11 touch:h-[44px] touch:w-[44px] touch:min-h-[44px] touch:min-w-[44px]"
        }
        onClick={() => inputRef.current?.click()}
      >
        {icon ? <ComposerPlusIcon /> : showLabel ? <UploadIcon /> : <PaperclipIcon />}
        {!icon && showLabel ? label : null}
      </button>
    </>
  );
}

type SelectedFileChipsProps = {
  files: SelectedSourceFile[];
  onRemove?: (key: string) => void;
  busy?: boolean;
};

const CHIP_PROBLEM_STATES: ReadonlySet<SourceFileState> = new Set(["invalid", "rejected", "failed"]);

export function SelectedFileChips({ files, onRemove, busy = false }: SelectedFileChipsProps) {
  if (files.length === 0) {
    return null;
  }
  const problems = files.filter((item) => CHIP_PROBLEM_STATES.has(item.state) && item.message);
  return (
    <div className="flex flex-col gap-1.5">
      <ul aria-label="Attached documents" className="m-0 flex list-none flex-wrap gap-2 p-0">
        {files.map((item) => {
          const problem = CHIP_PROBLEM_STATES.has(item.state);
          const removable = Boolean(onRemove) && !busy && item.state !== "registered";
          return (
            <li
              key={item.key}
              className={`inline-flex h-8 max-w-full items-center gap-1.5 rounded-full border pl-3 text-[13px] ${
                removable ? "pr-1" : "pr-3"
              } ${problem ? "border-line-strong bg-error-bg text-error-fg" : "border-line bg-mist text-ink"}`}
            >
              {problem ? <WarningIcon /> : null}
              <span className="min-w-0 max-w-[220px] truncate font-medium" title={item.file.name}>
                {item.file.name}
              </span>
              <span className={`shrink-0 ${problem ? "" : "text-ink-3"}`} aria-live="polite">
                {item.state === "ready" ? formatSize(item.file.size) : STATE_LABELS[item.state]}
              </span>
              {removable ? (
                <button
                  type="button"
                  data-hit="44"
                  className="relative flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-current hover:bg-paper"
                  aria-label={`Remove ${item.file.name}`}
                  onClick={() => onRemove?.(item.key)}
                >
                  <span aria-hidden>×</span>
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {problems.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-[13px] text-error-fg">
          {problems.map((item) => (
            <li key={item.key} className="flex items-start gap-1.5">
              <WarningIcon className="mt-0.5" />
              <span>
                <span className="font-medium">{item.file.name}</span>: {item.message}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

type SelectedFileListProps = {
  files: SelectedSourceFile[];
  onRemove?: (key: string) => void;
  busy?: boolean;
  label?: string;
};

export function SelectedFileList({
  files,
  onRemove,
  busy = false,
  label = "Selected documents",
}: SelectedFileListProps) {
  if (files.length === 0) {
    return null;
  }
  return (
    <ul aria-label={label} className="m-0 flex list-none flex-col gap-2 p-0">
      {files.map((item) => (
        <li
          key={item.key}
          className="flex items-start gap-3 rounded-[12px] border border-line bg-paper px-3 py-2.5"
        >
          <div className="min-w-0 flex-1">
            <p className="m-0 truncate text-sm font-semibold text-ink" title={item.file.name}>
              {item.file.name}
            </p>
            <p className="m-0 mt-0.5 text-xs text-ink-2">
              {formatSize(item.file.size)}
              {item.message ? (
                <span
                  className={
                    item.state === "invalid" || item.state === "rejected"
                      ? " text-error-fg"
                      : ""
                  }
                >
                  {" · "}
                  {item.message}
                </span>
              ) : null}
            </p>
          </div>
          <span
            className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium ${STATE_CLASSES[item.state]}`}
            aria-live="polite"
          >
            {ERROR_FILE_STATE.has(item.state) ? <WarningIcon /> : null}
            {STATE_LABELS[item.state]}
          </span>
          {onRemove && !busy && item.state !== "registered" ? (
            <button
              type="button"
              className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-ink-2 hover:bg-mist hover:text-ink"
              aria-label={`Remove ${item.file.name}`}
              onClick={() => onRemove(item.key)}
            >
              <span aria-hidden>×</span>
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
