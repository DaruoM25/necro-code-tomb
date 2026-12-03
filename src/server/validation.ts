import { HttpError } from "./http.js";

/** Must stay identical to `ExorciseRequest.filePath.pattern` in docs/openapi.yaml. */
export const FILE_PATH_PATTERN_SOURCE = "^(?!/)(?![A-Za-z]:)(?!.*(?:^|/)\\.\\.(?:/|$)).+$";
export const FILE_PATH_MAX_LENGTH = 1024;

const FILE_PATH_PATTERN = new RegExp(FILE_PATH_PATTERN_SOURCE, "u");
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function invalid(message: string): HttpError {
  return new HttpError(400, "INVALID_REQUEST", message);
}

/** Narrows to a plain object and rejects any key outside `allowed`. */
function strictObject(body: unknown, allowed: readonly string[]): Readonly<Record<string, unknown>> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw invalid("Request body must be a JSON object.");
  }
  const record = body as Readonly<Record<string, unknown>>;
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) throw invalid(`Unexpected property "${key}".`);
  }
  return record;
}

/** Validates `ScanRequest`; returns the reference epoch (seconds) when `asOf` is given. */
export function parseScanRequest(body: unknown): number | undefined {
  const { asOf } = strictObject(body, ["asOf"]);
  if (asOf === undefined) return undefined;
  const millis = typeof asOf === "string" && RFC3339.test(asOf) ? Date.parse(asOf) : Number.NaN;
  if (Number.isNaN(millis)) throw invalid("asOf must be an RFC 3339 date-time.");
  return Math.floor(millis / 1000);
}

/** Validates `AuditRequest`; returns the raw source (classified later by audit.ts). */
export function parseAuditRequest(body: unknown, maxLength: number): string {
  const { source } = strictObject(body, ["source"]);
  if (typeof source !== "string" || source.trim().length < 1 || source.length > maxLength) {
    throw invalid(`source must be a string of 1 to ${maxLength} characters.`);
  }
  return source;
}

/** Validates `ExorciseRequest`; returns the repository-relative POSIX path. */
export function parseExorciseRequest(body: unknown): string {
  const { filePath } = strictObject(body, ["filePath"]);
  if (typeof filePath !== "string" || filePath.length < 1 || filePath.length > FILE_PATH_MAX_LENGTH) {
    throw invalid(`filePath must be a string of 1 to ${FILE_PATH_MAX_LENGTH} characters.`);
  }
  if (!FILE_PATH_PATTERN.test(filePath)) {
    throw invalid("filePath must be a relative path inside the repository.");
  }
  return filePath;
}
