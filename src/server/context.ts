import { readFile } from "node:fs/promises";
import { isNecroState } from "../engine/stateGuard.js";
import type { NecroState } from "../engine/types.js";
import { HttpError } from "./http.js";

/** Immutable server configuration shared by every route. */
export interface AppContext {
  readonly repoRoot: string;
  readonly stateFile: string;
  readonly lock: OperationLock;
  /** Installation root holding public/ and audited-repos/ for POST /api/audit (default: this install). */
  readonly auditRoot?: string;
}

/** Serializes scans and exorcisms: a second concurrent operation is refused. */
export class OperationLock {
  private busy = false;

  async run<T>(conflictCode: string, task: () => Promise<T>): Promise<T> {
    if (this.busy) {
      throw new HttpError(409, conflictCode, "Another scan or exorcism is already running.");
    }
    this.busy = true;
    try {
      return await task();
    } finally {
      this.busy = false;
    }
  }
}

/** Reads necro-state.json; null when absent, HttpError 500 when corrupted. */
export async function loadState(stateFile: string): Promise<NecroState | null> {
  let raw: string;
  try {
    raw = await readFile(stateFile, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  if (!isNecroState(parsed)) {
    throw new HttpError(500, "INTERNAL_ERROR", "necro-state.json is corrupted; run POST /scan.");
  }
  return parsed;
}
