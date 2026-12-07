import Link from "next/link";

import { WORKSPACE_PRIMARY } from "@/components/button-classes";
import { TabEmptyState } from "@/components/tab-empty-state";
import { TableRunList } from "@/components/tables/TableRunList";
import { SectionPrimary } from "@/components/workspace/phone-primary";
import { SectionHead } from "@/components/workspace/SectionHead";
import { WorkspaceError } from "@/components/workspace/WorkspaceError";
import { HIVE_SECTION_LABELS, hiveTablesPath } from "@/lib/hive-routes";
import { requestCorrelationId } from "@/server/auth/action-support";
import { loadOwnedHiveOrNotFound } from "@/server/hives/load-owned-hive";
import { createServerSupabaseClient } from "@/server/supabase/server-client";
import { listTableRuns } from "@/server/tables/tables";

type TablesPageProps = {
  params: Promise<{ hiveId: string }>;
};

export default async function TablesPage({ params }: TablesPageProps) {
  const { hiveId } = await params;
  const hive = await loadOwnedHiveOrNotFound(hiveId, hiveTablesPath(hiveId));
  const correlationId = await requestCorrelationId();
  const client = await createServerSupabaseClient();
  const listed = await listTableRuns(client, { hiveId: hive.id, correlationId });
  const runs = Array.isArray(listed.body.tableRuns) ? listed.body.tableRuns : [];

  return (
    <div className="flex flex-col gap-4">
      <SectionHead
        title={HIVE_SECTION_LABELS.tables}
        meta="Build a table from this hive's documents. Every cell shows the page it came from."
        action={
          <SectionPrimary label="New table">
            <Link href={`${hiveTablesPath(hive.id)}/new`} className={WORKSPACE_PRIMARY} data-testid="new-table">
              New table
            </Link>
          </SectionPrimary>
        }
      />
      {listed.status !== 200 ? (
        <WorkspaceError message={typeof listed.body.error === "string" ? listed.body.error : "Could not load tables. Please try again."} correlationId={correlationId} />
      ) : runs.length === 0 ? (
        <TabEmptyState variant="tables" hiveId={hive.id} />
      ) : (
        <TableRunList hiveId={hive.id} runs={runs} />
      )}
    </div>
  );
}
