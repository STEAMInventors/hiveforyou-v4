/** The export script refuses before it writes anything that is not a synthetic hive. */
export function refuseUnlessSynthetic(contentClass: string | null | undefined): void {
  if (contentClass !== "synthetic") {
    throw new Error(
      `Refusing to export a hive whose content_class is ${contentClass ?? "missing"}. Only synthetic hives can be examples.`,
    );
  }
}
