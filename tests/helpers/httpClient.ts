import { request, type IncomingHttpHeaders } from "node:http";

export interface HttpResult {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly text: string;
  /** Parsed JSON body, or undefined when the body is empty. */
  readonly json: unknown;
}

export interface HttpOptions {
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string>>;
  /** Raw string body; use JSON.stringify for JSON payloads. */
  readonly body?: string;
}

/** Minimal client that, unlike fetch, may set arbitrary Host and Origin headers. */
export function http(port: number, path: string, options: HttpOptions = {}): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: "127.0.0.1", port, path, method: options.method ?? "GET", headers: options.headers, agent: false },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            text,
            json: text === "" ? undefined : (JSON.parse(text) as unknown),
          });
        });
      },
    );
    req.on("error", reject);
    req.end(options.body);
  });
}

export const JSON_HEADERS = { "Content-Type": "application/json" } as const;

export const postJson = (port: number, path: string, body: unknown, headers: Record<string, string> = {}) =>
  http(port, path, { method: "POST", headers: { ...JSON_HEADERS, ...headers }, body: JSON.stringify(body) });
