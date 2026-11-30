// Network access of the dashboard: the local daemon first, the static snapshot as fallback.
import { isTombState } from "./model.js";

/** @typedef {import("./model.js").TombState} TombState */
/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} FetchLike */

export const DAEMON_URL = "http://127.0.0.1:3030";
export const FALLBACK_URL = "./necro-state.json";
export const STATE_TIMEOUT_MS = 3000;
export const EXORCISE_TIMEOUT_MS = 20000;

/**
 * @typedef {object} ApiOptions
 * @property {FetchLike} [fetchImpl]
 * @property {string} [daemonUrl]
 * @property {string} [fallbackUrl]
 * @property {number} [timeoutMs]
 */

/**
 * @typedef {{ source: "daemon", state: TombState } | { source: "fallback", state: TombState, reason: string }} LoadedState
 */

/**
 * @typedef {{ ok: true, filePath: string, branch: string, specDir: string } | { ok: false, code: string, message: string }} ExorciseOutcome
 */

/** @returns {FetchLike} */
const defaultFetch = () => (input, init) => fetch(input, init);

/**
 * fetch() aborted after `timeoutMs`; the body is parsed as JSON (undefined if not JSON).
 * @param {FetchLike} fetchImpl
 * @param {string} url
 * @param {RequestInit} init
 * @param {number} timeoutMs
 * @returns {Promise<{ status: number, body: unknown }>}
 */
async function requestJson(fetchImpl, url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal });
    const text = await response.text();
    /** @type {unknown} */
    let body;
    try {
      body = text === "" ? undefined : JSON.parse(text);
    } catch {
      body = undefined;
    }
    return { status: response.status, body };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {unknown} error
 * @returns {string}
 */
const describeError = (error) =>
  error instanceof Error && error.name === "AbortError" ? "délai dépassé" : error instanceof Error ? error.message : String(error);

/**
 * Loads the state from `GET /state`; falls back to the static snapshot when the
 * daemon is down, slow, has no state yet (404) or returns an invalid payload.
 * @param {ApiOptions} [options]
 * @returns {Promise<LoadedState>}
 */
export async function loadState(options = {}) {
  const fetchImpl = options.fetchImpl ?? defaultFetch();
  const timeoutMs = options.timeoutMs ?? STATE_TIMEOUT_MS;
  /** @type {string} */
  let reason;
  try {
    const { status, body } = await requestJson(fetchImpl, `${options.daemonUrl ?? DAEMON_URL}/state`, { method: "GET" }, timeoutMs);
    if (status === 200 && isTombState(body)) return { source: "daemon", state: body };
    reason = status === 404 ? "le démon n'a pas encore d'état (lancez un scan)" : `réponse inattendue du démon (HTTP ${status})`;
  } catch (error) {
    reason = `démon injoignable (${describeError(error)})`;
  }
  /** @type {string} */
  let fallbackProblem;
  try {
    const { status, body } = await requestJson(fetchImpl, options.fallbackUrl ?? FALLBACK_URL, { method: "GET" }, timeoutMs);
    if (status === 200 && isTombState(body)) return { source: "fallback", state: body, reason };
    fallbackProblem = `absent ou invalide (HTTP ${status})`;
  } catch (error) {
    fallbackProblem = `illisible (${describeError(error)})`;
  }
  throw new Error(`Aucune donnée disponible : ${reason}, et necro-state.json est ${fallbackProblem}.`);
}

/**
 * @param {unknown} body
 * @returns {body is { filePath: string, branch: string, specDir: string }}
 */
function isExorciseResult(body) {
  if (typeof body !== "object" || body === null) return false;
  const record = /** @type {Record<string, unknown>} */ (body);
  return typeof record["filePath"] === "string" && typeof record["branch"] === "string" && typeof record["specDir"] === "string";
}

/**
 * @param {unknown} body
 * @param {number} status
 * @returns {{ code: string, message: string }}
 */
function errorOf(body, status) {
  const record = typeof body === "object" && body !== null ? /** @type {Record<string, unknown>} */ (body) : {};
  const code = typeof record["code"] === "string" ? record["code"] : `HTTP_${status}`;
  const message = typeof record["message"] === "string" ? record["message"] : "Réponse inattendue du démon.";
  return { code, message };
}

/**
 * Triggers the exorcism ritual (`POST /exorcise`). Never throws: failures are returned.
 * @param {string} filePath
 * @param {ApiOptions} [options]
 * @returns {Promise<ExorciseOutcome>}
 */
export async function postExorcise(filePath, options = {}) {
  const fetchImpl = options.fetchImpl ?? defaultFetch();
  const init = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ filePath }) };
  try {
    const { status, body } = await requestJson(fetchImpl, `${options.daemonUrl ?? DAEMON_URL}/exorcise`, init, options.timeoutMs ?? EXORCISE_TIMEOUT_MS);
    if (status === 201 && isExorciseResult(body)) return { ok: true, ...body };
    return { ok: false, ...errorOf(body, status) };
  } catch (error) {
    return { ok: false, code: "NETWORK_ERROR", message: `Démon injoignable (${describeError(error)}).` };
  }
}
