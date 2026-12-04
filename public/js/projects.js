// Crypt registry on the dashboard side: the audited projects (data/projects.json), their
// states, and the exhumation of a new project through the daemon (POST /api/audit).
import { DAEMON_URL, EXORCISE_TIMEOUT_MS, defaultFetch, describeError, errorOf, requestJson } from "./api.js";
import { translate } from "./i18n.js";
import { isTombState } from "./model.js";

/** @typedef {import("./api.js").ApiOptions} ApiOptions */
/** @typedef {import("./model.js").TombState} TombState */

/**
 * One entry of data/projects.json (see ProjectEntry in docs/openapi.yaml).
 * @typedef {object} ProjectEntry
 * @property {string} id
 * @property {string} name
 * @property {string} file state file, relative to the dashboard root
 * @property {number} score
 * @property {number} files
 * @property {string} weather
 * @property {string} updatedAt
 */

/** @typedef {{ ok: true, project: ProjectEntry, state: TombState } | { ok: false, code: string, message: string }} AuditOutcome */

export const REGISTRY_URL = "./data/projects.json";
/** The host project: always shown live from the daemon (or its fallback), never from the registry copy. */
export const INTERNAL_ID = "necro-code-tomb";
export const REGISTRY_TIMEOUT_MS = 3000;
/** Cloning and scanning a large repository takes time. */
export const AUDIT_TIMEOUT_MS = 10 * 60 * 1000;

/** Only state files of the registry are fetched, never an arbitrary URL. */
const PROJECT_FILE = /^(?:data\/projects\/[A-Za-z0-9._-]+\.necro-state\.json|necro-state\.json|data\/necro-state\.json)$/;

/**
 * @param {unknown} value
 * @returns {value is ProjectEntry}
 */
export function isProjectEntry(value) {
  if (typeof value !== "object" || value === null) return false;
  const v = /** @type {Record<string, unknown>} */ (value);
  return (
    typeof v["id"] === "string" &&
    typeof v["name"] === "string" &&
    typeof v["file"] === "string" &&
    PROJECT_FILE.test(v["file"]) &&
    typeof v["score"] === "number" &&
    typeof v["files"] === "number" &&
    typeof v["weather"] === "string" &&
    typeof v["updatedAt"] === "string"
  );
}

/**
 * The audited projects; an empty list when the registry is missing or unreadable.
 * @param {ApiOptions} [options]
 * @returns {Promise<ProjectEntry[]>}
 */
export async function fetchRegistry(options = {}) {
  try {
    const { status, body } = await requestJson(options.fetchImpl ?? defaultFetch(), REGISTRY_URL, { method: "GET" }, REGISTRY_TIMEOUT_MS);
    return status === 200 && Array.isArray(body) ? body.filter(isProjectEntry) : [];
  } catch {
    return [];
  }
}

/**
 * Loads the state of an audited project.
 * @param {ProjectEntry} project
 * @param {ApiOptions} [options]
 * @returns {Promise<{ source: "project", state: TombState, project: ProjectEntry }>}
 */
export async function loadProject(project, options = {}) {
  const { status, body } = await requestJson(options.fetchImpl ?? defaultFetch(), `./${project.file}`, { method: "GET" }, REGISTRY_TIMEOUT_MS);
  if (status !== 200 || !isTombState(body)) throw new Error(`HTTP ${status}`);
  return { source: "project", state: body, project };
}

/**
 * Replaces the entry with the same id, or appends it.
 * @param {readonly ProjectEntry[]} list
 * @param {ProjectEntry} entry
 * @returns {ProjectEntry[]}
 */
export function upsertEntry(list, entry) {
  return list.some((p) => p.id === entry.id) ? list.map((p) => (p.id === entry.id ? entry : p)) : [...list, entry];
}

/**
 * Exorcism ritual on a file of an audited project, inside that project's own repository
 * (`POST /api/exorcisms/run`). Never throws: failures are returned.
 * @param {string} projectId
 * @param {string} filePath
 * @param {ApiOptions} [options]
 * @returns {Promise<import("./api.js").ExorciseOutcome>}
 */
export async function postProjectExorcise(projectId, filePath, options = {}) {
  const init = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId, filePath }) };
  try {
    const url = `${options.daemonUrl ?? DAEMON_URL}/api/exorcisms/run`;
    const { status, body } = await requestJson(options.fetchImpl ?? defaultFetch(), url, init, options.timeoutMs ?? EXORCISE_TIMEOUT_MS);
    const record = typeof body === "object" && body !== null ? /** @type {Record<string, unknown>} */ (body) : {};
    const { branch, specDir } = record;
    if (status === 201 && record["filePath"] === filePath && typeof branch === "string" && typeof specDir === "string") return { ok: true, filePath, branch, specDir };
    return { ok: false, ...errorOf(body, status) };
  } catch (error) {
    return { ok: false, code: "NETWORK_ERROR", message: translate({ key: "exorcise.unreachable", params: { detail: describeError(error) } }) };
  }
}

/**
 * Disinters an audited project (`POST /api/projects/remove`). Never throws.
 * @param {string} id
 * @param {ApiOptions} [options]
 * @returns {Promise<{ ok: true, projects: ProjectEntry[] } | { ok: false, code: string, message: string }>}
 */
export async function postRemoveProject(id, options = {}) {
  const init = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) };
  try {
    const url = `${options.daemonUrl ?? DAEMON_URL}/api/projects/remove`;
    const { status, body } = await requestJson(options.fetchImpl ?? defaultFetch(), url, init, options.timeoutMs ?? REGISTRY_TIMEOUT_MS * 5);
    if (status === 200 && Array.isArray(body)) return { ok: true, projects: body.filter(isProjectEntry) };
    return { ok: false, ...errorOf(body, status) };
  } catch (error) {
    return { ok: false, code: "NETWORK_ERROR", message: translate({ key: "exorcise.unreachable", params: { detail: describeError(error) } }) };
  }
}

/**
 * Asks the daemon to exhume and audit `source` (Git URL or local path). Never throws.
 * @param {string} source
 * @param {ApiOptions} [options]
 * @returns {Promise<AuditOutcome>}
 */
export async function postAudit(source, options = {}) {
  const init = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source }) };
  try {
    const url = `${options.daemonUrl ?? DAEMON_URL}/api/audit`;
    const { status, body } = await requestJson(options.fetchImpl ?? defaultFetch(), url, init, options.timeoutMs ?? AUDIT_TIMEOUT_MS);
    const record = typeof body === "object" && body !== null ? /** @type {Record<string, unknown>} */ (body) : {};
    const { project, state } = record;
    if (status === 201 && isProjectEntry(project) && isTombState(state)) return { ok: true, project, state };
    return { ok: false, ...errorOf(body, status) };
  } catch (error) {
    return { ok: false, code: "NETWORK_ERROR", message: translate({ key: "exorcise.unreachable", params: { detail: describeError(error) } }) };
  }
}
