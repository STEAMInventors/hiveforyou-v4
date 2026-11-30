# Example hives

Frozen synthetic snapshots live in `packs/examples/<packId>/`.

`scripts/export-example-hive.ts` writes one. It refuses unless the hive's `content_class` is `synthetic`.

Until a snapshot is exported, `/examples/[packId]` renders the gallery fixtures.
