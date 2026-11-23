import { basename, resolve } from "node:path";
import { analyzeSource } from "./astAnalyzer.js";
import { scanGit } from "./gitScanner.js";
import { buildTestIndex, computeFileHaunt, hasMirrorTest, isTestFile } from "./hauntScore.js";
import { listSourceFiles, readSource } from "./sourceFiles.js";
import { buildState } from "./stateExporter.js";
import type { NecroState } from "./types.js";

export class ScanError extends Error {}

/**
 * Runs the full offline pipeline: Git history + AST complexity -> NecroState.
 * `asOfEpoch` defaults to the date of the HEAD commit, never to the wall clock,
 * so the same repository always yields the same state.
 */
export async function scanRepository(root: string, asOfEpoch?: number): Promise<NecroState> {
  const absolute = resolve(root);
  const [git, paths] = await Promise.all([scanGit(absolute), listSourceFiles(absolute)]);
  const reference = asOfEpoch ?? git.headEpoch;
  if (reference === null) {
    throw new ScanError("Repository has no commit: pass --as-of <ISO date> to set the reference date.");
  }
  const testIndex = buildTestIndex(paths);
  const scored = paths.filter((path) => !isTestFile(path));
  const files = await Promise.all(
    scored.map(async (path) => {
      const complexity = analyzeSource(path, await readSource(absolute, path));
      return computeFileHaunt(complexity, git.files.get(path), hasMirrorTest(path, testIndex), reference);
    }),
  );
  return buildState(basename(absolute), reference, files);
}
