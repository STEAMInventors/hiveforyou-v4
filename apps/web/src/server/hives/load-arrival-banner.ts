import { parseArrivalBanner, type ArrivalBannerFacts } from "@/components/invitations/arrival-banner";

type RpcClient = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
};

/** Loads banner words from the database. A missing function leaves the page without a banner. */
export async function loadArrivalBanner(
  client: RpcClient,
  welcome: string,
  hiveId: string | null,
): Promise<ArrivalBannerFacts | null> {
  const kind = welcome.trim().toLowerCase();
  if (kind !== "invited" && kind !== "shared" && kind !== "joined") return null;
  try {
    const { data, error } = await client.rpc("arrival_banner", {
      p_welcome: kind,
      p_hive_id: hiveId,
    });
    if (error) return null;
    return parseArrivalBanner(data);
  } catch {
    return null;
  }
}
