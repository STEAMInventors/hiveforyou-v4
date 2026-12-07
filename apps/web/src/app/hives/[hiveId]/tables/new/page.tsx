import { isValidUuid } from "@hiveforyou/contracts";

import { TableBuilder } from "@/components/tables/TableBuilder";
import { HivePageHead } from "@/components/workspace/HivePageHead";
import { hiveTablesPath } from "@/lib/hive-routes";
import { requestCorrelationId } from "@/server/auth/action-support";
import { loadOwnedHiveOrNotFound } from "@/server/hives/load-owned-hive";
import { createServerSupabaseClient } from "@/server/supabase/server-client";
import { getTableRun } from "@/server/tables/tables";

type NewTablePageProps = {
  params: Promise<{ hiveId: string }>;
  searchParams: Promise<{ from?: string | string[] }>;
};

export default async function NewTablePage({ params, searchParams }: NewTablePageProps) {
  const { hiveId } = await params;
  const query = await searchParams;
  const hive = await loadOwnedHiveOrNotFound(hiveId, `${hiveTablesPath(hiveId)}/new`);
  const from = Array.isArray(query.from) ? query.from[0] : query.from;
  let initialSpec: unknown = null;
  let initialCaseDate: string | null = null;
  if (from && isValidUuid(from)) {
    const correlationId = await requestCorrelationId();
    const client = await createServerSupabaseClient();
    const loaded = await getTableRun(client, { hiveId: hive.id, tableRunId: from, correlationId });
    if (loaded.status === 200) {
      initialSpec = loaded.body.spec ?? null;
      const run = loaded.body.tableRun;
      if (run && typeof run === "object" && "caseDate" in run && typeof run.caseDate === "string") {
        initialCaseDate = run.caseDate;
      }
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <HivePageHead title="New table" breadcrumb />
      <TableBuilder hiveId={hive.id} initialSpec={initialSpec} initialCaseDate={initialCaseDate} fromTableRunId={from && isValidUuid(from) ? from : null} />
    </div>
  );
}
