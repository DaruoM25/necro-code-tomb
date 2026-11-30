import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { HttpError, MAX_BODY_BYTES, isLocalHost, isLocalOrigin, readJsonBody, sendJson } from "./http.js";

/** A readable request carrying `chunks` as its body. */
function fakeRequest(chunks: readonly string[], contentType?: string): IncomingMessage {
  const stream = Readable.from(chunks.map((chunk) => Buffer.from(chunk, "utf8")));
  const headers = contentType === undefined ? {} : { "content-type": contentType };
  return Object.assign(stream, { headers }) as unknown as IncomingMessage;
}

const rejection = (promise: Promise<unknown>): Promise<unknown> => promise.then(() => "resolved", (e: unknown) => e);

describe("readJsonBody", () => {
  it("parses a JSON object, including a body split across chunks", async () => {
    expect(await readJsonBody(fakeRequest(['{"filePath":', '"src/a.ts"}'], "application/json"), true)).toEqual({ filePath: "src/a.ts" });
  });

  it("accepts a charset parameter and is case-insensitive on the media type", async () => {
    expect(await readJsonBody(fakeRequest(["[1]"], "Application/JSON; charset=utf-8"), true)).toEqual([1]);
  });

  it("yields {} for an empty or blank optional body, without requiring a content type", async () => {
    expect(await readJsonBody(fakeRequest([]), false)).toEqual({});
    expect(await readJsonBody(fakeRequest(["  \n"]), false)).toEqual({});
  });

  it.each([
    ["required body is empty", [] as string[], "application/json", true, "A JSON request body is required."],
    ["missing content type", ["{}"], undefined, false, "Content-Type must be application/json."],
    ["wrong content type", ["{}"], "text/plain", true, "Content-Type must be application/json."],
    ["look-alike content type", ["{}"], "application/jsonp", true, "Content-Type must be application/json."],
    ["malformed JSON", ["{oops"], "application/json", true, "Request body is not valid JSON."],
  ])("400 INVALID_REQUEST when %s", async (_name, chunks, contentType, required, message) => {
    const error = await rejection(readJsonBody(fakeRequest(chunks, contentType), required));
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 400, code: "INVALID_REQUEST", message });
  });

  it("rejects a body above MAX_BODY_BYTES, even when the overflow arrives in later chunks", async () => {
    const half = "x".repeat(MAX_BODY_BYTES / 2 + 1);
    const error = await rejection(readJsonBody(fakeRequest([half, half, "tail"], "application/json"), true));
    expect(error).toMatchObject({ status: 400, code: "INVALID_REQUEST", message: `Request body exceeds ${MAX_BODY_BYTES} bytes.` });
  });

  it("accepts a body of exactly MAX_BODY_BYTES", async () => {
    const body = JSON.stringify("y".repeat(MAX_BODY_BYTES - 2));
    expect(await readJsonBody(fakeRequest([body], "application/json"), true)).toHaveLength(MAX_BODY_BYTES - 2);
  });

  it("propagates stream errors", async () => {
    const failing = Object.assign(
      new Readable({ read() { this.destroy(new Error("socket reset")); } }),
      { headers: {} },
    ) as unknown as IncomingMessage;
    await expect(readJsonBody(failing, true)).rejects.toThrow("socket reset");
  });
});

describe("sendJson", () => {
  it("writes status, security headers, exact length and extra headers", () => {
    const calls: { status?: number; headers?: Record<string, unknown>; body?: string } = {};
    const res = {
      writeHead: (status: number, headers: Record<string, unknown>) => Object.assign(calls, { status, headers }),
      end: (body: string) => Object.assign(calls, { body }),
    } as unknown as ServerResponse;
    sendJson(res, 201, { msg: "é" }, { Vary: "Origin" });
    expect(calls).toEqual({
      status: 201,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": Buffer.byteLength('{"msg":"é"}'),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        Vary: "Origin",
      },
      body: '{"msg":"é"}',
    });
  });
});

describe("isLocalHost / isLocalOrigin", () => {
  it.each([["localhost", true], ["127.0.0.1:3030", true], ["[::1]", true], ["0.0.0.0", false], ["evil.example", false], [undefined, false]])(
    "isLocalHost(%j) = %s",
    (host, expected) => {
      expect(isLocalHost(host)).toBe(expected);
    },
  );

  it.each([["http://localhost:5173", true], ["https://127.0.0.1", true], ["file://localhost", false], ["not a url", false]])(
    "isLocalOrigin(%j) = %s",
    (origin, expected) => {
      expect(isLocalOrigin(origin)).toBe(expected);
    },
  );
});
