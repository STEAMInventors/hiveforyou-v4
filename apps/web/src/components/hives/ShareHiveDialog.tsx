"use client";

import { useEffect, useId, useState } from "react";

import { Button } from "@/components/ui/Button";

const NOTE_LIMIT = 280;
const NOTE_COUNTER_AT = 240;

type ShareKind = "member" | "professional";

const HELP: Record<ShareKind, string> = {
  member: "You can remove them any time. Only you can delete the hive.",
  professional: "They can read everything and ask you for papers. You can remove them any time.",
};

export function isPersonalHiveShare(hive: { kind?: string | null; firmId?: string | null }): boolean {
  return hive.kind !== "client" && (hive.firmId == null || hive.firmId === "");
}

export function ShareHiveDialog({
  hiveId,
  hiveName,
  inviterName,
  onClose,
  onSent,
}: {
  hiveId: string;
  hiveName: string;
  inviterName: string;
  onClose: () => void;
  onSent?: () => void;
}) {
  const nameId = useId();
  const emailId = useId();
  const noteId = useId();
  const [kind, setKind] = useState<ShareKind>("member");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  const send = async () => {
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail) {
      setError("Enter their email.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/v1/hives/${hiveId}/invitations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmedEmail,
          role: kind,
          hiveName,
          inviterName,
          inviteeName: name.trim(),
          note: note.trim(),
        }),
      });
      if (!response.ok) {
        setError("We couldn't send the invitation. Try again.");
        return;
      }
      onSent?.();
      onClose();
    } catch {
      setError("We couldn't send the invitation. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/35 p-0 min-[760px]:items-center min-[760px]:p-5"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-hive-title"
        className="flex max-h-[88vh] w-full max-w-[480px] flex-col overflow-y-auto rounded-t-[20px] border border-line bg-paper p-6 shadow-pop min-[760px]:max-h-[calc(100vh-48px)] min-[760px]:rounded-[20px]"
        data-testid="share-hive-dialog"
      >
        <h2 id="share-hive-title" className="m-0 font-brand text-[22px] font-semibold text-ink">
          Share {hiveName}
        </h2>
        <div className="mt-4 grid gap-2">
          <Choice
            pressed={kind === "member"}
            title="Someone you trust"
            detail="A partner, family member or friend. They see and add everything, like you."
            onClick={() => setKind("member")}
          />
          <Choice
            pressed={kind === "professional"}
            title="A professional"
            detail="Your lawyer, advocate or case manager. They can read everything and ask you for papers."
            onClick={() => setKind("professional")}
          />
        </div>
        <label htmlFor={nameId} className="mt-4 flex flex-col gap-1 text-[14px] font-medium text-ink">
          Their name
          <input
            id={nameId}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="min-h-11 rounded-control border border-line px-3 text-[16px] font-normal outline-none focus:border-blue-deep"
          />
        </label>
        <label htmlFor={emailId} className="mt-3 flex flex-col gap-1 text-[14px] font-medium text-ink">
          Their email
          <input
            id={emailId}
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="min-h-11 rounded-control border border-line px-3 text-[16px] font-normal outline-none focus:border-blue-deep"
          />
        </label>
        <label htmlFor={noteId} className="mt-3 flex flex-col gap-1 text-[14px] font-medium text-ink">
          <span>
            A note <span className="font-normal text-ink-3">· optional</span>
          </span>
          <input
            id={noteId}
            value={note}
            maxLength={NOTE_LIMIT}
            onChange={(event) => setNote(event.target.value.slice(0, NOTE_LIMIT))}
            className="min-h-11 rounded-control border border-line px-3 text-[16px] font-normal outline-none focus:border-blue-deep"
          />
          {note.length >= NOTE_COUNTER_AT ? (
            <span className="text-[12px] font-normal text-ink-3">
              {note.length}/{NOTE_LIMIT}
            </span>
          ) : null}
        </label>
        <p className="m-0 mt-3 text-[13px] text-ink-3">{HELP[kind]}</p>
        {error ? (
          <p className="m-0 mt-2 text-[13px] text-coral-deep" role="alert">
            {error}
          </p>
        ) : null}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button disabled={busy} onClick={() => void send()}>
            {busy ? "Sending…" : "Send invite"}
          </Button>
          <Button variant="text" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </div>
  );
}

function Choice({
  pressed,
  title,
  detail,
  onClick,
}: {
  pressed: boolean;
  title: string;
  detail: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`min-h-11 rounded-control border px-3 py-3 text-left ${
        pressed ? "border-blue-deep bg-blue-wash" : "border-line bg-paper"
      }`}
    >
      <b className="block text-[15px] text-ink">{title}</b>
      <span className="mt-0.5 block text-[13.5px] font-normal text-ink-2">{detail}</span>
    </button>
  );
}
