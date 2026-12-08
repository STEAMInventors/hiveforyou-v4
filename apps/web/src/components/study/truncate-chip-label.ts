/** Chip labels stay whole. A max width on the chip truncates them in CSS. `max` is accepted and does not cut the text. */
export function truncateChipLabel(text: string, max = 24): string {
  void max;
  return text.trim();
}