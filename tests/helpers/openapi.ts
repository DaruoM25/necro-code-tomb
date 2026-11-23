import { readFileSync } from "node:fs";
import { expect } from "vitest";
import { parse } from "yaml";
import { isObject, resolveRef, validate, type JsonObject } from "./schemaValidator.js";

function loadSpec(): JsonObject {
  const doc: unknown = parse(readFileSync("docs/openapi.yaml", "utf8"));
  if (!isObject(doc)) throw new Error("docs/openapi.yaml is not an object");
  return doc;
}

const spec = loadSpec();

/** Asserts that `body` satisfies `#/components/schemas/<name>` of docs/openapi.yaml. */
export function expectConforms(name: string, body: unknown): void {
  const schema = resolveRef(spec, `#/components/schemas/${name}`);
  expect(validate(spec, schema, body), `${name} conformance`).toEqual([]);
}

/** Asserts an error payload conforms to `Error` and carries the expected code. */
export function expectError(body: unknown, code: string): void {
  expectConforms("Error", body);
  expect(body).toMatchObject({ code });
}
