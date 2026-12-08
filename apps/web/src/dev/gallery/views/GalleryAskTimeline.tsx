"use client";

import { useEffect } from "react";

import { HiveHome } from "@/components/home/HiveHome";

import { GALLERY_ASK_TIMELINE_PAGE } from "../fixtures/board-messages";
import { GalleryHiveChrome } from "../gallery-hive-chrome";
import { galleryStaffHome } from "../gallery-home-props";

/** On a phone the Ask thread is the sheet. Wide Home already shows it in the side panel. */
function OpenAskOnPhone() {
  useEffect(() => {
    const node = document.querySelector('[data-testid="phone-ask"]');
    if (node instanceof HTMLElement) node.click();
  }, []);
  return null;
}

export function GalleryAskTimeline() {
  return (
    <GalleryHiveChrome titleSlug="ask-timeline" assistantPage={GALLERY_ASK_TIMELINE_PAGE}>
      <OpenAskOnPhone />
      <HiveHome {...galleryStaffHome()} />
    </GalleryHiveChrome>
  );
}
