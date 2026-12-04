import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { isNecroState } from "../../src/engine/stateGuard.js";
import { SOURCE_MAX_LENGTH } from "../../src/server/audit.js";
import type { ProjectEntry } from "../../src/server/projectRegistry.js";
import { ROUTES } from "../../src/server/routes.js";
import { FILE_PATH_MAX_LENGTH, FILE_PATH_PATTERN_SOURCE, PROJECT_ID_PATTERN_SOURCE } from "../../src/server/validation.js";
import {
  SCHEMA_VERSION,
  type FileHaunt,
  type HauntBreakdown,
  type NecroState,
  type NecroSummary,
} from "../../src/engine/types.js";
import { isObject, resolveRef, validate, type JsonObject } from "../helpers/schemaValidator.js";

/**
 * Compile-time exhaustive key maps: adding or removing a property in types.ts
 * breaks `npm run typecheck` here until the test (and the OpenAPI file) follow.
 */
const KEYS = {
  NecroState: { schemaVersion: 1, asOf: 1, repository: 1, totalScore: 1, summary: 1, files: 1 } satisfies Record<keyof NecroState, 1>,
  NecroSummary: { fileCount: 1, totalLines: 1, untestedCount: 1, maxScore: 1 } satisfies Record<keyof NecroSummary, 1>,
  HauntBreakdown: { age: 1, complexity: 1, testPenalty: 1 } satisfies Record<keyof HauntBreakdown, 1>,
  FileHaunt: {
    path: 1, score: 1, daysInactive: 1, maxCC: 1, avgCC: 1, functionCount: 1, lines: 1,
    commitCount: 1, authorCount: 1, hasTest: 1, breakdown: 1,
  } satisfies Record<keyof FileHaunt, 1>,
  ProjectEntry: { id: 1, name: 1, file: 1, score: 1, files: 1, weather: 1, updatedAt: 1 } satisfies Record<keyof ProjectEntry, 1>,
};

async function loadSpec(): Promise<JsonObject> {
  const doc: unknown = parse(await readFile("docs/openapi.yaml", "utf8"));
  if (!isObject(doc)) throw new Error("openapi.yaml is not an object");
  return doc;
}

const schemaOf = (spec: JsonObject, name: string): JsonObject => resolveRef(spec, `#/components/schemas/${name}`);

describe("docs/openapi.yaml structure", () => {
  it("is OpenAPI 3.1 and documents exactly the routes the server implements", async () => {
    const spec = await loadSpec();
    expect(spec["openapi"]).toMatch(/^3\.1\.\d+$/);
    const paths = spec["paths"];
    if (!isObject(paths)) throw new Error("paths missing");
    expect(Object.keys(paths).sort()).toEqual([...ROUTES.keys()].sort());
    expect(Object.keys(paths).sort()).toEqual(["/api/audit", "/api/exorcisms/run", "/api/projects/remove", "/exorcise", "/scan", "/state"]);
    expect(Object.keys(paths["/api/audit"] as JsonObject)).toContain("post");
    expect(Object.keys(paths["/state"] as JsonObject)).toContain("get");
    expect(Object.keys(paths["/scan"] as JsonObject)).toContain("post");
    expect(Object.keys(paths["/exorcise"] as JsonObject)).toContain("post");
  });

  it("has no dangling $ref", async () => {
    const spec = await loadSpec();
    const refs = [...JSON.stringify(spec).matchAll(/"\$ref":"(#[^"]+)"/g)].map((m) => m[1] ?? "");
    expect(refs.length).toBeGreaterThan(10);
    for (const ref of refs) expect(() => resolveRef(spec, ref)).not.toThrow();
  });
});

describe("types.ts <-> openapi.yaml", () => {
  it.each(Object.entries(KEYS))("%s: properties and required list match types.ts exactly", async (name, keys) => {
    const schema = schemaOf(await loadSpec(), name);
    const properties = schema["properties"];
    const required = schema["required"];
    const expected = Object.keys(keys).sort();
    expect(isObject(properties) && Object.keys(properties).sort()).toEqual(expected);
    const requiredList: readonly unknown[] = Array.isArray(required) ? required : [];
    expect(requiredList.map(String).sort()).toEqual(expected);
    expect(schema["additionalProperties"]).toBe(false);
  });

  it("schemaVersion const equals SCHEMA_VERSION", async () => {
    const props = schemaOf(await loadSpec(), "NecroState")["properties"];
    const version = isObject(props) ? props["schemaVersion"] : undefined;
    expect(isObject(version) && version["const"]).toBe(SCHEMA_VERSION);
  });

  it("score bounds and primitive kinds follow the engine", async () => {
    const spec = await loadSpec();
    expect(schemaOf(spec, "Score")).toMatchObject({ type: "integer", minimum: 0, maximum: 100 });
    expect(schemaOf(spec, "SubScore")).toMatchObject({ type: "number", minimum: 0, maximum: 100 });
    expect(schemaOf(spec, "HauntBreakdown")["properties"]).toMatchObject({ testPenalty: { enum: [0, 100] } });
    expect(schemaOf(spec, "FileHaunt")["properties"]).toMatchObject({
      hasTest: { type: "boolean" },
      daysInactive: { type: "integer" },
      avgCC: { type: "number" },
    });
  });
});

describe("generated state satisfies the OpenAPI schema", () => {
  it("public/necro-state.json is valid for both the guard and the OpenAPI NecroState schema", async () => {
    const spec = await loadSpec();
    const state: unknown = JSON.parse(await readFile("public/necro-state.json", "utf8"));
    expect(isNecroState(state)).toBe(true);
    expect(validate(spec, schemaOf(spec, "NecroState"), state)).toEqual([]);
  });

  it("the schema validator really rejects drifted payloads", async () => {
    const spec = await loadSpec();
    const state: unknown = JSON.parse(await readFile("public/necro-state.json", "utf8"));
    if (!isObject(state)) throw new Error("state is not an object");
    const schema = schemaOf(spec, "NecroState");
    expect(validate(spec, schema, { ...state, totalScore: 101 }).length).toBeGreaterThan(0);
    expect(validate(spec, schema, { ...state, extra: true }).length).toBeGreaterThan(0);
    expect(validate(spec, schema, { ...state, schemaVersion: "2.0.0" }).length).toBeGreaterThan(0);
  });
});

describe("server implementation <-> openapi.yaml", () => {
  it("filePath validation uses the exact pattern and length of ExorciseRequest", async () => {
    const props = schemaOf(await loadSpec(), "ExorciseRequest")["properties"];
    const filePath = isObject(props) ? props["filePath"] : undefined;
    expect(filePath).toMatchObject({ pattern: FILE_PATH_PATTERN_SOURCE, maxLength: FILE_PATH_MAX_LENGTH, minLength: 1 });
  });

  it("project id validation uses the exact pattern of RemoveProjectRequest and ProjectExorciseRequest", async () => {
    const spec = await loadSpec();
    const remove = schemaOf(spec, "RemoveProjectRequest")["properties"];
    expect(isObject(remove) ? remove["id"] : undefined).toMatchObject({ pattern: PROJECT_ID_PATTERN_SOURCE });
    const run = schemaOf(spec, "ProjectExorciseRequest")["properties"];
    expect(isObject(run) ? run["projectId"] : undefined).toMatchObject({ pattern: PROJECT_ID_PATTERN_SOURCE });
    expect(isObject(run) ? run["filePath"] : undefined).toMatchObject({ pattern: FILE_PATH_PATTERN_SOURCE, maxLength: FILE_PATH_MAX_LENGTH });
  });

  it("source validation uses the exact length of AuditRequest", async () => {
    const props = schemaOf(await loadSpec(), "AuditRequest")["properties"];
    expect(isObject(props) ? props["source"] : undefined).toMatchObject({ maxLength: SOURCE_MAX_LENGTH, minLength: 1 });
  });

  it("every operation documents 403, 500 and its success status", async () => {
    const paths = (await loadSpec())["paths"] as JsonObject;
    const expected = { "/state": ["get", "200"], "/scan": ["post", "200"], "/exorcise": ["post", "201"], "/api/audit": ["post", "201"], "/api/projects/remove": ["post", "200"], "/api/exorcisms/run": ["post", "201"] } as const;
    for (const [path, [method, success]] of Object.entries(expected)) {
      const operation = (paths[path] as JsonObject)[method] as JsonObject;
      expect(Object.keys(operation["responses"] as JsonObject)).toEqual(expect.arrayContaining([success, "403", "500"]));
    }
  });
});