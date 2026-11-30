import type { Feature } from "@hiveforyou/contracts";

import { emitStructuredEvent } from "@/server/observability/logger";

export type EntitlementUser = { id: string };

export type EntitlementResult = { allowed: true };

/**
 * Pass-through seam. Everyone is allowed today. The log names the feature
 * and the decision, and does not include the person.
 */
export async function entitlement(
  _user: EntitlementUser,
  feature: Feature,
): Promise<EntitlementResult> {
  const allowed = true;
  emitStructuredEvent({
    eventName: "entitlement.check",
    severity: "INFO",
    timestamp: new Date().toISOString(),
    component: "entitlement",
    operation: "check",
    correlationId: "entitlement",
    task: feature,
    status: allowed ? "allowed" : "blocked",
    diagnosticField: `feature:${feature},allowed:${allowed ? "true" : "false"}`,
  });
  return { allowed };
}
