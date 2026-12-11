"use client";

import { useEffect } from "react";

import { ArrivalBanner } from "@/components/invitations/ArrivalBanner";
import { ShareHiveDialog } from "@/components/hives/ShareHiveDialog";

import { GalleryFrame } from "./GalleryFrame";

function titled(title: string) {
  return function GalleryTitle() {
    useEffect(() => {
      document.title = title;
    }, []);
    return null;
  };
}

const ShareTitle = titled("Development gallery — share-hive");
const FamilyTitle = titled("Development gallery — banner-family");
const ProTitle = titled("Development gallery — banner-pro");
const JoinedTitle = titled("Development gallery — banner-joined");

export function GalleryShareHive() {
  return (
    <GalleryFrame>
      <ShareTitle />
      <ShareHiveDialog hiveId="11111111-1111-4111-8111-111111111111" hiveName="Arjun's hive" inviterName="Priya Raman" onClose={() => undefined} />
    </GalleryFrame>
  );
}

export function GalleryBannerFamily() {
  return (
    <GalleryFrame>
      <FamilyTitle />
      <div className="mx-auto max-w-[720px] px-5 pt-8">
        <ArrivalBanner
          facts={{
            show: true,
            kind: "shared",
            role: "member",
            inviterDisplayName: "Priya Raman",
            hiveName: "Arjun's hive",
            note: "Can you look at this before Thursday?",
            viewerHasDisplayName: true,
          }}
        />
      </div>
    </GalleryFrame>
  );
}

export function GalleryBannerPro() {
  return (
    <GalleryFrame>
      <ProTitle />
      <div className="mx-auto max-w-[720px] px-5 pt-8">
        <ArrivalBanner
          facts={{
            show: true,
            kind: "shared",
            role: "professional",
            inviterDisplayName: "Priya Raman",
            hiveName: "Arjun's hive",
            ownerFirstName: "Priya",
            viewerHasDisplayName: true,
          }}
        />
      </div>
    </GalleryFrame>
  );
}

export function GalleryBannerJoined() {
  return (
    <GalleryFrame>
      <JoinedTitle />
      <div className="mx-auto max-w-[720px] px-5 pt-8">
        <ArrivalBanner
          facts={{
            show: true,
            kind: "joined",
            firmName: "Brightwater Law Group",
            title: "Paralegal",
            viewerHasDisplayName: false,
          }}
        />
      </div>
    </GalleryFrame>
  );
}
