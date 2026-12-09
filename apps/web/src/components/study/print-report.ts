"use client";

import { checkEntitlementAction } from "@/server/entitlements/entitlement-action";

/**
 * The one print path. The report bar and the phone More menu both call this.
 * The entitlement check runs first; the browser print dialog still opens if it does not.
 */
export function printReport(): void {
  void checkEntitlementAction("export_pdf").finally(() => {
    window.print();
  });
}
