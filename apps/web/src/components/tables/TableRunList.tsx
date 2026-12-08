"use client";

import Link from "next/link";

import { StatusDot } from "@/components/ui/StatusDot";
import { useDensity } from "@/components/workspace/use-density";

import { isBuilding, readTableRun, runMeta } from "./table-run-model";

export function TableRunList({ hiveId, runs }: { hiveId: string; runs: readonly unknown[] }) {
  const density = useDensity();
  const rows = runs.map(readTableRun).filter((run) => run !== null);
  return (
    <div className="flex flex-col">
      {rows.map((run) => (
        <Link
          key={run.id}
          href={`/hives/${hiveId}/tables/${run.id}`}
          className={`grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 border-b border-line py-1 no-underline ${density.rowClass}`}
        >
          <span className="pt-1">{isBuilding(run.status) ? <StatusDot state="needs" label="Building" /> : null}</span>
          <span className="min-w-0">
            <span className="block text-item font-semibold text-ink">{run.specTitle}</span>
            <span className="mt-0.5 block text-small text-ink-2">{runMeta(run)}</span>
          </span>
        </Link>
      ))}
    </div>
  );
}
