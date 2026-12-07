"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { TableView } from "@hiveforyou/contracts";

type SaveOutcome =
  | { kind: "ok"; view: TableView; viewVersion: number }
  | { kind: "conflict"; view: TableView; viewVersion: number }
  | { kind: "retry" };

export function useTableView(hiveId: string, runId: string, initialView: TableView, initialVersion: number) {
  const [view, setView] = useState(initialView);
  const [version, setVersion] = useState(initialVersion);
  const [dirty, setDirty] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const viewRef = useRef(initialView);
  const versionRef = useRef(initialVersion);
  const dirtyRef = useRef(false);
  const epoch = useRef(0);
  const timer = useRef(0);
  const flight = useRef<Promise<boolean> | null>(null);

  const remember = useCallback((next: TableView, nextVersion: number, nextDirty: boolean) => {
    viewRef.current = next;
    versionRef.current = nextVersion;
    dirtyRef.current = nextDirty;
    setView(next);
    setVersion(nextVersion);
    setDirty(nextDirty);
  }, []);

  const replaceIfClean = useCallback((next: TableView, nextVersion: number) => {
    if (dirtyRef.current || flight.current) return;
    remember(next, nextVersion, false);
  }, [remember]);

  const send = useCallback(async (payload: TableView, expected: number): Promise<SaveOutcome> => {
    const response = await fetch(`/api/v1/hives/${hiveId}/tables/runs/${runId}/view`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ view: payload, viewVersion: expected }),
    });
    const body = (await response.json()) as { view?: TableView; viewVersion?: number };
    if (response.status === 200 && body.view && typeof body.viewVersion === "number") {
      return { kind: "ok", view: body.view, viewVersion: body.viewVersion };
    }
    if (response.status === 409 && body.view && typeof body.viewVersion === "number") {
      return { kind: "conflict", view: body.view, viewVersion: body.viewVersion };
    }
    return { kind: "retry" };
  }, [hiveId, runId]);

  const flush = useCallback(async (): Promise<boolean> => {
    window.clearTimeout(timer.current);
    if (flight.current) {
      await flight.current;
      if (dirtyRef.current) return flush();
      return true;
    }
    if (!dirtyRef.current) return true;
    const sentEpoch = epoch.current;
    const sentView = viewRef.current;
    const run = (async () => {
      let outcome: SaveOutcome;
      try {
        outcome = await send(sentView, versionRef.current);
      } catch {
        outcome = { kind: "retry" };
      }
      if (outcome.kind === "retry") {
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
        try {
          outcome = await send(viewRef.current, versionRef.current);
        } catch {
          outcome = { kind: "retry" };
        }
      }
      if (outcome.kind === "retry") {
        setToast("Your changes were not saved. Try again.");
        return false;
      }
      if (outcome.kind === "conflict") {
        epoch.current += 1;
        remember(outcome.view, outcome.viewVersion, false);
        setToast("Someone else changed this table. Showing the latest.");
        return true;
      }
      versionRef.current = outcome.viewVersion;
      setVersion(outcome.viewVersion);
      if (epoch.current === sentEpoch) {
        remember(outcome.view, outcome.viewVersion, false);
      } else {
        versionRef.current = outcome.viewVersion;
      }
      return !dirtyRef.current;
    })();
    flight.current = run;
    try {
      return await run;
    } finally {
      flight.current = null;
    }
  }, [remember, send]);

  const update = useCallback((next: TableView) => {
    epoch.current += 1;
    remember(next, versionRef.current, true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      void flush();
    }, 600);
  }, [flush, remember]);

  useEffect(() => {
    if (!dirty) return;
    const onLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [dirty]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return { view, version, dirty, toast, setToast, update, flush, replaceIfClean };
}
