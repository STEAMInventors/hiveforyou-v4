export const NAME_PENDING_COOKIE = "hive.namePending";
export const NAME_SUGGESTION_COOKIE = "hive.nameSuggestion";

export function shouldAskForCallName(cookieHeader: string | null | undefined): boolean {
  if (!cookieHeader) return false;
  return cookieHeader.split(";").some((part) => part.trim().startsWith(`${NAME_PENDING_COOKIE}=1`));
}

export function readBrowserNamePending(): boolean {
  if (typeof document === "undefined") return false;
  return shouldAskForCallName(document.cookie);
}

export function readNameSuggestion(cookieHeader: string | null | undefined): string {
  if (!cookieHeader) return "";
  const part = cookieHeader.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${NAME_SUGGESTION_COOKIE}=`));
  if (!part) return "";
  try {
    return decodeURIComponent(part.slice(NAME_SUGGESTION_COOKIE.length + 1)).slice(0, 60);
  } catch {
    return "";
  }
}
