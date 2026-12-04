/**
 * Crypt registry: audited projects shown by the web project selector. Each audit is
 * interred as `public/data/projects/<name>.necro-state.json` and listed in
 * `public/data/projects.json`; `public/data/necro-state.json` always mirrors the internal project.
 */
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { forgetProjectPath, rememberProjectPath } from "./projectPaths.js";
import { isNecroState } from "../engine/stateGuard.js";
import { writeState } from "../engine/stateExporter.js";
import type { NecroState } from "../engine/types.js";
import { HttpError } from "./http.js";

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
export async function interProject(publicDir: string, name: string, state: NecroState, now = new Date(), sourceDir?: string): Promise<ProjectEntry> {
  const dataDir = join(publicDir, "data");
  const safeName = projectNameOf(name);
  // External projects live only under data/projects/: the host project's files are never overwritten.
  const file = `data/projects/${safeName}.necro-state.json`;
  await writeState(join(publicDir, file), state);

  const registryPath = join(dataDir, "projects.json");
  let list = parseRegistry(await readJson(registryPath));
  const internal = await readJson(join(publicDir, INTERNAL_FILE));
  // data/necro-state.json is the default internal project, mirrored from public/necro-state.json.
  if (isNecroState(internal) && internal.repository === INTERNAL_ID) {
    await writeState(join(dataDir, "necro-state.json"), internal);
    list = upsertProject(list, entryOf(INTERNAL_ID, INTERNAL_NAME, INTERNAL_FILE, internal, now));
  }
  const entry = entryOf(projectIdOf(safeName), safeName.replace(/[_-]+/g, " ").trim(), file, state, now);
  await saveRegistry(registryPath, upsertProject(list, entry));
  // The project's folder, for exorcisms in its own repository (kept outside public/).
  if (sourceDir !== undefined) await rememberProjectPath(dirname(publicDir), entry.id, sourceDir);
  return entry;
}

/** The audited projects of the registry under `publicDir` (empty when missing). */
export async function readRegistry(publicDir: string): Promise<ProjectEntry[]> {
  return parseRegistry(await readJson(join(publicDir, "data", "projects.json")));
}

async function saveRegistry(registryPath: string, list: readonly ProjectEntry[]): Promise<void> {
  const temp = `${registryPath}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(list, null, 2)}\n`, "utf8");
  await rename(temp, registryPath);
}

/** Only registry state files may ever be deleted. */
const EXTERNAL_FILE = /^data\/projects\/[A-Za-z0-9._-]+\.necro-state\.json$/;

/**
 * Disinters an audited project: removes its registry entry and its state file under
 * data/projects/ (the cloned repository in audited-repos/ is kept). Returns the new list.
 * The internal project is the sanctum and can never be removed.
 */
export async function removeProject(publicDir: string, id: string): Promise<ProjectEntry[]> {
  if (id === INTERNAL_ID) throw new HttpError(403, "SANCTUM_PROTECTED", "The internal Crypt sanctum cannot be deleted.");
  const registryPath = join(publicDir, "data", "projects.json");
  const list = parseRegistry(await readJson(registryPath));
  const entry = list.find((candidate) => candidate.id === id);
  if (entry === undefined) throw new HttpError(404, "PROJECT_NOT_FOUND", `No audited project with id ${id}.`);
  const remaining = list.filter((candidate) => candidate.id !== id);
  await saveRegistry(registryPath, remaining);
  if (EXTERNAL_FILE.test(entry.file)) await rm(join(publicDir, entry.file), { force: true });
  await forgetProjectPath(dirname(publicDir), id);
  return remaining;
}
