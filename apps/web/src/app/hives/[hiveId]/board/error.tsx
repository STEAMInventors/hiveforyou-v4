"use client";

import { HiveSectionError } from "@/components/workspace/HiveSectionError";
import { routeErrorReferences } from "@/lib/route-error-reference";

export default function BoardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { correlationId } = routeErrorReferences(error);
  return <HiveSectionError reset={reset} correlationId={correlationId} />;
}
