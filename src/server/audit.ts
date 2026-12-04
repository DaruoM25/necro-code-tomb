/**
 * POST /api/audit: exhumes a public Git repository (or opens a local folder), scans it
 * offline and inters the result in the Crypt registry.
 */
import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gitSucceeds } from "../engine/gitExec.js";
import { ScanError, scanRepository } from "../engine/scan.js";
import type { NecroState } from "../engine/types.js";
import { HttpError } from "./http.js";
import { interProject, projectNameOf, type ProjectEntry } from "./projectRegistry.js";

const execFileAsync = promisify(execFile);

/** Installation root holding `public/` and `audited-repos/` (src/server or dist/server -> ../..). */
export const INSTALL_ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const SOURCE_MAX_LENGTH = 2048;
/** A clone that hangs (huge repository, dead network) must not hold the operation lock forever. */
export const CLONE_TIMEOUT_MS = 5 * 60 * 1000;

export type AuditSource = { readonly kind: "git"; readonly url: string } | { readonly kind: "local"; readonly path: string };

export interface AuditResult {
  readonly project: ProjectEntry;
  readonly state: NecroState;
}

/** http(s), ssh and scp-like URLs only: other Git transports (ext::, file::) can run commands. */
const GIT_URL = /^(?:https?:\/\/|ssh:\/\/|git:\/\/|git@)[^\s]+$/;
const TRANSPORT = /^[A-Za-z][A-Za-z0-9+.-]*::/;

function invalid(message: string): HttpError {
  return new HttpError(400, "INVALID_SOURCE", message);
}

/** Git URL or local directory path; anything else is refused. */
export function classifySource(raw: string): AuditSource {
  const source = raw.trim();
  if (source === "" || source.length > SOURCE_MAX_LENGTH) throw invalid(`source must be 1 to ${SOURCE_MAX_LENGTH} characters.`);
  if (source.startsWith("-") || TRANSPORT.test(source)) throw invalid("Unsupported Git transport.");
  if (GIT_URL.test(source)) return { kind: "git", url: source };
  if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(source)) throw invalid("Only http(s), ssh and git URLs are accepted.");
  return { kind: "local", path: source };
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

async function runGit(cwd: string, args: readonly string[]): Promise<void> {
  try {
    // No credential prompt: a private repository fails fast instead of waiting forever.
    await execFileAsync("git", [...args], { cwd, timeout: CLONE_TIMEOUT_MS, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  } catch (error) {
    const detail = error instanceof Error && "stderr" in error && typeof error.stderr === "string" ? error.stderr.trim().split("\n").pop() : undefined;
    throw new HttpError(502, "CLONE_FAILED", `git ${args[0] ?? ""} failed${detail ? `: ${detail}` : "."}`);
  }
}

/** Clones into `<root>/audited-repos/<name>` (full history), or fast-forwards an existing clone. */
async function exhume(root: string, url: string): Promise<{ dir: string; name: string }> {
  const name = projectNameOf(url);
  const reposDir = join(root, "audited-repos");
  const dir = join(reposDir, name);
  if (await isDirectory(join(dir, ".git"))) {
    await runGit(dir, ["pull", "--ff-only"]);
  } else if (await isDirectory(dir)) {
    throw new HttpError(409, "CLONE_CONFLICT", `audited-repos/${name} exists and is not a Git repository.`);
  } else {
    await runGit(root, ["clone", "--", url, dir]);
  }
  return { dir, name };
}

/** Runs the whole audit; `root` is the installation root (injectable in tests). */
export async function runAudit(root: string, raw: string): Promise<AuditResult> {
  const source = classifySource(raw);
  let target: { dir: string; name: string };
  if (source.kind === "git") {
    target = await exhume(root, source.url);
  } else {
    const dir = resolve(root, source.path);
    if (!(await isDirectory(dir))) throw new HttpError(404, "SOURCE_NOT_FOUND", `No directory at ${source.path}.`);
    // The Haunt Score needs a Git history (file age, commits).
    if (!(await gitSucceeds(dir, ["rev-parse", "--is-inside-work-tree"]))) throw invalid(`${source.path} is not inside a Git repository.`);
    target = { dir, name: projectNameOf(dir) };
  }
  let state: NecroState;
  try {
    state = await scanRepository(target.dir);
  } catch (error) {
    if (error instanceof ScanError) throw invalid(error.message);
    throw error;
  }
  const project = await interProject(join(root, "public"), target.name, state, new Date(), target.dir);
  return { project, state };
}
