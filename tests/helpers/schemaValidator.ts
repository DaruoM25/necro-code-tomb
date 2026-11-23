/**
 * Minimal JSON Schema (draft 2020-12 subset, as used by OpenAPI 3.1) validator.
 * Supports: $ref, type, const, enum, required, properties, additionalProperties,
 * items, minimum, maximum, minLength, maxLength, pattern and format date-time.
 */
export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };
export type JsonObject = { readonly [key: string]: Json };

export function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Resolves a local `#/a/b/c` JSON pointer inside `root`. */
export function resolveRef(root: JsonObject, ref: string): JsonObject {
  let current: Json = root;
  for (const part of ref.replace(/^#\//, "").split("/")) {
    if (!isObject(current)) throw new Error(`Unresolvable $ref: ${ref}`);
    const next: Json | undefined = current[part];
    if (next === undefined) throw new Error(`Unresolvable $ref: ${ref}`);
    current = next;
  }
  if (!isObject(current)) throw new Error(`$ref does not point to a schema: ${ref}`);
  return current;
}

function typeMatches(type: string, value: unknown): boolean {
  switch (type) {
    case "object": return isObject(value);
    case "array": return Array.isArray(value);
    case "string": return typeof value === "string";
    case "boolean": return typeof value === "boolean";
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "integer": return typeof value === "number" && Number.isInteger(value);
    default: throw new Error(`Unsupported type: ${type}`);
  }
}

function checkScalar(schema: JsonObject, value: unknown, at: string): string[] {
  const errors: string[] = [];
  const { minimum, maximum, minLength, maxLength, pattern, format } = schema;
  if (typeof value === "number") {
    if (typeof minimum === "number" && value < minimum) errors.push(`${at}: ${value} < ${minimum}`);
    if (typeof maximum === "number" && value > maximum) errors.push(`${at}: ${value} > ${maximum}`);
  }
  if (typeof value === "string") {
    if (typeof minLength === "number" && value.length < minLength) errors.push(`${at}: too short`);
    if (typeof maxLength === "number" && value.length > maxLength) errors.push(`${at}: too long`);
    if (typeof pattern === "string" && !new RegExp(pattern, "u").test(value)) errors.push(`${at}: pattern`);
    if (format === "date-time" && Number.isNaN(Date.parse(value))) errors.push(`${at}: not a date-time`);
  }
  return errors;
}

function checkObject(root: JsonObject, schema: JsonObject, value: JsonObject, at: string): string[] {
  const errors: string[] = [];
  const properties = isObject(schema["properties"]) ? schema["properties"] : {};
  const required = Array.isArray(schema["required"]) ? schema["required"] : [];
  for (const key of required) {
    if (typeof key === "string" && !(key in value)) errors.push(`${at}: missing "${key}"`);
  }
  for (const [key, child] of Object.entries(value)) {
    const sub = properties[key];
    if (sub === undefined) {
      if (schema["additionalProperties"] === false) errors.push(`${at}: unexpected "${key}"`);
    } else if (isObject(sub)) {
      errors.push(...validate(root, sub, child, `${at}.${key}`));
    }
  }
  return errors;
}

/** Returns the list of violations (empty when `value` satisfies `schema`). */
export function validate(root: JsonObject, schema: JsonObject, value: unknown, at = "$"): string[] {
  const ref = schema["$ref"];
  if (typeof ref === "string") return validate(root, resolveRef(root, ref), value, at);

  const errors: string[] = [];
  const type = schema["type"];
  if (typeof type === "string" && !typeMatches(type, value)) return [`${at}: expected ${type}`];
  if ("const" in schema && schema["const"] !== value) errors.push(`${at}: expected const ${JSON.stringify(schema["const"])}`);
  const allowed = schema["enum"];
  if (Array.isArray(allowed) && !allowed.includes(value)) errors.push(`${at}: not in enum`);

  errors.push(...checkScalar(schema, value, at));
  if (isObject(value)) errors.push(...checkObject(root, schema, value, at));
  const items = schema["items"];
  if (Array.isArray(value) && isObject(items)) {
    value.forEach((item: unknown, index) => errors.push(...validate(root, items, item, `${at}[${index}]`)));
  }
  return errors;
}
