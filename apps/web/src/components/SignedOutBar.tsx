import Link from "next/link";
import type { ReactNode } from "react";

import { HiveBrandMark } from "@/components/HiveWordmark";

/** Signed-out top bar (DESIGN §3 "Top bar"): mark + wordmark to the front page, an optional quiet action on the right. */
export function SignedOutBar({ children, navLabel = "Account" }: { children?: ReactNode; navLabel?: string }) {
  return (
    <header
      className="sticky top-0 z-40 flex min-h-[60px] flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line bg-paper/90 px-4 py-2 backdrop-blur-[10px] min-[760px]:px-6"
      data-testid="signed-out-bar"
    >
      <Link
        href="/"
        aria-label="HiveForYou home"
        className="inline-flex min-h-10 items-center gap-2 text-ink no-underline max-[759px]:min-h-11"
      >
        <HiveBrandMark />
        <span className="font-brand text-[18px] tracking-[-0.035em]">
          <b className="font-semibold">Hive</b>
          <span className="font-normal">ForYou</span>
        </span>
      </Link>
      {children ? (
        <nav aria-label={navLabel} className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
          {children}
        </nav>
      ) : null}
    </header>
  );
}
