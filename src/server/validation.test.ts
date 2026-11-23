import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { OperationLock } from "./context.js";
import { slugify } from "./exorcise.js";
import { HttpError, isLocalHost, isLocalOrigin } from "./http.js";
import { parseExorciseRequest, parseScanRequest } from "./validation.js";

const codeOf = (fn: () => unknown): string => {
  try {
    fn();
  } catch (error) {
    if (error instanceof HttpError) return `${error.status}:${error.code}`;
    throw error;
  }
  return "no error";
};

describe("parseScanRequest", () => {
  it("accepts an empty body and RFC 3339 dates", () => {
    expect(parseScanRequest({})).toBeUndefined();
    expect(parseScanRequest({ asOf: "2026-06-01T00:00:00Z" })).toBe(1_780_272_000);
    expect(parseScanRequest({ asOf: "2026-06-01T02:00:00+02:00" })).toBe(1_780_272_000);
  });

  it.each([null, "x", 3, [], { asOf: "2026-06-01" }, { asOf: "2026-13-45T00:00:00Z" }, { asOf: null }, { other: 1 }])(
    "rejects %j with 400",
    (body) => {
      expect(codeOf(() => parseScanRequest(body))).toBe("400:INVALID_REQUEST");
    },
  );
});

describe("parseExorciseRequest", () => {
  it.each(["src/a.ts", "a.ts", "deep/er/path/file.test.ts", "dir/..hidden", "..hidden/file.ts"])("accepts %s", (filePath) => {
    expect(parseExorciseRequest({ filePath })).toBe(filePath);
  });

  it.each(["/abs", "C:/x", "c:\\x", "..", "../x", "a/..", "a/../b", "a\nb"])("rejects %j", (filePath) => {
    expect(codeOf(() => parseExorciseRequest({ filePath }))).toBe("400:INVALID_REQUEST");
  });

  it("never lets a '..' segment through (property)", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom("a", "..", "b.ts", "x y"), { minLength: 1, maxLength: 6 }), (parts) => {
        const accepted = codeOf(() => parseExorciseRequest({ filePath: parts.join("/") })) === "no error";
        return accepted === !parts.includes("..");
      }),
    );
  });
});

describe("slugify", () => {
  it("produces safe, stable branch segments", () => {
    expect(slugify("src/engine/legacy.ts")).toBe("src-engine-legacy-ts");
    expect(slugify("Src/My File (1).TS")).toBe("src-my-file-1-ts");
    expect(slugify("...")).toBe("file");
    expect(slugify(`${"a".repeat(150)}.ts`)).toHaveLength(100);
  });

  it("only emits [a-z0-9-] without leading or trailing dash (property)", () => {
    fc.assert(fc.property(fc.string(), (value) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slugify(value))));
  });
});

describe("local host and origin checks", () => {
  it("accepts loopback names only", () => {
    expect(isLocalHost("localhost:3030")).toBe(true);
    expect(isLocalHost("[::1]:3030")).toBe(true);
    expect(isLocalHost("evil.example")).toBe(false);
    expect(isLocalHost(undefined)).toBe(false);
    expect(isLocalHost("")).toBe(false);
    expect(isLocalHost("bad host")).toBe(false);
    expect(isLocalOrigin("http://localhost:5173")).toBe(true);
    expect(isLocalOrigin("ftp://localhost")).toBe(false);
    expect(isLocalOrigin("http://localhost.evil.example")).toBe(false);
  });
});

describe("OperationLock", () => {
  it("refuses a concurrent task, then frees itself, even after a failure", async () => {
    const lock = new OperationLock();
    let release: () => void = () => undefined;
    const first = lock.run("SCAN_CONFLICT", () => new Promise<void>((resolve) => (release = resolve)));
    await expect(lock.run("SCAN_CONFLICT", () => Promise.resolve(1))).rejects.toMatchObject({ status: 409, code: "SCAN_CONFLICT" });
    release();
    await first;
    await expect(lock.run("X", () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    await expect(lock.run("X", () => Promise.resolve("free"))).resolves.toBe("free");
  });
});
