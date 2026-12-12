import { z } from 'zod';

/**
 * Kind of a node schema field: the form picks a widget by it. A kind the
 * recognizer does not know is `Raw`: the field is edited as JSON text of the subnode and is not
 * lost.
 */
export const FIELD_KIND = {
  String: 'string',
  Duration: 'duration',
  Int: 'int',
  Number: 'number',
  Boolean: 'boolean',
  Enum: 'enum',
  Literal: 'literal',
  List: 'list',
  EnumList: 'enumList',
  Scalar: 'scalar',
  Group: 'group',
  BooleanGroup: 'booleanGroup',
  Raw: 'raw',
} as const;

export type FieldKind = (typeof FIELD_KIND)[keyof typeof FIELD_KIND];

/** A node field parsed from the schema: everything the widget needs, without the schema itself. */
export interface FieldPlan {
  key: string;
  /** Path from the node root: `['tls', 'reality', 'public_key']`. */
  path: string[];
  kind: FieldKind;
  /** `enum` and `enumList` values; for `literal` its single value. */
  options?: string[];
  /** Group fields; for `booleanGroup` the object's fields without its flag. */
  children?: FieldPlan[];
  /** A list the schema also accepts as a single value: `"a"` instead of `["a"]`. */
  listable?: boolean;
}

/** A variant of the registry's discriminated union: the `type` value and the node schema. */
export interface SchemaVariant {
  type: string;
  schema: z.core.$ZodType;
}

/**
 * Path depth up to which nested objects are expanded as groups. Deeper,
 * the group goes into `raw` as a whole: in the fork schema nesting is at most three
 * (`anytls.tls.acme.external_account`), and self-references go through a union and do not
 * become a group — the limit insures against future ones.
 */
const MAX_DEPTH = 4;

/**
 * The Go duration pattern with which `tools/schemagen` prints `badoption.Duration`
 * (`durationPattern` in `overrides.go`). A string with this pattern is a duration,
 * not arbitrary text: the field gets a format hint by it.
 */
const DURATION_SOURCE = String.raw`^-?(?:\d+(?:\.\d+)?(?:ns|us|µs|ms|s|m|h|d|w))+$`;

/** Key of the flag in the object form of a `booleanGroup` field: `true` means `{ enabled: true }`. */
export const BOOLEAN_GROUP_FLAG = 'enabled';

/** Formats of `z.int()` and its kin: an integer, not an arbitrary number. */
const INT_FORMATS: ReadonlySet<string> = new Set(['safeint', 'int32', 'uint32']);

/** Wrappers that do not change the field kind: the schema under them is the field. */
export function unwrap(schema: z.core.$ZodType): z.core.$ZodType {
  let inner = schema;

  while (
    inner instanceof z.core.$ZodOptional ||
    inner instanceof z.core.$ZodNullable ||
    inner instanceof z.core.$ZodDefault
  ) {
    inner = inner._zod.def.innerType;
  }

  return inner;
}

/** Kind of a value field: string, number, flag, enumeration. `null` means not a value. */
function valueKind(schema: z.core.$ZodType): Pick<FieldPlan, 'kind' | 'options'> | null {
  if (schema instanceof z.core.$ZodString) {
    return { kind: isDuration(schema) ? FIELD_KIND.Duration : FIELD_KIND.String };
  }

  if (schema instanceof z.core.$ZodNumberFormat) {
    return { kind: INT_FORMATS.has(schema._zod.def.format) ? FIELD_KIND.Int : FIELD_KIND.Number };
  }

  if (schema instanceof z.core.$ZodNumber) {
    return { kind: FIELD_KIND.Number };
  }

  if (schema instanceof z.core.$ZodBoolean) {
    return { kind: FIELD_KIND.Boolean };
  }

  if (schema instanceof z.core.$ZodEnum) {
    const options = Object.values(schema._zod.def.entries);

    return options.every((option) => typeof option === 'string') ? { kind: FIELD_KIND.Enum, options } : null;
  }

  if (schema instanceof z.core.$ZodLiteral) {
    const [value] = schema._zod.def.values;

    return typeof value === 'string' ? { kind: FIELD_KIND.Literal, options: [value] } : null;
  }

  return null;
}

function isDuration(schema: z.core.$ZodString): boolean {
  return (schema._zod.def.checks ?? []).some(
    (check) => check instanceof z.core.$ZodCheckRegex && check._zod.def.pattern.source === DURATION_SOURCE
  );
}

/**
 * List element: an array `X[]` or listable `X | X[]` — this is how the fork prints
 * `badoption.Listable`, which also accepts a single value.
 */
function listElement(schema: z.core.$ZodType): { element: z.core.$ZodType; listable: boolean } | null {
  if (schema instanceof z.core.$ZodArray) {
    return { element: unwrap(schema._zod.def.element), listable: false };
  }

  if (!(schema instanceof z.core.$ZodUnion)) {
    return null;
  }

  const [single, many, ...rest] = schema._zod.def.options.map(unwrap);

  if (rest.length > 0 || !(many instanceof z.core.$ZodArray)) {
    return null;
  }

  const element = unwrap(many._zod.def.element);
  const singleKind = valueKind(single);
  const elementKind = valueKind(element);

  return singleKind !== null && elementKind !== null && singleKind.kind === elementKind.kind
    ? { element, listable: true }
    : null;
}

/** Union of strings and numbers (`FwMark`, `UDPTimeoutCompat`): one input field. */
function isScalarUnion(schema: z.core.$ZodType): boolean {
  if (!(schema instanceof z.core.$ZodUnion) || schema instanceof z.core.$ZodDiscriminatedUnion) {
    return false;
  }

  return schema._zod.def.options.every((option) => {
    const kind = valueKind(unwrap(option))?.kind;

    return (
      kind === FIELD_KIND.String ||
      kind === FIELD_KIND.Duration ||
      kind === FIELD_KIND.Int ||
      kind === FIELD_KIND.Number
    );
  });
}

/**
 * Object of a union of a flag and an object with that flag (`OptimisticDNSOptions`,
 * `UDPOverTCPOptions`): the object form adds details to the flag. `null` for any other union.
 */
function booleanGroupObject(schema: z.core.$ZodType): z.core.$ZodObject | null {
  if (!(schema instanceof z.core.$ZodUnion) || schema instanceof z.core.$ZodDiscriminatedUnion) {
    return null;
  }

  const [first, second, ...rest] = schema._zod.def.options.map(unwrap);
  const object = first instanceof z.core.$ZodObject ? first : second;
  const flag = object === first ? second : first;

  if (rest.length > 0 || !(object instanceof z.core.$ZodObject) || !(flag instanceof z.core.$ZodBoolean)) {
    return null;
  }

  const enabled = Object.entries(object._zod.def.shape).find(([key]) => key === BOOLEAN_GROUP_FLAG)?.[1];

  return enabled !== undefined && unwrap(enabled) instanceof z.core.$ZodBoolean ? object : null;
}

function planField(key: string, path: string[], schema: z.core.$ZodType): FieldPlan {
  const inner = unwrap(schema);
  const value = valueKind(inner);

  if (value !== null) {
    return { key, path, ...value };
  }

  const list = listElement(inner);
  const element = list === null ? null : valueKind(list.element);

  if (list !== null && element !== null) {
    if (element.kind === FIELD_KIND.Enum) {
      return { key, path, kind: FIELD_KIND.EnumList, options: element.options, listable: list.listable };
    }

    if (element.kind === FIELD_KIND.String || element.kind === FIELD_KIND.Duration) {
      return { key, path, kind: FIELD_KIND.List, listable: list.listable };
    }
  }

  if (isScalarUnion(inner)) {
    return { key, path, kind: FIELD_KIND.Scalar };
  }

  const toggled = booleanGroupObject(inner);

  if (toggled !== null && path.length < MAX_DEPTH) {
    const children = planShape(toggled, path).filter((child) => child.key !== BOOLEAN_GROUP_FLAG);

    return { key, path, kind: FIELD_KIND.BooleanGroup, children };
  }

  if (inner instanceof z.core.$ZodObject && path.length < MAX_DEPTH) {
    return { key, path, kind: FIELD_KIND.Group, children: planShape(inner, path) };
  }

  return { key, path, kind: FIELD_KIND.Raw };
}

function planShape(schema: z.core.$ZodObject, parent: string[]): FieldPlan[] {
  return Object.entries(schema._zod.def.shape).map(([key, field]) => planField(key, [...parent, key], field));
}

/**
 * Node form plan: the fields of the schema object in schema order, nested objects as
 * groups. A schema that is not an object has no fields.
 *
 * The only place in the panel that reads Zod's internal representation
 * (`_zod.def`): a Zod major bump touches only this module.
 */
export function toFieldPlan(schema: z.core.$ZodType): FieldPlan[] {
  const inner = unwrap(schema);

  return inner instanceof z.core.$ZodObject ? planShape(inner, []) : [];
}

/**
 * Variants of a union discriminated by `type`: the fork's type registry. A variant
 * whose `type` is not a string literal is skipped; a non-union has no variants.
 */
export function toVariants(union: z.core.$ZodType): SchemaVariant[] {
  const inner = unwrap(union);

  if (!(inner instanceof z.core.$ZodDiscriminatedUnion) || inner._zod.def.discriminator !== 'type') {
    return [];
  }

  return inner._zod.def.options.flatMap((option) => {
    const variant = unwrap(option);
    const discriminator = variant instanceof z.core.$ZodObject ? variant._zod.def.shape.type : undefined;
    const literal = discriminator === undefined ? null : valueKind(unwrap(discriminator));
    const type = literal?.kind === FIELD_KIND.Literal ? literal.options?.[0] : undefined;

    return type === undefined ? [] : [{ type, schema: option }];
  });
}

/** Discriminator values observed on a JSON object for resolving union variants. */
export interface ObjectDiscriminators {
  type?: string;
  action?: string;
}

/** Known-property lookup for a resolved schema object or record map. */
export interface ObjectSchemaLookup {
  /** True for `z.record(...)` maps where every property key is valid. */
  open: boolean;
  /** Returns the child schema for a known property key, or `null` if unknown. */
  property(key: string): z.core.$ZodType | null;
}

const OBJECT_PROPERTY_CACHE = new WeakMap<z.core.$ZodObject, Map<string, z.core.$ZodType | null>>();
const VARIANT_MAP_CACHE = new WeakMap<z.core.$ZodDiscriminatedUnion, ReadonlyMap<string, z.core.$ZodType>>();
const LITERAL_FIELD_CACHE = new WeakMap<z.core.$ZodObject, { type?: string; action?: string }>();

function cachedObjectProperty(schema: z.core.$ZodObject, key: string): z.core.$ZodType | null {
  let cache = OBJECT_PROPERTY_CACHE.get(schema);
  if (cache === undefined) {
    cache = new Map();
    OBJECT_PROPERTY_CACHE.set(schema, cache);
  }

  if (cache.has(key)) {
    return cache.get(key) ?? null;
  }

  const shape = schema._zod.def.shape;
  const field = Object.hasOwn(shape, key) ? shape[key] : null;
  cache.set(key, field ?? null);

  return field ?? null;
}

function cachedVariantMap(union: z.core.$ZodDiscriminatedUnion): ReadonlyMap<string, z.core.$ZodType> {
  const existing = VARIANT_MAP_CACHE.get(union);
  if (existing !== undefined) return existing;

  const discriminator = union._zod.def.discriminator;
  const map = new Map<string, z.core.$ZodType>();

  for (const option of union._zod.def.options) {
    const variant = unwrap(option);
    if (!(variant instanceof z.core.$ZodObject)) continue;
    const field = cachedObjectProperty(variant, discriminator);
    if (field === null) continue;
    const literal = valueKind(unwrap(field));
    const value = literal?.kind === FIELD_KIND.Literal ? literal.options?.[0] : undefined;
    if (value !== undefined) {
      map.set(value, option);
    }
  }

  VARIANT_MAP_CACHE.set(union, map);

  return map;
}

function cachedLiteralFields(schema: z.core.$ZodObject): { type?: string; action?: string } {
  const existing = LITERAL_FIELD_CACHE.get(schema);
  if (existing !== undefined) return existing;

  const result: { type?: string; action?: string } = {};

  for (const key of ['type', 'action'] as const) {
    const field = cachedObjectProperty(schema, key);
    if (field === null) continue;
    const literal = valueKind(unwrap(field));
    if (literal?.kind === FIELD_KIND.Literal && literal.options?.[0] !== undefined) {
      result[key] = literal.options[0];
    }
  }

  LITERAL_FIELD_CACHE.set(schema, result);

  return result;
}

function isObjectBranchCompatible(schema: z.core.$ZodObject, discriminators?: ObjectDiscriminators): boolean {
  if (discriminators === undefined) return true;
  const literals = cachedLiteralFields(schema);
  if (literals.type !== undefined && discriminators.type !== undefined && literals.type !== discriminators.type) {
    return false;
  }
  if (
    literals.action !== undefined &&
    discriminators.action !== undefined &&
    literals.action !== discriminators.action
  ) {
    return false;
  }

  return true;
}

function collectObjectLookups(schema: z.core.$ZodType, discriminators?: ObjectDiscriminators): ObjectSchemaLookup[] {
  const inner = unwrap(schema);

  if (inner instanceof z.core.$ZodDiscriminatedUnion) {
    const key = inner._zod.def.discriminator;
    let value: string | undefined;
    if (key === 'type') value = discriminators?.type;
    else if (key === 'action') value = discriminators?.action;

    if (value === undefined) {
      const lookups: ObjectSchemaLookup[] = [];
      for (const option of inner._zod.def.options) {
        lookups.push(...collectObjectLookups(option, discriminators));
      }

      return lookups;
    }
    const variant = cachedVariantMap(inner).get(value);

    return variant === undefined ? [] : collectObjectLookups(variant, discriminators);
  }

  if (inner instanceof z.core.$ZodObject) {
    if (!isObjectBranchCompatible(inner, discriminators)) return [];

    return [{ open: false, property: (key) => cachedObjectProperty(inner, key) }];
  }

  if (inner instanceof z.core.$ZodRecord) {
    const valueType = inner._zod.def.valueType;

    return [{ open: true, property: () => valueType }];
  }

  if (inner instanceof z.core.$ZodUnion) {
    const lookups: ObjectSchemaLookup[] = [];
    for (const option of inner._zod.def.options) {
      lookups.push(...collectObjectLookups(option, discriminators));
    }

    return lookups;
  }

  return [];
}

const MIN_UNION_OPTIONS = 2;

function combineSchemas(schemas: readonly z.core.$ZodType[]): z.core.$ZodType | null {
  if (schemas.length === 0) return null;
  if (schemas.length === 1) return schemas[0];

  return z.union([schemas[0], schemas[1], ...schemas.slice(MIN_UNION_OPTIONS)]);
}

/**
 * Resolves known properties for a JSON object against `schema`, using `discriminators`
 * (`type` / `action`) to narrow discriminated or plain unions. Returns `null` when the
 * object variant is unrecognized or the schema does not accept an object.
 */
export function resolveObjectSchema(
  schema: z.core.$ZodType | null,
  discriminators?: ObjectDiscriminators
): ObjectSchemaLookup | null {
  if (schema === null) return null;

  const lookups = collectObjectLookups(schema, discriminators);
  if (lookups.length === 0) return null;
  if (lookups.length === 1) return lookups[0];

  const open = lookups.some((lookup) => lookup.open);

  return {
    open,
    property(key: string): z.core.$ZodType | null {
      const matches: z.core.$ZodType[] = [];
      for (const lookup of lookups) {
        const matched = lookup.property(key);
        if (matched !== null) matches.push(matched);
      }

      return combineSchemas(matches);
    },
  };
}

/** Resolves the element schema of an array (or a union containing an array). */
export function resolveArrayElementSchema(schema: z.core.$ZodType | null): z.core.$ZodType | null {
  if (schema === null) return null;

  const inner = unwrap(schema);

  if (inner instanceof z.core.$ZodArray) {
    return unwrap(inner._zod.def.element);
  }

  if (inner instanceof z.core.$ZodUnion && !(inner instanceof z.core.$ZodDiscriminatedUnion)) {
    const elements: z.core.$ZodType[] = [];
    for (const option of inner._zod.def.options) {
      const unwrappedOption = unwrap(option);
      if (unwrappedOption instanceof z.core.$ZodArray) {
        elements.push(unwrap(unwrappedOption._zod.def.element));
      }
    }

    return combineSchemas(elements);
  }

  return null;
}

/** Walks `path` from `root` to obtain the schema governing a nested entry. */
export function resolveSchemaAtPath(root: z.core.$ZodType, path: readonly (string | number)[]): z.core.$ZodType | null {
  let current: z.core.$ZodType | null = root;

  for (const segment of path) {
    if (current === null) return null;
    if (typeof segment === 'number') {
      current = resolveArrayElementSchema(current);
    } else {
      const lookup = resolveObjectSchema(current);
      current = lookup === null ? null : lookup.property(segment);
    }
  }

  return current;
}
