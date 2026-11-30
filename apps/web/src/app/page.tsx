import { redirect } from "next/navigation";

import { SignedOutHome } from "@/components/home/SignedOutHome";
import {
  EXAMPLE_CASE_PACK_ID,
  PROFESSIONAL_SAVINGS_METRIC,
  exampleCaseIsListed,
  resolveHomeDomains,
} from "@/content/front-page";
import { readCatalogExamples } from "@/server/examples/catalog-examples";
import { loadExampleSnapshot } from "@/server/examples/load-example";
import { loadPracticeAreaSetupOptions } from "@/server/firm/practice-area-options";
import { signedInLandingPath } from "@/server/hives/signed-in-landing";
import { requireAuthenticatedUser } from "@/server/supabase/server-client";

export default async function LandingPage() {
  const auth = await requireAuthenticatedUser();
  if (auth.ok) {
    redirect(await signedInLandingPath(auth));
  }

  const published = new Set([
    ...loadPracticeAreaSetupOptions().map((area) => area.packId),
    ...readCatalogExamples().map((edition) => edition.packId),
  ]);
  const example = loadExampleSnapshot(EXAMPLE_CASE_PACK_ID);

  return (
    <SignedOutHome
      domains={resolveHomeDomains(published)}
      showExampleCase={exampleCaseIsListed(example.status)}
      savingsMetric={PROFESSIONAL_SAVINGS_METRIC}
    />
  );
}
