"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { PRIMARY_BUTTON_CLASS } from "@/components/button-classes";
import { exampleIdForPracticeAreas, professionalLandingPath, type ExampleEdition } from "@/lib/examples/example-landing";
import { validateProfessionalSetup } from "@/lib/auth/professional-setup";
import { useWorkspaceAction } from "@/components/workspace/useWorkspaceAction";
import type { PracticeAreaSetupOption } from "@/server/firm/practice-area-options";
import { saveStartingViewAction } from "@/server/auth/auth-actions";

type ProfessionalSetupFormProps = {
  defaultName: string;
  practiceAreaOptions: PracticeAreaSetupOption[];
  editions: readonly ExampleEdition[];
};

export function ProfessionalSetupForm({ defaultName, practiceAreaOptions, editions }: ProfessionalSetupFormProps) {
  const landingFor = (areas: readonly string[]) =>
    professionalLandingPath(exampleIdForPracticeAreas(areas, editions));
  const router = useRouter();
  const [name, setName] = useState(defaultName);
  const [firmName, setFirmName] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [otherOpen, setOtherOpen] = useState(false);
  const [otherText, setOtherText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const firmAction = useWorkspaceAction("/setup");
  const requestAction = useWorkspaceAction("/setup");
  const firmKey = useRef(crypto.randomUUID());
  const requestKey = useRef(crypto.randomUUID());

  const toggle = (packId: string) => {
    setSelected((current) => (current.includes(packId) ? current.filter((id) => id !== packId) : [...current, packId]));
    setError(null);
  };

  async function continueSetup() {
    const validation = validateProfessionalSetup({
      name,
      firmName,
      practiceAreas: selected,
      otherText: otherOpen ? otherText : "",
    });
    if (validation) {
      setError(validation);
      return;
    }
    setPending(true);
    setError(null);
    const formData = new FormData();
    formData.set("startingView", "clients");
    formData.set("displayName", name.trim());
    formData.set("next", landingFor(selected));
    const saved = await saveStartingViewAction({}, formData);
    if (saved.error) {
      setError(saved.error);
      setPending(false);
      return;
    }
    const created = await firmAction.run({
      url: "/api/v1/firm",
      body: { name: firmName.trim(), practiceAreas: selected },
      idempotencyKey: firmKey.current,
      failureMessage: "Could not save your practice. Try again.",
      refreshOnSuccess: false,
    });
    if (created === null) {
      setPending(false);
      return;
    }
    const request = otherOpen ? otherText.trim() : "";
    if (request) {
      const submitted = await requestAction.run({
        url: "/api/v1/firm/practice-area-requests",
        body: { body: request },
        idempotencyKey: requestKey.current,
        failureMessage: "Your practice is saved, but we couldn't send your request. Try again.",
        refreshOnSuccess: false,
      });
      if (submitted === null) {
        setPending(false);
        return;
      }
    }
    router.push(landingFor(selected));
  }

  return (
    <form
      className="mx-auto flex w-full max-w-[640px] flex-col gap-5 px-5 py-10"
      data-testid="professional-setup"
      onSubmit={(event) => {
        event.preventDefault();
        void continueSetup();
      }}
    >
      <div className="flex flex-col gap-1.5">
        <h1 className="m-0 font-brand text-[26px] font-semibold text-ink">Set up your practice</h1>
        <p className="m-0 text-[15px] leading-[1.5] text-ink-2">Your name, your firm, and what you handle.</p>
      </div>

      <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
        Your name
        <input
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setError(null);
          }}
          autoComplete="name"
          className="h-11 rounded-control border border-line-strong px-3 text-[15px] font-normal text-ink outline-none focus:border-blue focus:shadow-focus"
        />
      </label>

      <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
        Firm name
        <input
          value={firmName}
          onChange={(event) => {
            setFirmName(event.target.value);
            setError(null);
          }}
          autoComplete="organization"
          required
          className="h-11 rounded-control border border-line-strong px-3 text-[15px] font-normal text-ink outline-none focus:border-blue focus:shadow-focus"
        />
      </label>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold text-ink">Practice areas</span>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Practice areas">
          {practiceAreaOptions.map((area) => {
            const on = selected.includes(area.packId);
            return (
              <button
                key={area.packId}
                type="button"
                aria-pressed={on}
                data-testid={`practice-area-${area.packId}`}
                onClick={() => toggle(area.packId)}
                className={`inline-flex min-h-11 items-center rounded-pill border px-3 text-[14px] font-medium ${
                  on ? "border-blue-deep bg-blue-wash text-ink" : "border-line-strong bg-paper text-ink-2"
                }`}
              >
                {area.label}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={otherOpen}
            onClick={() => {
              setOtherOpen((current) => !current);
              setError(null);
            }}
            className={`inline-flex min-h-11 items-center rounded-pill border px-3 text-[14px] font-medium ${
              otherOpen ? "border-blue-deep bg-blue-wash text-ink" : "border-line-strong bg-paper text-ink-2"
            }`}
          >
            Other
          </button>
        </div>
        {otherOpen ? (
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
            What should we add?
            <input
              value={otherText}
              onChange={(event) => {
                setOtherText(event.target.value);
                setError(null);
              }}
              className="h-11 rounded-control border border-line-strong px-3 text-[15px] font-normal text-ink outline-none focus:border-blue focus:shadow-focus"
            />
          </label>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="m-0 text-sm text-coral-deep">
          {error}
        </p>
      ) : null}
      {firmAction.inlineError ? (
        <p role="alert" className="m-0 text-sm text-coral-deep">
          {firmAction.inlineError.message}
        </p>
      ) : null}
      {requestAction.inlineError ? (
        <p role="alert" className="m-0 text-sm text-coral-deep">
          {requestAction.inlineError.message}
        </p>
      ) : null}

      <button type="submit" disabled={pending || firmAction.pending || requestAction.pending} className={`${PRIMARY_BUTTON_CLASS} w-full`}>
        {pending ? "Saving…" : "Continue"}
      </button>
    </form>
  );
}
