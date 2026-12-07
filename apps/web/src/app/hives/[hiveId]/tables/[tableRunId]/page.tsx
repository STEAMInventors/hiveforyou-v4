import { isValidUuid } from "@hiveforyou/contracts";
import { notFound } from "next/navigation";

import { TableRunView } from "@/components/tables/TableRunView";
import { WorkspaceError } from "@/components/workspace/WorkspaceError";
import { requestCorrelationId } from "@/server/auth/action-support";
import { loadOwnedHiveOrNotFound } from "@/server/hives/load-owned-hive";
import { createServerSupabaseClient } from "@/server/supabase/server-client";
import { getTableRun } from "@/server/tables/tables";

type TableRunPageProps = {
  params: Promise<{ hiveId: string; tableRunId: string }>;
};

export default async function TableRunPage({ params }: TableRunPageProps) {
  const { hiveId, tableRunId } = await params;
  if (!isValidUuid(tableRunId)) notFound();
  const hive = await loadOwnedHiveOrNotFound(hiveId, `/hives/${hiveId}/tables/${tableRunId}`);
  const correlationId = await requestCorrelationId();
  const client = await createServerSupabaseClient();
  const loaded = await getTableRun(client, { hiveId: hive.id, tableRunId, correlationId });
  if (loaded.status === 404) notFound();
  if (loaded.status !== 200) {
    return (
      <WorkspaceError
        message={typeof loaded.body.error === "string" ? loaded.body.error : "Could not load the table. Please try again."}
        correlationId={correlationId}
      />
    );
  }
  return (
    <TableRunView
      hiveId={hive.id}
      initialRun={loaded.body.tableRun}
      initialResult={loaded.body.result}
      initialSpec={loaded.body.spec}
      initialView={loaded.body.view}
      initialViewVersion={typeof loaded.body.viewVersion === "number" ? loaded.body.viewVersion : 0}
    />
  );
}
