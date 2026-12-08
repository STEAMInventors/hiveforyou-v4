import Link from "next/link";
import type { ReactNode } from "react";

export type SectionBreadcrumbItem = {
  label: string;
  href?: string;
};

/** "Tables › New table" style crumb shown above a section title. */
export function SectionBreadcrumb({ items }: { items: readonly SectionBreadcrumbItem[] }) {
  return (
    <nav aria-label="Breadcrumb" data-testid="section-breadcrumb">
      <ol className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0 text-[13px]">
        {items.map((item, index) => (
          <li key={`${index}-${item.label}`} className="flex items-center gap-1.5">
            {index > 0 ? (
              <span aria-hidden className="text-ink-3">
                ›
              </span>
            ) : null}
            {item.href ? (
              <Link href={item.href} className="inline-flex items-center text-ink-3 no-underline hover:underline">
                {item.label}
              </Link>
            ) : (
              <span className="text-ink">{item.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

type SectionHeadProps = {
  breadcrumb?: ReactNode;
  /** Omitted when the hive h1 already names the page. */
  title?: string;
  titleId?: string;
  meta?: ReactNode;
  /** One primary control, and up to two secondary. */
  action?: ReactNode;
};

/** Section title row directly under the hive h1. Outfit 600 at 20px; meta at 13px. */
export function SectionHead({ breadcrumb, title, titleId, meta, action }: SectionHeadProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3" data-testid="section-head">
      <div className="min-w-0 flex-1">
        {breadcrumb ? <div className="mb-1">{breadcrumb}</div> : null}
        {title ? (
          <h2 id={titleId} className="m-0 font-brand text-[20px] font-semibold leading-[1.3] text-ink">
            {title}
          </h2>
        ) : null}
        {meta ? <div className="mt-1 text-[13px] leading-[1.45] text-ink-3">{meta}</div> : null}
      </div>
      {action ? <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">{action}</div> : null}
    </div>
  );
}
