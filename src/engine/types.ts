/** Canonical types shared by the NecroSpec engine and the necro-state.json bridge. */

export const SCHEMA_VERSION = "1.0.0";

/** Git history statistics for one file. Epoch values are in seconds (UTC). */
export interface FileGitStats {
  readonly path: string;
  readonly lastCommitEpoch: number;
  readonly commitCount: number;
  readonly authorCount: number;
}

/** Result of a Git scan. `headEpoch` is null when the repository has no commit. */
export interface GitSnapshot {
  readonly headEpoch: number | null;
  readonly files: ReadonlyMap<string, FileGitStats>;
}

/** Static complexity metrics for one source file. */
export interface FileComplexity {
  readonly path: string;
  readonly lines: number;
  readonly functionCount: number;
  readonly maxCC: number;
  readonly avgCC: number;
}

/** The three sub-scores (each 0-100) feeding the Haunt Score. */
export interface HauntBreakdown {
  readonly age: number;
  readonly complexity: number;
  readonly testPenalty: number;
}

export interface FileHaunt {
  readonly path: string;
  readonly score: number;
  readonly daysInactive: number;
  readonly maxCC: number;
  readonly avgCC: number;
  readonly functionCount: number;
  readonly lines: number;
  readonly commitCount: number;
  readonly authorCount: number;
  readonly hasTest: boolean;
  readonly breakdown: HauntBreakdown;
}

export interface NecroSummary {
  readonly fileCount: number;
  readonly totalLines: number;
  readonly untestedCount: number;
  readonly maxScore: number;
}

export interface NecroState {
  readonly schemaVersion: string;
  /** ISO-8601 reference date used for every age computation. */
  readonly asOf: string;
  readonly repository: string;
  /** Lines-weighted mean of file scores, integer 0-100. */
  readonly totalScore: number;
  readonly summary: NecroSummary;
  readonly files: readonly FileHaunt[];
}
