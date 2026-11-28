/**
 * The one field proposal used by the mapping ledger and the investigation ledger.
 * The written value is optional. Hive retrieves the stored value.
 */
import type { FieldValueType } from "./domain-pack-source";

const VALUE_TYPES = ["TEXT", "NUMBER", "DATE", "BOOLEAN", "MONEY", "QUANTITY"] as const;
const ENTITY_ID = /^entity:[A-Za-z0-9][A-Za-z0-9._:-]{0,120}$/;

export const FIELD_REQUIRED = ["documentId", "extractionFactId", "entityId", "instanceId", "fieldId", "valueType"] as const;
export const FIELD_OPTIONAL = ["value"] as const;

const str = (description: string) => ({ type: "string", description, maxLength: 128 });
const closed = (properties: Record<string, unknown>, required: readonly string[]) => ({
  type: "object",
  properties,
  required: [...required],
  additionalProperties: false,
});

export const PROPOSE_FIELD_DESCRIPTION = "Propose one extracted fact as one catalog field. Omit the written value. Hive retrieves the stored value and checks the catalog type. A copied value is accepted only when it is that stored value. If that fact was already accepted, reuse its fact id and do not propose it again.";

export const PROPOSE_FIELD_PARAMETERS = closed(
  {
    documentId: str("Document id of the fact."),
    extractionFactId: str("Fact id from the window."),
    entityId: str("Entity id from the catalog."),
    instanceId: str("Instance id you are grouping. Reuse it for the same entity instance."),
    fieldId: str("Field id from the catalog."),
    valueType: { type: "string", enum: [...VALUE_TYPES] },
    value: { type: "string", description: "Optional. Omit it. Hive uses the stored written value.", maxLength: 2000 },
  },
  FIELD_REQUIRED,
);

type CatalogDefinition = {
  kind: string;
  id: string;
  fields?: readonly { id: string; valueType: FieldValueType }[];
};

export type ResolvedCatalogField = {
  entityId: string;
  fieldId: string;
  valueType: FieldValueType;
};

/** The field on that entity, from the pack definitions. A missing id is not a match. */
export function resolveCatalogField(
  definitions: readonly CatalogDefinition[],
  entityId: string,
  fieldId: string,
): ResolvedCatalogField | null {
  const entity = definitions.find((definition) => definition.kind === "entity" && definition.id === entityId);
  const field = entity?.fields?.find((item) => item.id === fieldId);
  if (!entity || !field) return null;
  return { entityId: entity.id, fieldId: field.id, valueType: field.valueType };
}

/**
 * Entity fields named by the scoped definitions, including entities those definitions reference.
 * The walk reads ids. It does not interpret labels.
 */
export function referencedCatalogFields(
  definitions: readonly CatalogDefinition[],
  scopeIds: ReadonlySet<string> | null,
): ResolvedCatalogField[] {
  const entityIds = new Set<string>();
  const visit = (value: unknown, depth: number): void => {
    if (depth > 6) return;
    if (typeof value === "string") {
      if (ENTITY_ID.test(value)) entityIds.add(value);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    if (value && typeof value === "object") {
      for (const child of Object.values(value as Record<string, unknown>)) visit(child, depth + 1);
    }
  };
  for (const definition of definitions) {
    if (scopeIds && !scopeIds.has(definition.id)) continue;
    if (definition.kind === "entity") entityIds.add(definition.id);
    visit(definition, 0);
  }
  const fields: ResolvedCatalogField[] = [];
  for (const entityId of [...entityIds].sort()) {
    const entity = definitions.find((definition) => definition.kind === "entity" && definition.id === entityId);
    if (!entity?.fields) continue;
    for (const field of entity.fields) fields.push({ entityId, fieldId: field.id, valueType: field.valueType });
  }
  return fields.sort((left, right) => (left.entityId + "\0" + left.fieldId).localeCompare(right.entityId + "\0" + right.fieldId));
}
