import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { repositoryScore } from "./hauntScore.js";
import { isNecroState } from "./stateGuard.js";
import { SCHEMA_VERSION, type FileHaunt, type NecroState } from "./types.js";

/** Assembles the canonical, deterministic state (files sorted by path). */
export function buildState(
  repository: string,
  asOfEpoch: number,
  files: readonly FileHaunt[],
): NecroState {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return {
    schemaVersion: SCHEMA_VERSION,
    asOf: new Date(asOfEpoch * 1000).toISOString(),
    repository,
    totalScore: repositoryScore(sorted),
    summary: {
      fileCount: sorted.length,
      totalLines: sorted.reduce((sum, file) => sum + file.lines, 0),
      untestedCount: sorted.filter((file) => !file.hasTest).length,
      maxScore: sorted.reduce((max, file) => Math.max(max, file.score), 0),
    },
    files: sorted,
  };
}

/** Validates then writes the state atomically (temp file + rename). */
export async function writeState(outPath: string, state: NecroState): Promise<void> {
  if (!isNecroState(JSON.parse(JSON.stringify(state)) as unknown)) {
    throw new Error("Refusing to write: state does not match the necro-state.json schema.");
  }
  await mkdir(dirname(outPath), { recursive: true });
  const temp = `${outPath}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  await rename(temp, outPath);
}
