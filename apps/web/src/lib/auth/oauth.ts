import { safeNextPath } from "./redirects";

export const OAUTH_SCOPES = "email profile openid";

export type OAuthProvider = "google" | "azure";

export function isOAuthProvider(value: string | null | undefined): value is OAuthProvider {
  return value === "google" || value === "azure";
}

/** The name we can say to a person. The provider id `azure` is Microsoft. */
export function providerDisplayName(provider: string | null | undefined): string {
  if (provider === "google") return "Google";
  if (provider === "azure" || provider === "microsoft") return "Microsoft";
  return "that provider";
}

export function providerEmailMissingMessage(provider: string | null | undefined): string {
  return `We couldn't get an email address from ${providerDisplayName(provider)}. Use your email instead.`;
}

export function providerCancelledMessage(): string {
  return "Sign-in was cancelled. You can try again.";
}

/**
 * Same callback the email link uses, plus the provider so a missing address
 * can name Google or Microsoft.
 */
export function oauthRedirectTo(
  appOrigin: string,
  nextPath: string,
  provider: OAuthProvider,
  options?: { startClients?: boolean },
): string {
  const url = new URL("/auth/callback", appOrigin);
  url.searchParams.set("next", safeNextPath(nextPath, "/hives"));
  url.searchParams.set("oauth", provider);
  if (options?.startClients) url.searchParams.set("start", "clients");
  return url.toString();
}
