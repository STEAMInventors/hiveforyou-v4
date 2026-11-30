export const LAST_EMAIL_KEY = "hive.lastEmail";

/** The address only. Nothing else is stored on this device. */
export function readLastEmail(): string {
  if (typeof localStorage === "undefined") return "";
  try {
    const value = localStorage.getItem(LAST_EMAIL_KEY)?.trim().toLowerCase() ?? "";
    return value.includes("@") ? value : "";
  } catch {
    return "";
  }
}

export function rememberLastEmail(email: string): void {
  if (typeof localStorage === "undefined") return;
  const value = email.trim().toLowerCase();
  if (!value.includes("@")) return;
  try {
    localStorage.setItem(LAST_EMAIL_KEY, value);
  } catch {
    // Private mode can refuse storage. Sign-in still works.
  }
}
