/**
 * Crypt registry: audited projects shown by the web project selector. Each audit is
 * interred as `public/data/projects/<name>.necro-state.json`, mirrored as the active
 * `public/data/necro-state.json`, and listed in `public/data/projects.json`.
 */
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isNecroState } from "../engine/stateGuard.js";
import { writeState } from "../engine/stateExporter.js";
import type { NecroState } from "../engine/types.js";

export interface ProjectEntry {
  readonly id: string;
  readonly name: string;
  /** Path of the state file, relative to `public/` (fetched by the dashboard). */
  readonly file: string;
  readonly score: number;
  readonly files: number;
  readonly weather: string;
  readonly updatedAt: string;
}

/** The host project itself: the dashboard serves it live from the daemon. */
export const INTERNAL_ID = "necro-code-tomb";
const INTERNAL_NAME = "Necro Code Tomb (Internal)";
const INTERNAL_FILE = "necro-state.json";
const MAX_NAME = 100;

/** `https://github.com/a/H0 Hack.git` -> `H0_Hack` (safe as a file name). */
export function projectNameOf(source: string): string {
  const last = source.trim().replace(/[\\/]+$/, "").split(/[\\/:]/).pop() ?? "";
  const name = last
    .replace(/\.git$/i, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "")
    .slice(0, MAX_NAME);
  return name === "" ? "project" : name;
}

/** Stable lowercase id; never collides with the internal project. */
export function projectIdOf(name: string): string {
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "project";
  return id === INTERNAL_ID ? `${id}-audit` : id;
}

/** Same bands as the engine and the Crypt: 0-34 / 35-75 / 76-100. */
export function weatherLabel(score: number): string {
  if (score >= 76) return "Blood-black night";
  if (score >= 35) return "Misty dawn";
  return "Clear daybreak";
}

export function entryOf(id: string, name: string, file: string, state: NecroState, now: Date): ProjectEntry {
  return {
    id,
    name,
    file,
    score: state.totalScore,
    files: state.summary.fileCount,
    weather: weatherLabel(state.totalScore),
    updatedAt: now.toISOString(),
  };
}

function isEntry(value: unknown): value is ProjectEntry {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v["id"] === "string" && typeof v["name"] === "string" && typeof v["file"] === "string" &&
    typeof v["score"] === "number" && typeof v["files"] === "number" &&
    typeof v["weather"] === "string" && typeof v["updatedAt"] === "string"
  );
}

/** Keeps the valid entries of a parsed projects.json (anything else gives an empty registry). */
export function parseRegistry(raw: unknown): ProjectEntry[] {
  return Array.isArray(raw) ? raw.filter(isEntry) : [];
}

/** Replaces the entry with the same id in place, or appends it. */
export function upsertProject(list: readonly ProjectEntry[], entry: ProjectEntry): ProjectEntry[] {
  const index = list.findIndex((candidate) => candidate.id === entry.id);
  return index === -1 ? [...list, entry] : list.map((candidate, i) => (i === index ? entry : candidate));
}

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as unknown;
  } catch {
    return null;
  }
}

/**
 * Inters an audited state in the registry under `publicDir` and returns its entry.
 * The internal project entry is refreshed from `publicDir/necro-state.json` when present.
 */
export async function interProject(publicDir: string, name: string, state: NecroState, now = new Date()): Promise<ProjectEntry> {
  const dataDir = join(publicDir, "data");
  const safeName = projectNameOf(name);
  const file = `data/projects/${safeName}.necro-state.json`;
  await writeState(join(publicDir, file), state);
  await writeState(join(dataDir, "necro-state.json"), state);

  const registryPath = join(dataDir, "projects.json");
  let list = parseRegistry(await readJson(registryPath));
  const internal = await readJson(join(publicDir, INTERNAL_FILE));
  if (isNecroState(internal)) list = upsertProject(list, entryOf(INTERNAL_ID, INTERNAL_NAME, INTERNAL_FILE, internal, now));
  const entry = entryOf(projectIdOf(safeName), safeName.replace(/[_-]+/g, " ").trim(), file, state, now);
  list = upsertProject(list, entry);
  const temp = `${registryPath}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(list, null, 2)}\n`, "utf8");
  await rename(temp, registryPath);
  return entry;
}
