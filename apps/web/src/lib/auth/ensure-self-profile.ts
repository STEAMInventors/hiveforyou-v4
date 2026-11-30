import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

import { suggestedFirstNameFromEmail } from "@/lib/hives/suggested-first-name";

import { NAME_PENDING_COOKIE, NAME_SUGGESTION_COOKIE } from "./call-name";
import { fetchMyProfile } from "./profile";

export type EnsureSelfProfileResult = {
  status: "created" | "exists" | "failed";
  suggestion: string;
};

function providerFullName(metadata: unknown): string {
  if (!metadata || typeof metadata !== "object") return "";
  const record = metadata as Record<string, unknown>;
  const full = record.full_name;
  const name = record.name;
  const value =
    typeof full === "string" && full.trim()
      ? full.trim()
      : typeof name === "string" && name.trim()
        ? name.trim()
        : "";
  return Array.from(value).slice(0, 60).join("");
}

/**
 * An individual who arrives with a draft (or with none) does not see a welcome
 * screen. The profile is audience "own". The display name is the provider's
 * full name when we have one, otherwise a suggestion from the email.
 * The name is still unconfirmed until they send a message or invite someone.
 */
export async function ensureSelfProfile(supabase: SupabaseClient): Promise<EnsureSelfProfileResult> {
  const { profile, error } = await fetchMyProfile(supabase);
  if (error) return { status: "failed", suggestion: "" };
  if (profile) return { status: "exists", suggestion: "" };

  const { error: viewError } = await supabase.rpc("set_starting_view", { p_view: "own" });
  if (viewError) return { status: "failed", suggestion: "" };

  const { data } = await supabase.auth.getUser();
  const email = data.user?.email ?? "";
  const display = providerFullName(data.user?.user_metadata) || suggestedFirstNameFromEmail(email);
  if (display) {
    await supabase.rpc("set_display_name", { p_name: display });
  }

  try {
    const jar = await cookies();
    jar.set(NAME_PENDING_COOKIE, "1", {
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
      sameSite: "lax",
    });
    if (display) {
      jar.set(NAME_SUGGESTION_COOKIE, encodeURIComponent(display), {
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
        sameSite: "lax",
      });
    }
  } catch {
    // A test client without a cookie store still has the profile.
  }
  return { status: "created", suggestion: display };
}
