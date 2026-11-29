import Link from "next/link";

import { SignInHeading, SignInShell } from "@/components/auth/SignInShell";
import { TEXT_LINK_CLASS } from "@/components/button-classes";

export default function PrivacyPage() {
  return (
    <SignInShell layout="plain">
      <SignInHeading
        title="Privacy"
        lede="No password to remember. Each hive is visible only to the people invited to it."
      />
      <p className="m-0 text-center text-sm">
        <Link href="/sign-in" className={TEXT_LINK_CLASS}>
          Back to sign in
        </Link>
      </p>
    </SignInShell>
  );
}
