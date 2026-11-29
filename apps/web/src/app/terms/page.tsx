import Link from "next/link";

import { SignInHeading, SignInShell } from "@/components/auth/SignInShell";
import { TEXT_LINK_CLASS } from "@/components/button-classes";
import { FRONT_PAGE_COPY } from "@/content/front-page";

export default function TermsPage() {
  return (
    <SignInShell layout="plain">
      <SignInHeading title="Terms" lede={FRONT_PAGE_COPY.disclaimer} />
      <p className="m-0 text-center text-sm">
        <Link href="/sign-in" className={TEXT_LINK_CLASS}>
          Back to sign in
        </Link>
      </p>
    </SignInShell>
  );
}
