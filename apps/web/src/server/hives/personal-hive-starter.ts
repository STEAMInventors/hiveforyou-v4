import { documentsFromPackSource } from "@/lib/parent-overview";
import {
  matchPublishedPack,
  personalHiveStarterFromMatch,
  type PersonalHiveStarter,
} from "@/lib/personal-hive-starter";
import { loadApprovedDomainPacks } from "@/server/workflow/domain-pack-selection";

/** Scores the request text against the published catalog. Does not pin or select a pack for the study. */
export function loadPersonalHiveStarter(intentText: string): PersonalHiveStarter | null {
  const trimmed = intentText.trim();
  if (!trimmed) return null;
  const loaded = loadApprovedDomainPacks();
  if (loaded.invalid || loaded.packs.length === 0) return null;
  const matched = matchPublishedPack(
    loaded.packs.map((pack) => pack.candidate),
    trimmed,
  );
  if (!matched) return null;
  const pack = loaded.packs.find(
    (item) => item.candidate.packId === matched.packId && item.candidate.version === matched.version,
  );
  if (!pack) return null;
  const title = pack.source.identity?.title?.trim() || matched.packId;
  return personalHiveStarterFromMatch({
    packId: matched.packId,
    packTitle: title,
    papers: documentsFromPackSource(pack.source),
  });
}
