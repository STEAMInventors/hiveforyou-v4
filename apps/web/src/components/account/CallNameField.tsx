"use client";

import { useState } from "react";

import { PRIMARY_BUTTON_CLASS } from "@/components/button-classes";
import { NAME_PENDING_COOKIE, NAME_SUGGESTION_COOKIE, readNameSuggestion } from "@/lib/auth/call-name";
import { setDisplayNameAction } from "@/server/auth/auth-actions";

/** Inline, the first time a name matters. Never its own screen. */
export function CallNameField({ onSaved }: { onSaved: () => void }) {
  const [name, setName] = useState(() => (typeof document === "undefined" ? "" : readNameSuggestion(document.cookie)));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <form
      className="flex flex-col gap-2"
      data-testid="call-name"
      onSubmit={(event) => {
        event.preventDefault();
        setPending(true);
        const formData = new FormData();
        formData.set("displayName", name.trim());
        void setDisplayNameAction({}, formData).then((result) => {
          setPending(false);
          if (result.error) {
            setError(result.error);
            return;
          }
          document.cookie = `${NAME_PENDING_COOKIE}=; path=/; max-age=0`;
          document.cookie = `${NAME_SUGGESTION_COOKIE}=; path=/; max-age=0`;
          onSaved();
        });
      }}
    >
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
        What should we call you?
        <input
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setError(null);
          }}
          autoComplete="given-name"
          className="h-11 rounded-control border border-line-strong px-3 text-[15px] font-normal text-ink outline-none focus:border-blue focus:shadow-focus"
        />
      </label>
      {error ? (
        <p role="alert" className="m-0 text-sm text-coral-deep">
          {error}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className={`${PRIMARY_BUTTON_CLASS} self-start`}>
        {pending ? "Saving…" : "Continue"}
      </button>
    </form>
  );
}
