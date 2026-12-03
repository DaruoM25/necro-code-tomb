import fc from "fast-check";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { removeDir } from "../../tests/helpers/gitRepo.js";
import { buildState } from "../engine/stateExporter.js";
import type { NecroState } from "../engine/types.js";
import { INTERNAL_ID, entryOf, interProject, parseRegistry, projectIdOf, projectNameOf, upsertProject, weatherLabel } from "./projectRegistry.js";

const stateOf = (repository: string): NecroState => buildState(repository, 1_700_000_000, []);
const NOW = new Date("2026-12-03T10:00:00.000Z");

describe("names, ids and weather", () => {
  it("normalises repository names from URLs and paths", () => {
    expect(projectNameOf("https://github.com/sindresorhus/chalk.git")).toBe("chalk");
    expect(projectNameOf("git@github.com:me/Ledger-hub-web.git")).toBe("Ledger-hub-web");
    expect(projectNameOf("C:\\code\\H0 Hack the Zero Stack\\")).toBe("H0_Hack_the_Zero_Stack");
    expect(projectNameOf("../..")).toBe("project");
  });

  it("names are always safe file names and ids never take the internal id", () => {
    fc.assert(fc.property(fc.string({ maxLength: 300 }), (s) => /^[A-Za-z0-9._-]{1,100}$/.test(projectNameOf(s)) && !projectNameOf(s).startsWith(".")));
    fc.assert(fc.property(fc.string(), (s) => /^[a-z0-9-]+$/.test(projectIdOf(s)) && projectIdOf(s) !== INTERNAL_ID));
    expect(projectIdOf("H0_Hack_the_Zero_Stack")).toBe("h0-hack-the-zero-stack");
    expect(projectIdOf("necro-code-tomb")).toBe("necro-code-tomb-audit");
  });

  it("labels the weather with the official bands", () => {
    expect([weatherLabel(0), weatherLabel(34), weatherLabel(35), weatherLabel(75), weatherLabel(76), weatherLabel(100)]).toEqual([
      "Clear daybreak", "Clear daybreak", "Misty dawn", "Misty dawn", "Blood-black night", "Blood-black night",
    ]);
  });
});

describe("registry list", () => {
  const a = entryOf("a", "A", "data/projects/a.necro-state.json", stateOf("a"), NOW);
  const b = entryOf("b", "B", "data/projects/b.necro-state.json", stateOf("b"), NOW);

  it("updates an entry in place or appends a new one", () => {
    const updated = { ...a, score: 99 };
    expect(upsertProject([a, b], updated)).toEqual([updated, b]);
    expect(upsertProject([a], b)).toEqual([a, b]);
  });

  it("keeps only valid entries of a parsed projects.json", () => {
    expect(parseRegistry([a, { id: 1 }, null, "x"])).toEqual([a]);
    expect(parseRegistry({ not: "a list" })).toEqual([]);
  });
});

describe("interProject", () => {
  let pub = "";
  beforeEach(async () => {
    pub = await mkdtemp(join(tmpdir(), "necro-reg-"));
  });
  afterEach(async () => removeDir(pub));

  it("never lets an external project take the place of the internal one", async () => {
    await writeFile(join(pub, "necro-state.json"), JSON.stringify(stateOf("Ledger-hub-web")));
    await interProject(pub, "chalk", stateOf("chalk"), NOW);
    const registry = parseRegistry(JSON.parse(await readFile(join(pub, "data", "projects.json"), "utf8")));
    expect(registry.map((p) => p.id)).toEqual(["chalk"]);
    await expect(readFile(join(pub, "data", "necro-state.json"), "utf8")).rejects.toThrow();
  });

  it("writes the project file only under data/projects/, mirrors the internal project and leads the registry with it", async () => {
    await writeFile(join(pub, "necro-state.json"), JSON.stringify(stateOf("necro-code-tomb")));
    const entry = await interProject(pub, "H0_Hack_the_Zero_Stack", stateOf("H0"), NOW);
    expect(entry).toEqual({
      id: "h0-hack-the-zero-stack",
      name: "H0 Hack the Zero Stack",
      file: "data/projects/H0_Hack_the_Zero_Stack.necro-state.json",
      score: 0,
      files: 0,
      weather: "Clear daybreak",
      updatedAt: NOW.toISOString(),
    });
    expect(JSON.parse(await readFile(join(pub, entry.file), "utf8"))).toEqual(stateOf("H0"));
    expect(JSON.parse(await readFile(join(pub, "data", "necro-state.json"), "utf8"))).toEqual(stateOf("necro-code-tomb"));
    const registry = parseRegistry(JSON.parse(await readFile(join(pub, "data", "projects.json"), "utf8")));
    expect(registry.map((p) => [p.id, p.file])).toEqual([
      [INTERNAL_ID, "necro-state.json"],
      ["h0-hack-the-zero-stack", entry.file],
    ]);
    expect(registry[0]?.name).toBe("Necro Code Tomb (Internal)");
  });

  it("re-auditing a project updates its entry instead of duplicating it", async () => {
    await interProject(pub, "chalk", stateOf("chalk"), NOW);
    await interProject(pub, "other", stateOf("other"), NOW);
    const later = new Date("2026-12-04T00:00:00.000Z");
    await interProject(pub, "chalk", stateOf("chalk"), later);
    const registry = parseRegistry(JSON.parse(await readFile(join(pub, "data", "projects.json"), "utf8")));
    expect(registry.map((p) => p.id)).toEqual(["chalk", "other"]);
    expect(registry[0]?.updatedAt).toBe(later.toISOString());
  });
});
