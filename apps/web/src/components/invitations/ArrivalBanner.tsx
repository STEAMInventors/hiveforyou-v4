"use client";

import { Suspense, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/Button";
import { arrivalBannerCopy, type ArrivalBannerFacts } from "@/components/invitations/arrival-banner";

export function ArrivalBanner({ facts }: { facts: ArrivalBannerFacts | null }) {
  return (
    <Suspense fallback={null}>
      <ArrivalBannerBody facts={facts} />
    </Suspense>
  );
}

function ArrivalBannerBody({ facts }: { facts: ArrivalBannerFacts | null }) {
  const copy = arrivalBannerCopy(facts);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [name, setName] = useState("");
  const [askName, setAskName] = useState(copy?.askName === true);
  const [nameError, setNameError] = useState<string | null>(null);

  if (!copy) return null;

  const dismiss = () => {
    const next = new URLSearchParams(params.toString());
    next.delete("welcome");
    const query = next.toString();
    const hash = typeof window === "undefined" ? "" : window.location.hash;
    router.replace(`${pathname}${query ? `?${query}` : ""}${hash}`, { scroll: false });
  };

  const saveName = async () => {
    const displayName = name.trim();
    if (!displayName) return;
    setNameError(null);
    const response = await fetch("/api/v1/profile/display-name", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName }),
    });
    if (!response.ok) {
      setNameError("Could not save that name. Try again.");
      return;
    }
    setAskName(false);
  };

  return (
    <div
      className="mb-5 flex flex-wrap items-start gap-4 rounded-[12px] bg-blue-wash px-4 py-3.5 min-[760px]:px-5"
      data-testid="arrival-banner"
      role="status"
    >
      <div className="min-w-0 flex-1">
        <b className="block text-[16px] font-semibold text-ink">{copy.title}</b>
        <p className="m-0 mt-1 text-[14.5px] leading-snug text-ink-2">{copy.body}</p>
        {askName ? (
          <label className="mt-3 flex flex-wrap items-center gap-2 text-[14px] font-medium text-ink">
            What should we call you?
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="min-h-11 min-w-[180px] flex-1 rounded-control border border-line bg-paper px-3 text-[16px] font-normal text-ink outline-none focus:border-blue-deep"
              aria-label="What should we call you?"
            />
            <Button variant="text" onClick={() => void saveName()}>
              Save
            </Button>
          </label>
        ) : null}
        {nameError ? (
          <p className="m-0 mt-1 text-[13px] text-coral-deep" role="alert">
            {nameError}
          </p>
        ) : null}
      </div>
      <Button variant="text" onClick={dismiss}>
        Got it
      </Button>
    </div>
  );
}
