import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildCsp, importMapHashes, metaCsp, scriptHash } from "../../scripts/dashboardCsp.js";

const INDEX = readFileSync("public/index.html", "utf8");

describe("scriptHash / importMapHashes", () => {
  it("hashes the exact inline text like browsers do", () => {
    const expected = `'sha256-${createHash("sha256").update('{"imports":{}}').digest("base64")}'`;
    expect(scriptHash('{"imports":{}}')).toBe(expected);
    expect(importMapHashes('<script type="importmap">{"imports":{}}</script>')).toEqual([expected]);
  });

  it("ignores non-importmap scripts and supports several maps", () => {
    const html = '<script type="module" src="a.js"></script><script type=\'importmap\'>{"a":1}</script><script type="importmap">{"b":2}</script>';
    expect(importMapHashes(html)).toEqual([scriptHash('{"a":1}'), scriptHash('{"b":2}')]);
    expect(importMapHashes("<p>no script</p>")).toEqual([]);
  });
});

describe("metaCsp", () => {
  it("reads double- and single-quoted policies, and returns null without a meta CSP", () => {
    expect(metaCsp(`<meta http-equiv="Content-Security-Policy" content="script-src 'self'">`)).toBe("script-src 'self'");
    expect(metaCsp(`<meta http-equiv='Content-Security-Policy' content='default-src "none"'>`)).toBe('default-src "none"');
    expect(metaCsp("<meta charset=utf-8>")).toBeNull();
  });
});

describe("buildCsp", () => {
  it("keeps a strict policy without any unsafe keyword", () => {
    const csp = buildCsp("");
    expect(csp).toBe(
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' http://127.0.0.1:3030; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    );
  });
});

describe("public/index.html contract", () => {
  const meta = metaCsp(INDEX);
  const hashes = importMapHashes(INDEX);

  it("declares exactly one single-line import map mapping three to the local vendor route", () => {
    const maps = [...INDEX.matchAll(/<script type="importmap">([\s\S]*?)<\/script>/g)].map((m) => m[1] ?? "");
    expect(maps).toHaveLength(1);
    expect(maps[0]).not.toMatch(/[\r\n]/);
    expect(JSON.parse(maps[0] ?? "")).toEqual({ imports: { three: "/vendor/three/three.module.js" } });
  });

  it("authorises that import map by hash in the meta CSP, which matches the header CSP", () => {
    expect(hashes).toHaveLength(1);
    expect(meta).not.toBeNull();
    expect(meta).toContain(`script-src 'self' ${hashes[0] ?? ""};`);
    expect(meta).not.toContain("unsafe");
    expect(`${meta ?? ""}; frame-ancestors 'none'`).toBe(buildCsp(INDEX));
  });

  it("places the CSP meta and the import map before any module script", () => {
    const at = (needle: string): number => INDEX.indexOf(needle);
    expect(at("Content-Security-Policy")).toBeLessThan(at('type="importmap"'));
    expect(at('type="importmap"')).toBeLessThan(at('type="module"'));
  });
});
