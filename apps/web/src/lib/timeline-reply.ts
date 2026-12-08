/** Checklist-shaped source ref that opens the Timeline instead of a requested item. */
export const TIMELINE_REPLY_KEY = "timeline";

export const TIMELINE_REPLY_LINK_LABEL = "See the full timeline";

export function isTimelineReply(refs: readonly { itemKey?: string }[]): boolean {
  return refs.some((ref) => ref.itemKey === TIMELINE_REPLY_KEY);
}
