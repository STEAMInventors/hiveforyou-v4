"use client";

import type { ReactNode } from "react";

import type { HiveWorkspaceSection } from "@/lib/hive-routes";
import { sectionLabel } from "@/lib/ui-words";

import { SectionHead } from "./SectionHead";
import { useUiAudience } from "./workspace-context";

type HiveSectionTitleProps = {
  section: HiveWorkspaceSection;
  breadcrumb?: ReactNode;
  titleId?: string;
  meta?: ReactNode;
  action?: ReactNode;
};

/** Section title for the signed-in viewer's audience. The hive name stays the only h1. */
export function HiveSectionTitle({ section, breadcrumb, titleId, meta, action }: HiveSectionTitleProps) {
  const audience = useUiAudience();
  return (
    <SectionHead
      breadcrumb={breadcrumb}
      title={section === "board" ? undefined : sectionLabel(section, audience)}
      titleId={titleId}
      meta={meta}
      action={action}
    />
  );
}
