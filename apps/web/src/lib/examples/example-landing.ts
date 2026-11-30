export type ExampleEdition = {
  packId: string;
  example?: string | null;
  practiceAreas?: readonly string[] | null;
};

/**
 * The example named on the first chosen practice area that has one.
 * An edition covers a practice area when its pack id matches, its example id
 * matches, or its `practiceAreas` list includes that id.
 */
export function exampleIdForPracticeAreas(
  selected: readonly string[],
  editions: readonly ExampleEdition[],
): string | null {
  for (const area of selected) {
    const id = area.trim();
    if (!id) continue;
    for (const edition of editions) {
      const example = edition.example?.trim() ?? "";
      if (!example) continue;
      const covers = edition.practiceAreas ?? [];
      if (edition.packId === id || example === id || covers.includes(id)) return example;
    }
  }
  return null;
}

export function professionalLandingPath(exampleId: string | null): string {
  return exampleId ? `/examples/${encodeURIComponent(exampleId)}` : "/hives/new-client";
}

const SAFE_EXAMPLE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function safeExampleId(value: string): string | null {
  const id = value.trim().toLowerCase();
  return SAFE_EXAMPLE_ID.test(id) ? id : null;
}
