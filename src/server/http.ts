import type { IncomingMessage, ServerResponse } from "node:http";

/** Largest accepted request body, in bytes. */
export const MAX_BODY_BYTES = 64 * 1024;

const LOCAL_HOSTNAMES: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** An error that maps directly to an HTTP response of the OpenAPI contract. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Readonly<Record<string, string>> = {},
): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  res.end(payload);
}

/** True for `http(s)://localhost|127.0.0.1|[::1]` with any port. */
export function isLocalOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return (url.protocol === "http:" || url.protocol === "https:") && LOCAL_HOSTNAMES.has(url.hostname);
  } catch {
    return false;
  }
}

/** Guards against DNS rebinding: the Host header must name the loopback interface. */
export function isLocalHost(host: string | undefined): boolean {
  if (host === undefined || host === "") return false;
  try {
    return LOCAL_HOSTNAMES.has(new URL(`http://${host}`).hostname);
  } catch {
    return false;
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
      } else if (!tooLarge) {
        chunks.push(chunk);
      }
    });
    req.on("end", () => {
      if (tooLarge) {
        reject(new HttpError(400, "INVALID_REQUEST", `Request body exceeds ${MAX_BODY_BYTES} bytes.`));
      } else {
        resolve(Buffer.concat(chunks).toString("utf8"));
      }
    });
    req.on("error", reject);
  });
}

/**
 * Reads a JSON request body. An empty body yields `{}` when `required` is
 * false; otherwise the body must be non-empty `application/json`.
 */
export async function readJsonBody(req: IncomingMessage, required: boolean): Promise<unknown> {
  const raw = await readBody(req);
  if (raw.trim() === "") {
    if (required) throw new HttpError(400, "INVALID_REQUEST", "A JSON request body is required.");
    return {};
  }
  const contentType = req.headers["content-type"] ?? "";
  if (!/^application\/json\s*(;|$)/i.test(contentType)) {
    throw new HttpError(400, "INVALID_REQUEST", "Content-Type must be application/json.");
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new HttpError(400, "INVALID_REQUEST", "Request body is not valid JSON.");
  }
}
