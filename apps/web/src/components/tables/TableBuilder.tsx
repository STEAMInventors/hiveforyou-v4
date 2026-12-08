"use client";

import { validateTableSpec, type TableSpec } from "@hiveforyou/contracts";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";

import { TableSpecEditor } from "./TableSpecEditor";

const FIELD =
  "w-full rounded-control border border-line bg-paper px-3 py-2 text-small text-ink outline-none focus:border-blue";

const EXAMPLES = [
  "One row per payment received: date, payer, amount",
  "One row per account: institution, last 4 digits, balance, as-of date",
  "Paste a header row, for example: Name, Address 1, City, State, Zip",
];

type TableBuilderProps = {
  hiveId: string;
  initialSpec?: unknown;
  initialCaseDate?: string | null;
  fromTableRunId?: string | null;
  /** Stage 1 text from `?describe=`. Shown in the box; nothing is submitted until the person drafts. */
  initialRequest?: string | null;
};

export function TableBuilder({
  hiveId,
  initialSpec = null,
  initialCaseDate = null,
  fromTableRunId = null,
  initialRequest = null,
}: TableBuilderProps) {
  const router = useRouter();
  const seeded = initialSpec ? validateTableSpec(initialSpec) : null;
  const [spec, setSpec] = useState<TableSpec | null>(seeded && seeded.ok ? seeded.value : null);
  const [notes, setNotes] = useState<string[]>([]);
  const [caseDate, setCaseDate] = useState(initialCaseDate ?? "");
  const [request, setRequest] = useState(initialRequest ?? "");
  const [drafting, setDrafting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paste, setPaste] = useState("");
  const [pasteErrors, setPasteErrors] = useState<string[]>([]);
  const [handEdited, setHandEdited] = useState(false);

  useEffect(() => {
    if (!handEdited) return;
    const onLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [handEdited]);

  function replaceSpec(next: TableSpec, hand: boolean, nextNotes?: string[]) {
    setSpec(next);
    setHandEdited(hand);
    if (nextNotes) setNotes(nextNotes);
    if (!next.caseDate) setCaseDate("");
  }

  async function draft(current: TableSpec | null) {
    const text = request.trim();
    if (!text || drafting) return;
    setDrafting(true);
    setError(null);
    try {
      const response = await fetch(`/api/v1/hives/${hiveId}/tables/drafts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request: text, currentSpec: current, requestId: crypto.randomUUID() }),
      });
      const body = (await response.json()) as { spec?: unknown; notes?: unknown; error?: string; errors?: string[] };
      if (!response.ok || !body.spec) {
        setError(readError(body) ?? "We could not turn that into a table. Try saying what one row is and which columns you need.");
        return;
      }
      const validated = validateTableSpec(body.spec);
      if (!validated.ok) {
        setError(validated.errors.join(" "));
        return;
      }
      const nextNotes = Array.isArray(body.notes) ? body.notes.filter((note): note is string => typeof note === "string") : [];
      replaceSpec(validated.value, false, nextNotes);
    } catch {
      setError("Drafting is not available right now. Please try again.");
    } finally {
      setDrafting(false);
    }
  }

  function usePasted() {
    try {
      const parsed = JSON.parse(paste) as unknown;
      const validated = validateTableSpec(parsed);
      if (!validated.ok) {
        setPasteErrors(validated.errors);
        return;
      }
      setPasteErrors([]);
      replaceSpec(validated.value, true, []);
    } catch {
      setPasteErrors(["That is not valid JSON."]);
    }
  }

  function startOver() {
    if (handEdited && !window.confirm("Start over? Your edits will be cleared.")) return;
    setSpec(null);
    setNotes([]);
    setRequest("");
    setCaseDate("");
    setError(null);
    setHandEdited(false);
  }

  if (!spec) {
    return (
      <div className="flex max-w-col-read flex-col gap-3" data-testid="table-describe">
        <label className="flex flex-col gap-1 text-small font-semibold text-ink">
          What table do you need?
          <textarea
            className={FIELD}
            rows={6}
            maxLength={2000}
            value={request}
            placeholder="Say what one row is and which columns you need. Or paste the header row from your software."
            onChange={(event) => setRequest(event.target.value)}
          />
        </label>
        {request.length > 1800 ? <p className="m-0 text-meta text-ink-3">{request.length} / 2000</p> : null}
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((example) => (
            <Button key={example} variant="secondary" size="small" onClick={() => setRequest(example)}>
              {example}
            </Button>
          ))}
        </div>
        {error ? <p className="m-0 text-small text-coral">{error}</p> : null}
        <Button disabled={drafting || request.trim() === ""} onClick={() => void draft(null)}>
          {drafting ? "Drafting…" : "Draft the table"}
        </Button>
        {drafting ? <p className="m-0 text-small text-ink-3">This takes about 20 seconds.</p> : null}
        <Disclosure title="Paste a table spec (JSON)">
          <textarea className={`${FIELD} min-h-40 font-mono text-meta`} value={paste} onChange={(event) => setPaste(event.target.value)} />
          {pasteErrors.length > 0 ? (
            <ul className="m-0 mt-2 list-disc ps-5 text-small text-coral">
              {pasteErrors.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          ) : null}
          <div className="mt-2">
            <Button variant="secondary" onClick={usePasted}>Use this spec</Button>
          </div>
        </Disclosure>
      </div>
    );
  }

  return (
    <TableSpecEditor
      hiveId={hiveId}
      spec={spec}
      notes={notes}
      caseDate={caseDate}
      onCaseDate={(value) => {
        setCaseDate(value);
        setHandEdited(true);
      }}
      onSpec={(next, hand) => replaceSpec(next, hand)}
      onNotes={(next) => setNotes(next)}
      onStartOver={startOver}
      onBuilt={(tableRunId) => router.push(`/hives/${hiveId}/tables/${tableRunId}`)}
      fromTableRunId={fromTableRunId}
    />
  );
}

function readError(body: { error?: string; errors?: string[] }): string | null {
  if (typeof body.error === "string" && body.error) return body.error;
  if (Array.isArray(body.errors) && body.errors.length > 0) return body.errors.join(" ");
  return null;
}
