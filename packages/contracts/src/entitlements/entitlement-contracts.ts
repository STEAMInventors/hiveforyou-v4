/** Features the paywall will gate later. Every check allows access until that ticket. */
export type Feature =
  | "second_hive"
  | "export_pdf"
  | "pro_report"
  | "client_invite"
  | "team_seat"
  | "custom_pack"
  | "pages_over_free_limit";

export const FEATURES = [
  "second_hive",
  "export_pdf",
  "pro_report",
  "client_invite",
  "team_seat",
  "custom_pack",
  "pages_over_free_limit",
] as const satisfies readonly Feature[];

/** Pages included before a later paywall. The check is pass-through today. */
export const FREE_PAGE_LIMIT = 50;

export function isFeature(value: string): value is Feature {
  return (FEATURES as readonly string[]).includes(value);
}
