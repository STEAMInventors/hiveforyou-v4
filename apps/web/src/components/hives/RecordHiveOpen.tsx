"use client";

import { useEffect } from "react";

import { recordLastOpenedHive } from "@/server/hives/record-last-opened";

const TEN_MINUTES_MS = 10 * 60 * 1000;

/** Once per hive per browser session, and not more than every 10 minutes. */
export function RecordHiveOpen({ hiveId }: { hiveId: string }) {
  useEffect(() => {
    const key = `hive.opened.${hiveId}`;
    const last = Number(sessionStorage.getItem(key) ?? "0");
    if (Number.isFinite(last) && Date.now() - last < TEN_MINUTES_MS) return;
    sessionStorage.setItem(key, String(Date.now()));
    void recordLastOpenedHive(hiveId);
  }, [hiveId]);
  return null;
}
